package com.hans.bet.storage;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "bet_user_sessions")
public class UserSessionEntity {
    @Id @Column(name = "token_hash", length = 64) private String tokenHash;
    @Column(name = "user_id", nullable = false, length = 36) private String userId;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;

    protected UserSessionEntity() {}
    public UserSessionEntity(String tokenHash, String userId, Instant expiresAt) {
        this.tokenHash = tokenHash; this.userId = userId; this.expiresAt = expiresAt;
    }
    public String getUserId() { return userId; }
    public Instant getExpiresAt() { return expiresAt; }
}
