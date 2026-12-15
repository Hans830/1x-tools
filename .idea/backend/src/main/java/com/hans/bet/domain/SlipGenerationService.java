package com.hans.bet.domain;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hans.bet.api.SlipGenerationRequest;
import com.hans.bet.api.SlipGenerationRequest.EventInput;
import com.hans.bet.api.SlipGenerationRequest.MatchInput;
import com.hans.bet.api.SlipSetResponse;
import com.hans.bet.api.SlipSetResponse.Event;
import com.hans.bet.api.SlipSetResponse.Slip;
import com.hans.bet.storage.SlipSetEntity;
import com.hans.bet.storage.SlipSetRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import xml_involatilememory.classes.importantClasses.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.Duration;
import java.util.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;

@Service
public class SlipGenerationService {
    private static final String CACHE_PREFIX = "bet:slips:";
    private final SlipSetRepository repository;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;

    public SlipGenerationService(SlipSetRepository repository, StringRedisTemplate redis, ObjectMapper mapper) {
        this.repository = repository; this.redis = redis; this.mapper = mapper;
    }

    @Transactional
    public SlipSetResponse generate(SlipGenerationRequest request) {
        validate(request);
        String requestJson = json(request);
        String hash = sha256(requestJson);
        String cachedJson = redis.opsForValue().get(CACHE_PREFIX + hash);
        if (cachedJson != null) return withCached(read(cachedJson));

        Optional<SlipSetEntity> existing = repository.findByRequestHash(hash);
        if (existing.isPresent()) {
            SlipSetResponse response = read(existing.get().getResponseJson());
            redis.opsForValue().set(CACHE_PREFIX + hash, existing.get().getResponseJson(), Duration.ofMinutes(30));
            return withCached(response);
        }

        String id = UUID.randomUUID().toString();
        String viewKey = randomKey();
        Instant createdAt = Instant.now();
        SlipSetResponse generated = calculate(request, id, viewKey, hash, createdAt);
        String responseJson = json(generated);
        try {
            repository.saveAndFlush(new SlipSetEntity(id, hash, viewKey, requestJson, responseJson, createdAt));
        } catch (DataIntegrityViolationException concurrentDuplicate) {
            SlipSetEntity winner = repository.findByRequestHash(hash).orElseThrow(() -> concurrentDuplicate);
            generated = read(winner.getResponseJson());
            responseJson = winner.getResponseJson();
        }
        redis.opsForValue().set(CACHE_PREFIX + hash, responseJson, Duration.ofMinutes(30));
        return generated;
    }

    public SlipSetResponse findByViewKey(String key) {
        String cacheKey = "bet:view:" + key;
        String value = redis.opsForValue().get(cacheKey);
        if (value != null) return read(value);
        SlipSetEntity entity = repository.findByViewKey(key).orElseThrow(() -> new NoSuchElementException("Viewing key not found."));
        redis.opsForValue().set(cacheKey, entity.getResponseJson(), Duration.ofMinutes(15));
        return read(entity.getResponseJson());
    }

