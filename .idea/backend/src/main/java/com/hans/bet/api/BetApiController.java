package com.hans.bet.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hans.bet.domain.SlipGenerationService;
import com.hans.bet.storage.SyncRecordEntity;
import com.hans.bet.storage.SyncRecordRepository;
import jakarta.transaction.Transactional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.GZIPInputStream;

@RestController
@RequestMapping("/api")
public class BetApiController {
    private final SlipGenerationService slips;
    private final SyncRecordRepository syncRecords;
    private final ObjectMapper mapper;
    private final int maxCompressed;
    private final int maxExpanded;

    public BetApiController(SlipGenerationService slips, SyncRecordRepository syncRecords, ObjectMapper mapper,
                            @Value("${bet.sync-max-compressed-bytes}") int maxCompressed,
                            @Value("${bet.sync-max-expanded-bytes}") int maxExpanded) {
        this.slips = slips; this.syncRecords = syncRecords; this.mapper = mapper;
        this.maxCompressed = maxCompressed; this.maxExpanded = maxExpanded;
    }

    @PostMapping("/slips/generate")
    public SlipSetResponse generate(@RequestHeader(value = "Content-Encoding", required = false) String encoding,
                                    @RequestBody byte[] body) throws IOException {
        if (body.length > maxCompressed) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Match request is too large.");
        byte[] decoded = "gzip".equalsIgnoreCase(encoding) ? expandGzip(body) : body;
        return slips.generate(mapper.readValue(decoded, SlipGenerationRequest.class));
    }

    @GetMapping("/view/{viewKey}")
    public SlipSetResponse view(@PathVariable String viewKey) { return slips.findByViewKey(viewKey); }

    @PostMapping("/sync/batches")
    @Transactional
    public SyncAck sync(@RequestHeader(value = "Content-Encoding", required = false) String encoding,
                        @RequestBody byte[] body) throws IOException {
        if (body.length > maxCompressed) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Compressed sync batch is too large.");
        byte[] expanded = body;
        if ("gzip".equalsIgnoreCase(encoding)) expanded = expandGzip(body);
        JsonNode root = mapper.readTree(expanded);
        String clientId = requiredText(root, "clientId");
        JsonNode records = root.path("records");
        if (!records.isArray()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "records must be an array.");
        List<String> accepted = new ArrayList<>();
        for (JsonNode record : records) {
            String id = requiredText(record, "id");
            String kind = requiredText(record, "kind");
            if (!List.of("matches", "slip-set", "calculator").contains(kind)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported local record kind.");
            Instant createdAt = Instant.parse(requiredText(record, "createdAt"));
            Instant updatedAt = Instant.parse(requiredText(record, "updatedAt"));
            JsonNode payload = record.path("payload");
            if (payload.isMissingNode()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Record payload is required.");
            String payloadJson = mapper.writeValueAsString(payload);
            var existing = syncRecords.findByClientIdAndRecordId(clientId, id);
            if (existing.isPresent()) {
                existing.get().replace(kind, createdAt, updatedAt, payloadJson);
                syncRecords.save(existing.get());
            } else {
                syncRecords.save(new SyncRecordEntity(clientId, id, kind, createdAt, updatedAt, payloadJson));
            }
            accepted.add(id);
        }
        return new SyncAck(root.path("batchId").asText(""), accepted, Instant.now());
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
