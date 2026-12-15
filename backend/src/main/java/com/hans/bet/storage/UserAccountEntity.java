package com.hans.bet.storage;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

@Entity
@Table(name = "bet_users", uniqueConstraints = @UniqueConstraint(name = "uq_bet_user_email", columnNames = "email"))
public class UserAccountEntity {
    @Id @Column(length = 36) private String id;
    @Column(name = "email", nullable = false, length = 254) private String username;
    @Column(name = "password_hash", nullable = false, length = 100) private String passwordHash;
    @Column(nullable = false, length = 16) private String role;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "auth_subject", length = 36, unique = true) private String authSubject;
    @Transient private boolean mustChangePassword;

    protected UserAccountEntity() {}
    public UserAccountEntity(String id, String username, String passwordHash, String role, Instant createdAt) {
        this.id = id; this.username = username; this.passwordHash = passwordHash; this.role = role; this.createdAt = createdAt;
    }
    public String getId() { return id; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public String getRole() { return role; }
    public Instant getCreatedAt() { return createdAt; }
    public String getAuthSubject() { return authSubject; }
    public boolean isMustChangePassword() { return mustChangePassword; }
    public void setMustChangePassword(boolean value) { mustChangePassword = value; }
    public void replacePassword(String value) { passwordHash = value; }
    public void setRole(String value) { role = value; }
    public void setUsername(String value) { username = value; }
    public void setAuthSubject(String value) { authSubject = value; }
}
