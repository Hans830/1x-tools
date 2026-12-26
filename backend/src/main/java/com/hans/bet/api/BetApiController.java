package com.hans.bet.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hans.bet.storage.SlipSetEntity;
import com.hans.bet.storage.SlipSetRepository;
import com.hans.bet.storage.SlipSetViewKeyEntity;
import com.hans.bet.storage.SlipSetViewKeyRepository;
import com.hans.bet.storage.SyncRecordEntity;
import com.hans.bet.storage.SyncRecordRepository;
import com.hans.bet.storage.UserAccountEntity;
import com.hans.bet.storage.UserAccountRepository;
import jakarta.transaction.Transactional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.zip.GZIPInputStream;

@RestController
@RequestMapping("/api")
public class BetApiController {
    private static final Set<String> SYNC_KINDS = Set.of(
            "slip-set", "match-results", "calculator", "teams", "sports", "match-template");
    private final SyncRecordRepository syncRecords;
    private final SlipSetRepository slipSets;
    private final SlipSetViewKeyRepository slipSetViewKeys;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final int maxCompressed;
    private final int maxExpanded;
    private final AuthService auth;
    private final UserAccountRepository users;

    public BetApiController(SyncRecordRepository syncRecords, SlipSetRepository slipSets, SlipSetViewKeyRepository slipSetViewKeys,
                            StringRedisTemplate redis, ObjectMapper mapper,
                            @Value("${bet.sync-max-compressed-bytes}") int maxCompressed,
                            @Value("${bet.sync-max-expanded-bytes}") int maxExpanded, AuthService auth, UserAccountRepository users) {
        this.syncRecords = syncRecords; this.slipSets = slipSets; this.slipSetViewKeys = slipSetViewKeys;
        this.redis = redis; this.mapper = mapper;
        this.maxCompressed = maxCompressed; this.maxExpanded = maxExpanded;
        this.auth = auth; this.users = users;
    }

    @GetMapping("/slip-cache/{requestHash}")
    public JsonNode cachedSlipSet(@PathVariable String requestHash, jakarta.servlet.http.HttpServletRequest request) throws IOException {
        UserAccountEntity owner = auth.requireAccount(request);
        String effectiveHash = effectiveHash(owner.getId(), requestHash);
        String key = "bet:slips:" + effectiveHash;
        String cached = redis.opsForValue().get(key);
        if (cached != null) return mapper.readTree(cached);
        SlipSetEntity entity = slipSets.findByRequestHash(effectiveHash)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No stored result for this request."));
        redis.opsForValue().set(key, entity.getResponseJson(), Duration.ofMinutes(30));
        return mapper.readTree(entity.getResponseJson());
    }

