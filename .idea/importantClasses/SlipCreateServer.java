package xml_involatilememory.classes.importantClasses;



import java.io.*;
import java.math.BigInteger;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;


import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.*;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static xml_involatilememory.classes.importantClasses.ArbitrageMixer.setBetSlipStakesBasedOnTotalPayout;
import static xml_involatilememory.classes.importantClasses.ArbitrageMixer.setBetSlipStakesBasedOnTotalStake;


public class SlipCreateServer {

    public enum Method {
        Bonus, Total, payout
    }
    public record CreationPackage(
            boolean summarize,
            Method method,
            double amount,
            float minimumMultiplier,
            Set<Match> matches,
            byte numberOfEventPerSlip
    ) {
        public CreationPackage {
            Objects.requireNonNull(method, "method must not be null");
            if (!Double.isFinite(amount)) {
                throw new IllegalArgumentException("amount must be finite");
            }
            if (!Float.isFinite(minimumMultiplier)) {
                throw new IllegalArgumentException("minimumMultiplier must be finite");
            }
        }
    }




    private static BettingSet execute(CreationPackage pack){
        
        Supplier<BettingSet> bettingSetSupplier = bettingSetSupplier(pack);
        BettingSet mostProfitable = mostProfitableBettingSet(bettingSetSupplier);
        if(pack.summarize()){
            mostProfitable = summarizeSlipSet(mostProfitable, pack.minimumMultiplier());
        }
        
        switch (pack.method()){
            case Bonus -> ArbitrageBonusRetriever.setStakes(pack.amount(), mostProfitable.minMultiplierSlip(), new ArrayList<>(mostProfitable.betSlips()));
            case Total -> setBetSlipStakesBasedOnTotalStake(pack.amount(), new ArrayList<>(mostProfitable.betSlips()),BetSlip::getMultiplier, BetSlip::setStake);
            case payout -> setBetSlipStakesBasedOnTotalPayout(pack.amount(), new ArrayList<>(mostProfitable.betSlips()),BetSlip::getMultiplier, BetSlip::setStake);
        }
        
        return mostProfitable;
    }
    
    private static String createForecast(CreationPackage pack, BettingSet mostProfitable){
        
        EventInformation bestSetAssideEvent = mostProfitable
                .setAssideMatches()
                .stream().flatMap(m -> m.getInfoAllEvents().stream())
                .filter(e->e.getMultiplier() >= pack.minimumMultiplier())
                .min(Comparator.comparingDouble(EventInformation::getMultiplier))
                .orElse(null);
        
        StringBuilder summary = new StringBuilder();

        double payout = mostProfitable.betSlips().stream().findAny().map(BetSlip::getPayout).orElseThrow();

        summary.append("Payout: ").append( payout );

        summary.append("\nSlips: ");

        
        if(pack.method().equals(Method.Bonus)) {
            mostProfitable.minMultiplierSlip().addEvents(bestSetAssideEvent);
        }
        AtomicInteger i = new AtomicInteger();

        mostProfitable.betSlips().forEach(betSlip -> summary.append("\n").append(i.getAndIncrement()).append(" ").append(betSlip));
        if(pack.method().equals(Method.Bonus)){
            mostProfitable.minMultiplierSlip().removeEvent(bestSetAssideEvent);
        }
        summary.append("\n");
        
        double totalStake = 
                mostProfitable.betSlips().stream()
                        .map(BetSlip::getStake)
                        .reduce(0.0, Double::sum);
        summary.append("\n").append("Total stake: ").append(totalStake);

        double bonus = (pack.method().equals(Method.Bonus)) ? pack.amount() : 0;
        double stakeFromBalance = totalStake - bonus;
        summary.append("\n").append("Total Non Bonus Stake: ").append(stakeFromBalance);
        summary.append("\n").append("Expected payout: ").append(payout);
        double profit = mostProfitable.arbitrageMultiplier() - 1;
        summary.append("\n").append("Profit relative to Stake (%): ").append(profit);
        summary.append("\n").append("Profitability: ").append(mostProfitable.arbitrageMultiplier());
        summary.append("\n").append("Profit: ").append(payout - stakeFromBalance);
        
        return summary.toString();
    }
    
