package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;

public interface UserSessionRepository extends JpaRepository<UserSessionEntity, String> {
    void deleteAllByUserId(String userId);
}
