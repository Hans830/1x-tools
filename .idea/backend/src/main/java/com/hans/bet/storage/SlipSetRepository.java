package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface SlipSetRepository extends JpaRepository<SlipSetEntity, String> {
    Optional<SlipSetEntity> findByRequestHash(String requestHash);
    Optional<SlipSetEntity> findByViewKey(String viewKey);
}
