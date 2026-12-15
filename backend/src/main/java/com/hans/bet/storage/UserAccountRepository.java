package com.hans.bet.storage;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface UserAccountRepository extends JpaRepository<UserAccountEntity, String> {
    Optional<UserAccountEntity> findByUsernameIgnoreCase(String username);
    Optional<UserAccountEntity> findByAuthSubject(String authSubject);
    boolean existsByUsernameIgnoreCase(String username);
    List<UserAccountEntity> findAllByOrderByCreatedAtDesc();

    @Modifying
    @Transactional
    @Query("update UserAccountEntity account set account.passwordHash = :sentinel")
    int retireLocalPasswordHashes(@Param("sentinel") String sentinel);
}
