package com.hans.bet.storage;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "synced_client_data", indexes = @Index(name = "idx_synced_client_data_updated_at", columnList = "updated_at"), uniqueConstraints =
        @UniqueConstraint(name = "uq_client_record", columnNames = {"client_id", "record_id"}))
public class SyncRecordEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "client_id", nullable = false, length = 128) private String clientId;
    @Column(name = "record_id", nullable = false, length = 128) private String recordId;
    @Column(nullable = false, length = 32) private String kind;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(nullable = false, columnDefinition = "text") private String payload;
    protected SyncRecordEntity() {}
    public SyncRecordEntity(String clientId, String recordId, String kind, Instant createdAt, Instant updatedAt, String payload) {
        this.clientId = clientId; this.recordId = recordId; this.kind = kind;
        this.createdAt = createdAt; this.updatedAt = updatedAt; this.payload = payload;
    }
    public void replace(String kind, Instant createdAt, Instant updatedAt, String payload) {
        this.kind = kind; this.createdAt = createdAt; this.updatedAt = updatedAt; this.payload = payload;
    }
    public String getClientId() { return clientId; }
    public String getRecordId() { return recordId; }
    public String getKind() { return kind; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public String getPayload() { return payload; }
}
