package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface SyncRecordRepository extends JpaRepository<SyncRecordEntity, Long> {
    Optional<SyncRecordEntity> findByClientIdAndRecordId(String clientId, String recordId);
}