    public static BettingSet mostProfitableBettingSet(Supplier<BettingSet> bettingSetSupplier){
        BettingSet mostProfitable = bettingSetSupplier.get();
        if (mostProfitable == null) {
            throw new IllegalStateException("No betting sets were generated");
        }
        BettingSet set;
        while ((set = bettingSetSupplier.get()) != null) {
            if (set.arbitrageMultiplier() > mostProfitable.arbitrageMultiplier()) {
                mostProfitable = set;
            }
        }
        return mostProfitable;
    }

    public static Supplier<BettingSet> bettingSetSupplier(CreationPackage pack ){
        Set<Match> matches = pack.matches();

        if (matches.isEmpty()) {
            throw new IllegalStateException("No _matches in parse result");
        }

        LinkedHashSet<Match> setAside = new LinkedHashSet<>();
        for (Iterator<Match> iterator = matches.iterator(); iterator.hasNext();) {
            Match match = iterator.next();
            if (match.getHome().getTeamName().trim().startsWith("--set-aside ")) {
                setAside.add(match);
                iterator.remove();
            }
        }


        return new Supplier<>() {
            final Supplier<LinkedHashSet<Match>> matchSubsetSupplier = SubsetFactory.orderedSubsetsOfSize(
                    matches, Byte.toUnsignedInt(pack.numberOfEventPerSlip()));
            final LinkedHashSet<Match> asside = setAside;
            int index = 0;
            @Override
            public BettingSet get() {

                    Set<Match> matches = matchSubsetSupplier.get();
                    if(null == matches){
                        return null;
                    }
                    List<BetSlip> slips = ArbitrageMixer.createArbitrageSlips(matchesAsSetOFEvents(new ArrayList<>(matches)));
                    index++;
                    BetSlip bonusSlip =
                            slips.stream()
                                    .min(Comparator.comparingDouble(BetSlip::getMultiplier))
                                    .orElseThrow();
                    return new BettingSet(bonusSlip, new LinkedHashSet<>(slips), new LinkedHashSet<>(matches), new LinkedHashSet<>(asside));

            }
        };

    }