    @GetMapping("/view/{viewKey}")
    public JsonNode view(@PathVariable String viewKey) throws IOException {
        String key = "bet:view:" + viewKey;
        String cached = redis.opsForValue().get(key);
        if (cached != null) return mapper.readTree(cached);
        SlipSetEntity entity = slipSets.findByViewKey(viewKey).orElseGet(() -> slipSetViewKeys.findById(viewKey)
                .flatMap(alias -> slipSets.findById(alias.getSlipSetId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Viewing key not found.")));
        redis.opsForValue().set(key, entity.getResponseJson(), Duration.ofMinutes(15));
        return mapper.readTree(entity.getResponseJson());
    }

    @PostMapping("/sync/batches")
    @Transactional
    public SyncAck sync(@RequestHeader(value = "Content-Encoding", required = false) String encoding,
                        @RequestBody byte[] body, jakarta.servlet.http.HttpServletRequest request) throws IOException {
        UserAccountEntity owner = auth.requireAccount(request);
        if (body.length > maxCompressed) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Compressed sync batch is too large.");
        byte[] expanded = body;
        if ("gzip".equalsIgnoreCase(encoding)) expanded = expandGzip(body);
        JsonNode root = mapper.readTree(expanded);
        String clientId = owner.getId() + ":" + requiredText(root, "clientId");
        JsonNode records = root.path("records");
        if (!records.isArray()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "records must be an array.");
        List<String> accepted = new ArrayList<>();
        for (JsonNode record : records) {
            String id = requiredText(record, "id");
            String kind = requiredText(record, "kind");
            if (!SYNC_KINDS.contains(kind)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported sync record kind. Unsupported record type.");
            Instant createdAt = Instant.parse(requiredText(record, "createdAt"));
            Instant updatedAt = Instant.parse(requiredText(record, "updatedAt"));
            JsonNode payload = record.path("payload");
            if (payload.isMissingNode()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Record payload is required.");
            String payloadJson = mapper.writeValueAsString(payload);
            var existing = syncRecords.findByClientIdAndRecordId(clientId, id);
            if (existing.isPresent() && kind.equals("match-results") && id.startsWith("outcome:")) {
                if (!existing.get().getPayload().equals(payloadJson))
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Result change ID already used.");
                accepted.add(id);
                continue;
            }
            if (existing.isPresent()) {
                existing.get().replace(kind, createdAt, updatedAt, payloadJson);
                syncRecords.save(existing.get());
            } else {
                syncRecords.save(new SyncRecordEntity(clientId, id, kind, createdAt, updatedAt, payloadJson));
            }
            if (kind.equals("slip-set")) persistSlipSet(payload, owner.getId());
            accepted.add(id);
        }
        return new SyncAck(root.path("batchId").asText(""), accepted, Instant.now());
    }

    private void persistSlipSet(JsonNode payload, String ownerId) throws IOException {
        JsonNode result = payload.path("result");
        JsonNode request = payload.path("request");
        String requestHash = requiredText(result, "requestHash");
        String viewKey = requiredText(result, "viewKey");
        String scopedHash = effectiveHash(ownerId, requestHash);
        var existing = slipSets.findByRequestHash(scopedHash);
        if (existing.isEmpty()) {
            slipSets.saveAndFlush(new SlipSetEntity(requiredText(result, "id"), scopedHash, viewKey,
                    mapper.writeValueAsString(request), mapper.writeValueAsString(result),
                    Instant.parse(requiredText(result, "createdAt")), ownerId));
        } else if (!existing.get().getViewKey().equals(viewKey)
                && !slipSets.existsByViewKey(viewKey) && !slipSetViewKeys.existsById(viewKey)) {
            slipSetViewKeys.save(new SlipSetViewKeyEntity(viewKey, existing.get().getId()));
        } else {
            existing.get().updateResponse(mapper.writeValueAsString(result));
            slipSets.save(existing.get());
        }
        redis.delete("bet:slips:" + scopedHash);
        redis.delete("bet:view:" + viewKey);
    }

    @GetMapping("/sets")
    public List<JsonNode> sets(@RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to,
                               jakarta.servlet.http.HttpServletRequest request) throws IOException {
        UserAccountEntity owner = auth.requireAccount(request);
        var range = DateRange.utc(from, to);
        return slipSets.findAllByOwnerIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByCreatedAtDesc(owner.getId(), range.start(), range.end())
                .stream().map(this::editableResult).toList();
    }

    @GetMapping("/sets/{id}")
    public JsonNode savedSet(@PathVariable String id, jakarta.servlet.http.HttpServletRequest request) throws IOException {
        UserAccountEntity owner = auth.requireAccount(request);
        SlipSetEntity entity = ownedSet(id, owner);
        return editableResult(entity);
    }

    private SlipSetEntity ownedSet(String id, UserAccountEntity owner) {
        return slipSets.findByIdAndOwnerId(id, owner.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Slip set not found."));
    }

    private JsonNode editableResult(SlipSetEntity entity) {
        JsonNode result = readJson(entity.getResponseJson());
        if (result instanceof com.fasterxml.jackson.databind.node.ObjectNode object &&
                !result.has("stakePlans") && result.path("combinedFromCount").asInt(1) <= 1) {
            JsonNode original = readJson(entity.getRequestJson());
            if (original.hasNonNull("method") && original.hasNonNull("amount") && original.hasNonNull("minimumMultiplier")) {
                var policy = mapper.createObjectNode();
                policy.set("method", original.get("method"));
                policy.set("amount", original.get("amount"));
                policy.set("minimumMultiplier", original.get("minimumMultiplier"));
                object.set("originalStakePolicy", policy);
            }
        }
        return result;
    }

    @DeleteMapping("/sets/{id}")
    @Transactional
    public void deleteSet(@PathVariable String id, jakarta.servlet.http.HttpServletRequest request) {
        UserAccountEntity owner = auth.requireAccount(request);
        SlipSetEntity entity = ownedSet(id, owner);
        String oldViewKey = entity.getViewKey();
        String requestHash = entity.getRequestHash();
        slipSetViewKeys.deleteAllBySlipSetId(id);
        syncRecords.deleteAll(syncRecords.findAllByClientIdStartingWithAndRecordId(owner.getId() + ":", "slip-" + id));
        slipSets.delete(entity);
        redis.delete("bet:view:" + oldViewKey);
        redis.delete("bet:slips:" + requestHash);
    }

    public record OutcomeChange(String id, Instant updatedAt, JsonNode payload) {}

    // Independent of the lifetime of a slip set. Include pre-upgrade per-device maps.
    @GetMapping("/match-results")
    public List<OutcomeChange> matchResults(jakarta.servlet.http.HttpServletRequest request) {
        String prefix = auth.requireAccount(request).getId() + ":";
        return syncRecords.findAllByClientIdStartingWithAndKindOrderByUpdatedAtAscIdAsc(prefix, "match-results")
                .stream().map(row -> new OutcomeChange(row.getRecordId(), row.getUpdatedAt(),
                        readJson(row.getPayload()))).toList();
    }

    @GetMapping("/catalog/{kind}")
    public JsonNode catalog(@PathVariable String kind, jakarta.servlet.http.HttpServletRequest request) throws IOException {
        if (!List.of("teams", "sports").contains(kind)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog not found.");
        UserAccountEntity owner = auth.requireAccount(request);
        return syncRecords.findFirstByClientIdStartingWithAndKindOrderByUpdatedAtDescIdDesc(owner.getId() + ":", kind)
                .map(record -> readJson(record.getPayload()))
                .orElseGet(() -> mapper.createArrayNode());
    }

    @PatchMapping("/sets/{id}/result")
    @Transactional
    public JsonNode updateSet(@PathVariable String id, @RequestBody JsonNode result, jakarta.servlet.http.HttpServletRequest request) throws IOException {
        UserAccountEntity owner = auth.requireAccount(request);
        SlipSetEntity entity = ownedSet(id, owner);
        JsonNode current = mapper.readTree(entity.getResponseJson());
        if (current.path("locked").asBoolean(false)) throw new ResponseStatusException(HttpStatus.CONFLICT, "This slip set is locked.");
        if (!requiredText(result, "requestHash").equals(current.path("requestHash").asText())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Slip set identity does not match.");
        }
        entity.updateResponse(mapper.writeValueAsString(result));
        slipSets.save(entity);
        redis.delete("bet:view:" + entity.getViewKey());
        redis.delete("bet:slips:" + entity.getRequestHash());
        return result;
    }

    @PostMapping("/sets/{id}/lock")
    @Transactional
    public JsonNode lockSet(@PathVariable String id, @RequestBody LockRequest lock, jakarta.servlet.http.HttpServletRequest request) throws IOException {
        UserAccountEntity owner = auth.requireAccount(request);
        SlipSetEntity entity = ownedSet(id, owner);
        var result = (com.fasterxml.jackson.databind.node.ObjectNode) mapper.readTree(entity.getResponseJson());
        result.put("locked", lock.locked());
        entity.updateResponse(mapper.writeValueAsString(result));
        slipSets.save(entity);
        redis.delete("bet:view:" + entity.getViewKey());
        redis.delete("bet:slips:" + entity.getRequestHash());
        return result;
    }

    @GetMapping("/admin/accounts")
    public List<AdminAccountView> adminAccounts(jakarta.servlet.http.HttpServletRequest request) {
        requireAdmin(request);
        return users.findAllByOrderByCreatedAtDesc().stream()
                .map(user -> new AdminAccountView(user.getId(), user.getUsername(), user.getRole(), user.getCreatedAt())).toList();
    }

    @GetMapping("/admin/sets")
    public List<AdminSetView> adminSets(@RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to,
                                       jakarta.servlet.http.HttpServletRequest request) throws IOException {
        requireAdmin(request);
        var range = DateRange.utc(from, to);
        var sets = slipSets.findAllByCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByCreatedAtDesc(range.start(), range.end());
        var names = ownerNames(sets.stream().map(SlipSetEntity::getOwnerId).toList());
        return sets.stream().map(entity -> new AdminSetView(entity.getOwnerId() == null ? "legacy" :
                names.getOrDefault(entity.getOwnerId(), "unknown"), readJson(entity.getResponseJson()))).toList();
    }

    private Map<String, String> ownerNames(List<String> ids) {
        var unique = ids.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        return users.findAllById(unique).stream().collect(Collectors.toMap(
                UserAccountEntity::getId, UserAccountEntity::getUsername));
    }

    private static String recordOwner(SyncRecordEntity record) {
        return record.getClientId().split(":", 2)[0];
    }

    @GetMapping("/admin/records")
    public List<AdminRecordView> adminRecords(@RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to,
                                               jakarta.servlet.http.HttpServletRequest request) throws IOException {
        requireAdmin(request);
        var range = DateRange.utc(from, to);
        var records = syncRecords.findAllByUpdatedAtGreaterThanEqualAndUpdatedAtLessThanOrderByUpdatedAtDesc(range.start(), range.end());
        var names = ownerNames(records.stream().map(BetApiController::recordOwner).toList());
        return records.stream().map(record -> {
            String ownerUsername = names.getOrDefault(recordOwner(record), "legacy");
            return new AdminRecordView(ownerUsername, record.getRecordId(), record.getKind(),
                    record.getCreatedAt(), record.getUpdatedAt(), readJson(record.getPayload()));
        }).toList();
    }

    private UserAccountEntity requireAdmin(jakarta.servlet.http.HttpServletRequest request) {
        UserAccountEntity user = auth.requireAccount(request);
        if (!"ADMIN".equals(user.getRole())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access required.");
        return user;
    }

    private record DateRange(Instant start, Instant end) {
        static DateRange utc(LocalDate from, LocalDate to) {
            return new DateRange(
                    from == null ? Instant.EPOCH : from.atStartOfDay().toInstant(ZoneOffset.UTC),
                    to == null ? Instant.parse("9999-12-31T23:59:59Z") : to.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC));
        }
    }

    public record LockRequest(boolean locked) {}
    public record AdminAccountView(String id, String username, String role, Instant createdAt) {}
    public record AdminSetView(String ownerUsername, JsonNode result) {}
    public record AdminRecordView(String ownerUsername, String recordId, String kind, Instant createdAt, Instant updatedAt, JsonNode payload) {}

    private JsonNode readJson(String value) {
        try { return mapper.readTree(value); }
        catch (IOException exception) { throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Stored JSON could not be read."); }
    }

    private static String effectiveHash(String ownerId, String requestHash) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest((ownerId + "\n" + requestHash).getBytes(StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(digest);
        } catch (Exception exception) { throw new IllegalStateException("SHA-256 is unavailable.", exception); }
    }

    private byte[] expandGzip(byte[] body) throws IOException {
        try (GZIPInputStream input = new GZIPInputStream(new ByteArrayInputStream(body));
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                if (output.size() + read > maxExpanded) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Expanded sync batch is too large.");
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        }
    }

    private String requiredText(JsonNode node, String name) {
        JsonNode value = node.get(name);
        if (value == null || value.isNull() || value.asText().isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Missing " + name + ".");
        return value.asText();
    }

    public record SyncAck(String batchId, List<String> acceptedIds, Instant receivedAt) {}
}