    private SlipSetResponse calculate(SlipGenerationRequest request, String id, String viewKey, String hash, Instant createdAt) {
        List<Match> matches = request.matches().stream().map(this::toMatch).toList();
        List<Match> normalMatches = matches.stream().filter(m -> !m.getHome().getTeamName().trim().startsWith("--set-aside ")).toList();
        Set<Match> aside = matches.stream().filter(m -> m.getHome().getTeamName().trim().startsWith("--set-aside ")).collect(Collectors.toCollection(LinkedHashSet::new));
        Supplier<LinkedHashSet<Match>> subsets = SubsetFactory.orderedSubsetsOfSize(normalMatches, request.numberOfEventPerSlip());
        BettingSet best = null;
        LinkedHashSet<Match> subset;
        while ((subset = subsets.get()) != null) {
            LinkedHashSet<Set<EventInformation>> eventSets = subset.stream()
                    .map(m -> (Set<EventInformation>) new LinkedHashSet<>(m.getInfoAllEvents()))
                    .collect(Collectors.toCollection(LinkedHashSet::new));
            List<BetSlip> slips = uniqueSlips(ArbitrageMixer.createArbitrageSlips(eventSets));
            BetSlip minSlip = slips.stream().min(Comparator.comparingDouble(BetSlip::getMultiplier)).orElseThrow();
            BettingSet candidate = new BettingSet(minSlip, new LinkedHashSet<>(slips), subset, aside);
            if (best == null || candidate.arbitrageMultiplier() > best.arbitrageMultiplier()) best = candidate;
        }
        if (best == null) throw new IllegalStateException("No betting sets were generated");
        if (request.summarize()) best = summarize(best, request.minimumMultiplier());

        BetSlip bonusSlip = best.minMultiplierSlip();
        switch (request.method()) {
            case "Bonus" -> {
                bonusSlip.setWithBonus(true);
                ArbitrageBonusRetriever.setStakes(request.amount(), bonusSlip, new ArrayList<>(best.betSlips()));
            }
            case "Total" -> ArbitrageMixer.setBetSlipStakesBasedOnTotalStake(request.amount(), new ArrayList<>(best.betSlips()), BetSlip::getMultiplier, BetSlip::setStake);
            case "payout" -> ArbitrageMixer.setBetSlipStakesBasedOnTotalPayout(request.amount(), new ArrayList<>(best.betSlips()), BetSlip::getMultiplier, BetSlip::setStake);
            default -> throw new IllegalArgumentException("Unknown stake method.");
        }
        List<Slip> slips = new ArrayList<>();
        EventInformation setAsideEvent = request.method().equals("Bonus")
                ? best.setAssideMatches().stream().flatMap(match -> match.getInfoAllEvents().stream())
                    .filter(event -> event.getMultiplier() >= request.minimumMultiplier())
                    .min(Comparator.comparingDouble(EventInformation::getMultiplier)).orElse(null)
                : null;
        int index = 0;
        for (BetSlip betSlip : best.betSlips()) {
            List<Event> events = new ArrayList<>(betSlip.getEvents().stream().map(e -> new Event(
                    e.getMatch().asString(), e.getEvent().toString(), e.getMultiplier())).toList());
            if (betSlip == bonusSlip && setAsideEvent != null) events.add(new Event(
                    setAsideEvent.getMatch().asString(), setAsideEvent.getEvent().toString(), setAsideEvent.getMultiplier()));
            slips.add(new Slip(index++, betSlip.getMultiplier(), betSlip.getStake(), betSlip.getPayout(), events));
        }
        double payout = best.betSlips().stream().findFirst().orElseThrow().getPayout();
        double totalStake = best.betSlips().stream().mapToDouble(BetSlip::getStake).sum();
        double nonBonusStake = request.method().equals("Bonus") ? totalStake - request.amount() : totalStake;
        return new SlipSetResponse(id, viewKey, hash, false, payout, totalStake, nonBonusStake,
                payout - nonBonusStake, best.arbitrageMultiplier(), createdAt, slips);
    }

    private BettingSet summarize(BettingSet set, double minimum) {
        Map<Match, TreeSet<MatchEvent>> possible = new LinkedHashMap<>();
        BetSlip bonus = ArbitrageBonusRetriever.getBestSlipForBonus(
                slip -> slip.getEvents().stream().noneMatch(event -> event.getMultiplier() < minimum),
                new ArrayList<>(set.betSlips()));
        bonus.setWithBonus(true);
        for (Match match : set.matches()) {
            TreeSet<MatchEvent> keys = new TreeSet<>();
            for (EventInformation event : match.getInfoAllEvents()) keys.add(event.getEvent());
            possible.put(match, keys);
        }
        List<BetSlip> summarized = ArbitrageBonusRetriever.summarizeSlips(
                new ArrayList<>(set.matches()), possible, new ArrayList<>(set.betSlips()), bonus);
        return new BettingSet(bonus, new LinkedHashSet<>(summarized), set.matches(), set.setAssideMatches());
    }