    private static final BetStorage STORAGE =
            new BetStorage(Path.of(System.getenv().getOrDefault("BETS_ROOT", "bets")));
    /** One lock per report file, so identical concurrent requests compute only once. */
    private static final Map<Path, Object> CREATE_LOCKS = new ConcurrentHashMap<>();
    private static final int MAX_MATCHES_BYTES = 1_048_576;
    private static final int MAX_FORM_BYTES = 65_536;

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(System.getenv().getOrDefault("SLIP_CREATE_PORT", "8765"));
        HttpServer httpServer = HttpServer.create(
                new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 0);
        httpServer.createContext("/days", SlipCreateServer::handle);
        httpServer.setExecutor(Executors.newCachedThreadPool());
        httpServer.start();
        System.out.println("Bet server listening at http://127.0.0.1:" + port + "/days");
    }

    private static final class TooLargeException extends RuntimeException {
        TooLargeException() { super("Request is too large."); }
    }

    /**
     * Routes:
     *   GET  /days/{date}/sets                      list sets
     *   POST /days/{date}/sets                      body = matches text, creates the next set
     *   GET  /days/{date}/sets/{n}/matches          read matches
     *   PUT  /days/{date}/sets/{n}/matches          body = matches text, create/overwrite
     *   GET  /days/{date}/sets/{n}/slips            list slip files
     *   POST /days/{date}/sets/{n}/slips            form body, create slips (cached by content + params)
     *   GET  /days/{date}/sets/{n}/slips/{name}     read one slip file ("latest" allowed)
     * {date} is YYYY-MM-DD or "today"; {n} is 2, set2 or "latest".
     */
    private static void handle(HttpExchange exchange) throws IOException {
        try {
            String verb = exchange.getRequestMethod().toUpperCase(Locale.ROOT);
            List<String> p = new ArrayList<>();
            for (String part : exchange.getRequestURI().getPath().split("/")) {
                if (!part.isEmpty()) p.add(part);
            }
            // p = ["days", date, "sets", n, "matches"|"slips", name]
            if (p.size() < 3 || !p.get(2).equals("sets")) {
                send(exchange, 404, "Unknown path.");
                return;
            }
            LocalDate date = parseDate(p.get(1));

            if (p.size() == 3) {
                switch (verb) {
                    case "GET" -> send(exchange, 200, formatSets(STORAGE.listSets(date)));
                    case "POST" -> {
                        int n = STORAGE.createSet(date, readText(exchange, MAX_MATCHES_BYTES));
                        send(exchange, 201, "Created set" + n + " for " + date + ".");
                    }
                    default -> send(exchange, 405, "Use GET or POST.");
                }
                return;
            }
            if (p.size() < 5) {
                send(exchange, 404, "Unknown path.");
                return;
            }

            String setToken = p.get(3);
            String resource = p.get(4);

            if (resource.equals("matches") && p.size() == 5) {
                switch (verb) {
                    case "GET" -> {
                        int n = STORAGE.resolveSet(date, setToken);
                        send(exchange, 200, Files.readString(STORAGE.matchesFile(date, n), StandardCharsets.UTF_8));
                    }
                    case "PUT" -> {
                        int n = BetStorage.LATEST.equalsIgnoreCase(setToken)
                                ? STORAGE.resolveSet(date, setToken)
                                : BetStorage.parseSetNumber(setToken);
                        STORAGE.writeMatches(date, n, readText(exchange, MAX_MATCHES_BYTES));
                        send(exchange, 200, "Stored matches for set" + n + " of " + date + ".");
                    }
                    default -> send(exchange, 405, "Use GET or PUT.");
                }
                return;
            }

            if (resource.equals("slips")) {
                int n = STORAGE.resolveSet(date, setToken);
                if (p.size() == 5) {
                    switch (verb) {
                        case "GET" -> send(exchange, 200, String.join("\n", STORAGE.listSlips(date, n)));
                        case "POST" -> send(exchange, 200, createSlips(exchange, date, n));
                        default -> send(exchange, 405, "Use GET or POST.");
                    }
                    return;
                }
                if (p.size() == 6) {
                    if (!verb.equals("GET")) {
                        send(exchange, 405, "Use GET.");
                        return;
                    }
                    send(exchange, 200, Files.readString(
                            STORAGE.existingSlip(date, n, p.get(5)), StandardCharsets.UTF_8));
                    return;
                }
            }
            send(exchange, 404, "Unknown path.");
        } catch (TooLargeException e) {
            send(exchange, 413, e.getMessage());
        } catch (NoSuchElementException e) {
            send(exchange, 404, e.getMessage());
        } catch (IllegalArgumentException | IllegalStateException e) {
            e.printStackTrace(System.err);
            send(exchange, 400, "Request could not be processed: " + e.getMessage());
        } catch (Exception e) {
            e.printStackTrace(System.err);
            send(exchange, 500, "Server failed: " + e.getMessage());
        } finally {
            exchange.close();
        }
    }

    private static String createSlips(HttpExchange exchange, LocalDate date, int setNumber) throws Exception {
        Map<String, String> fields = decodeForm(readText(exchange, MAX_FORM_BYTES));
        Path matchesFile = STORAGE.matchesFile(date, setNumber);
        CreationPackage pack = new CreationPackage(
                Boolean.parseBoolean(required(fields, "summarize")),
                Method.valueOf(required(fields, "method")),
                Double.parseDouble(required(fields, "amount")),
                Float.parseFloat(required(fields, "minimumMultiplier")),
                matchesFile.toString(),
                parseEventCount(required(fields, "numberOfEventPerSlip"))
        );
        Path reportPath = STORAGE.slipPath(date, setNumber, reportName(pack, matchesFile));
        Object lock = CREATE_LOCKS.computeIfAbsent(reportPath, k -> new Object());
        synchronized (lock) {
            // Same matches content + same parameters => same file name => already computed.
            if (Files.isRegularFile(reportPath)) {
                return Files.readString(reportPath, StandardCharsets.UTF_8)
                        + System.lineSeparator() + "Existing report (not recomputed): " + reportPath.getFileName();
            }
            BettingSet result = execute(pack);
            String report = createForecast(pack, result);
            BetStorage.writeAtomically(reportPath, report);
            return report + System.lineSeparator() + "Saved report: " + reportPath.getFileName();
        }
    }

    /** The name encodes the parameters plus a checksum of the matches content. */
    private static String reportName(CreationPackage pack, Path matchesFile) {
        String uniqueKey;
        try {
            uniqueKey = fileChecksum10(matchesFile);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        String amountToken = Double.toString(pack.amount()).replace('-', 'm').replace('.', '_');
        String minimumToken = Float.toString(pack.minimumMultiplier()).replace('-', 'm').replace('.', '_');
        String mode = pack.method().name().toLowerCase(Locale.ROOT);
        String summaryMode = pack.summarize() ? "summarised" : "full";
        int events = Byte.toUnsignedInt(pack.numberOfEventPerSlip());
        return BetStorage.SLIP_PREFIX + mode + "_" + amountToken
                + "_events-" + events + "_min-" + minimumToken + "_" + summaryMode + "_" + uniqueKey + ".txt";
    }

    private static LocalDate parseDate(String text) {
        if ("today".equalsIgnoreCase(text)) {
            return LocalDate.now();
        }
        try {
            return LocalDate.parse(text);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("Invalid date '" + text + "' (use YYYY-MM-DD).");
        }
    }

    private static String formatSets(List<Integer> sets) {
        return String.join("\n", sets.stream().map(n -> "set" + n).toList());
    }

    private static String readText(HttpExchange exchange, int limit) throws IOException {
        byte[] bytes = exchange.getRequestBody().readNBytes(limit + 1);
        if (bytes.length > limit) {
            throw new TooLargeException();
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    public static String fileChecksum10(Path file) throws Exception {
        final String ALPHABET =
                "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

        // 1. Hash the file in chunks
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = Files.newInputStream(file)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }

        // 2. Convert the digest to a positive number and encode it in base62
        BigInteger value = new BigInteger(1, md.digest());
        BigInteger base = BigInteger.valueOf(62);
        StringBuilder sb = new StringBuilder(10);
        for (int i = 0; i < 10; i++) {
            BigInteger[] qr = value.divideAndRemainder(base);
            sb.append(ALPHABET.charAt(qr[1].intValue()));
            value = qr[0];
        }
        return sb.toString();
    }


    private static byte parseEventCount(String text) {
        final int value;
        try {
            value = Integer.parseInt(text);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(
                    "Event count must be an integer from 0 to 255."
            );
        }

        if (value < 0 || value > 255) {
            throw new IllegalArgumentException("Event count must be from 0 to 255.");
        }

        return (byte) value;
    }
    private static Map<String, String> decodeForm(String body) {
        Map<String, String> fields = new HashMap<>();
        for (String pair : body.split("&")) {
            int separator = pair.indexOf('=');
            if (separator >= 0) {
                String key = URLDecoder.decode(pair.substring(0, separator), StandardCharsets.UTF_8);
                String value = URLDecoder.decode(pair.substring(separator + 1), StandardCharsets.UTF_8);
                fields.put(key, value);
            }
        }
        return fields;
    }

    private static String required(Map<String, String> fields, String name) {
        String value = fields.get(name);
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field: " + name);
        }
        return value;
    }

    private static void send(HttpExchange exchange, int status, String message) throws IOException {
        byte[] response = message.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
        exchange.sendResponseHeaders(status, response.length);
        try (OutputStream output = exchange.getResponseBody()) {
            output.write(response);
        }
    }


   private static LinkedHashSet<Set<EventInformation>> matchesAsSetOFEvents(List<Match> matches){
       LinkedHashSet<Set<EventInformation>> outputSet=new LinkedHashSet<>();
       for (Match match : matches) {
           outputSet.add(match.getInfoAllEvents());
       }
       return outputSet;
   }

   private static BettingSet summarizeSlipSet(BettingSet set, float minimum){
       Map<Match, TreeSet<MatchEvent>> possibleKeyMap = new LinkedHashMap<>();
       BetSlip bonusSlip=ArbitrageBonusRetriever.getBestSlipForBonus(
               (bs) -> bs.getEvents().stream().noneMatch(eI -> eI.getMultiplier() < minimum),
               new ArrayList<>(set.betSlips()));
       bonusSlip.setWithBonus(true);

       for(Match match:set.matches()){
           TreeSet<MatchEvent> value= new TreeSet<>();
           for(EventInformation ei:match.getInfoAllEvents()){
               value.add(ei.getEvent());
           }
           possibleKeyMap.put(match,value);
       }
       return new BettingSet(bonusSlip, new LinkedHashSet<> (ArbitrageBonusRetriever.summarizeSlips(new ArrayList<>(set.matches()), possibleKeyMap, new ArrayList<>(set.betSlips()), bonusSlip)), set.matches(), set.setAssideMatches());
   }

}
