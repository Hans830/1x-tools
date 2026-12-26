package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;
import java.time.Instant;

public interface SyncRecordRepository extends JpaRepository<SyncRecordEntity, Long> {
    List<SyncRecordEntity> findAllByClientIdStartingWithAndKindOrderByUpdatedAtAscIdAsc(String clientIdPrefix, String kind);
    Optional<SyncRecordEntity> findByClientIdAndRecordId(String clientId, String recordId);
    List<SyncRecordEntity> findAllByClientIdStartingWithAndRecordId(String clientIdPrefix, String recordId);
    Optional<SyncRecordEntity> findFirstByClientIdStartingWithAndKindOrderByUpdatedAtDescIdDesc(String clientIdPrefix, String kind);
    List<SyncRecordEntity> findAllByUpdatedAtGreaterThanEqualAndUpdatedAtLessThanOrderByUpdatedAtDesc(Instant from, Instant to);
}