    private List<BetSlip> uniqueSlips(List<BetSlip> slips) {
        Map<String, BetSlip> unique = new LinkedHashMap<>();
        for (BetSlip slip : slips) {
            String signature = slip.getEvents().stream()
                    .map(event -> System.identityHashCode(event.getMatch()) + "\u001f" + event.getEvent().getName())
                    .sorted().collect(Collectors.joining("\u001e"));
            unique.putIfAbsent(signature, slip);
        }
        return new ArrayList<>(unique.values());
    }

    private Match toMatch(MatchInput input) {
        String home = input.setAside() ? "--set-aside " + input.home() : input.home();
        Match match = new Match(() -> home, () -> input.away());
        if (input.events() == null || input.events().isEmpty()) throw new IllegalArgumentException("Every match needs at least one event.");
        Set<MatchEvent> outcomes = new LinkedHashSet<>();
        Set<EventName> eventNames = new HashSet<>();
        for (EventInput event : input.events()) {
            if (event == null || event.name() == null) throw new IllegalArgumentException("Each event needs a name and multiplier.");
            EventName name = EventName.valueOf(event.name());
            if (!eventNames.add(name)) throw new IllegalArgumentException("An event may appear only once per match: " + name);
            if (!(event.multiplier() > 1.0) || !Double.isFinite(event.multiplier())) throw new IllegalArgumentException("Every multiplier must be finite and greater than 1.");
            MatchEvent outcome = new MatchEvent(name);
            outcomes.add(outcome);
            match.addEventInfo(outcome, event.multiplier());
        }
        MatchEvent.makeMutuallyExclusiveEvents(outcomes);
        return match;
    }

    private void validate(SlipGenerationRequest request) {
        if (request == null || request.matches() == null || request.matches().isEmpty()) throw new IllegalArgumentException("At least one match is required.");
        if (request.method() == null || !Set.of("Bonus", "Total", "payout").contains(request.method())) throw new IllegalArgumentException("Method must be Bonus, Total or payout.");
        if (!(request.amount() > 0) || !Double.isFinite(request.amount())) throw new IllegalArgumentException("Amount must be finite and greater than zero.");
        if (!(request.minimumMultiplier() > 1) || !Double.isFinite(request.minimumMultiplier())) throw new IllegalArgumentException("Minimum multiplier must be greater than 1.");
        if (request.matches().stream().anyMatch(Objects::isNull)) throw new IllegalArgumentException("Match entries cannot be null.");
        long nonAside = request.matches().stream().filter(m -> !m.setAside()).count();
        if (request.numberOfEventPerSlip() < 1 || request.numberOfEventPerSlip() > nonAside) throw new IllegalArgumentException("Matches per slip must be between 1 and the number of regular matches.");
        for (MatchInput match : request.matches()) {
            if (match == null) throw new IllegalArgumentException("Match entries cannot be null.");
            if (match.home() == null || match.home().isBlank() || match.away() == null || match.away().isBlank()) throw new IllegalArgumentException("Match home and away names are required.");
            if (match.events() == null || match.events().isEmpty()) throw new IllegalArgumentException("Every match needs at least one event.");
        }
    }

    private SlipSetResponse withCached(SlipSetResponse response) {
        return new SlipSetResponse(response.id(), response.viewKey(), response.requestHash(), true,
                response.payout(), response.totalStake(), response.totalNonBonusStake(), response.profit(),
                response.profitability(), response.createdAt(), response.slips());
    }
    private String json(Object value) { try { return mapper.writeValueAsString(value); } catch (Exception e) { throw new IllegalStateException("Could not encode data", e); } }
    private SlipSetResponse read(String json) { try { return mapper.readValue(json, SlipSetResponse.class); } catch (Exception e) { throw new IllegalStateException("Could not read cached bet slips", e); } }
    private String sha256(String value) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); } catch (Exception e) { throw new IllegalStateException(e); } }
    private String randomKey() {
        byte[] bytes = new byte[32];
        new java.security.SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
