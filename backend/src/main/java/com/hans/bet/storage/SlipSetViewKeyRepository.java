package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;

public interface SlipSetViewKeyRepository extends JpaRepository<SlipSetViewKeyEntity, String> {
    void deleteAllBySlipSetId(String slipSetId);
}
