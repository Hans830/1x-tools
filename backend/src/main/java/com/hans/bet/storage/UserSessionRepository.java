package com.hans.bet.storage;

import java.time.Instant;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserSessionRepository extends JpaRepository<UserSessionEntity, String> {
    Optional<UserSessionEntity> findByTokenHashAndExpiresAtAfter(String tokenHash, Instant now);
    void deleteAllByExpiresAtBefore(Instant now);
    void deleteAllByUserId(String userId);
}
