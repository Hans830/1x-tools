package com.hans.bet.storage;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "bet_slip_sets", uniqueConstraints = {
        @UniqueConstraint(name = "uq_slip_set_request_hash", columnNames = "request_hash"),
        @UniqueConstraint(name = "uq_slip_set_view_key", columnNames = "view_key")
})
public class SlipSetEntity {
    @Id @Column(length = 36) private String id;
    @Column(name = "request_hash", nullable = false, length = 64) private String requestHash;
    @Column(name = "owner_id", length = 36) private String ownerId;
    @Column(name = "view_key", nullable = false, length = 64) private String viewKey;
    @Column(name = "request_json", nullable = false, columnDefinition = "text") private String requestJson;
    @Column(name = "response_json", nullable = false, columnDefinition = "text") private String responseJson;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    protected SlipSetEntity() {}
    public SlipSetEntity(String id, String requestHash, String viewKey, String requestJson, String responseJson, Instant createdAt) {
        this(id, requestHash, viewKey, requestJson, responseJson, createdAt, null);
    }
    public SlipSetEntity(String id, String requestHash, String viewKey, String requestJson, String responseJson, Instant createdAt, String ownerId) {
        this.id = id; this.requestHash = requestHash; this.viewKey = viewKey;
        this.requestJson = requestJson; this.responseJson = responseJson; this.createdAt = createdAt;
        this.ownerId = ownerId;
    }
    public String getId() { return id; }
    public String getRequestHash() { return requestHash; }
    public String getOwnerId() { return ownerId; }
    public String getViewKey() { return viewKey; }
    public String getRequestJson() { return requestJson; }
    public String getResponseJson() { return responseJson; }
    public Instant getCreatedAt() { return createdAt; }
    public void updateResponse(String responseJson) { this.responseJson = responseJson; }
}
