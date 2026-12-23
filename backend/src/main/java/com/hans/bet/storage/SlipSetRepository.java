package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
import java.time.Instant;
import java.util.List;

public interface SlipSetRepository extends JpaRepository<SlipSetEntity, String> {
    Optional<SlipSetEntity> findByIdAndOwnerId(String id, String ownerId);
    Optional<SlipSetEntity> findByRequestHash(String requestHash);
    List<SlipSetEntity> findAllByOwnerIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByCreatedAtDesc(String ownerId, Instant from, Instant to);
    List<SlipSetEntity> findAllByCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByCreatedAtDesc(Instant from, Instant to);
    Optional<SlipSetEntity> findByViewKey(String viewKey);
    boolean existsByViewKey(String viewKey);
}
