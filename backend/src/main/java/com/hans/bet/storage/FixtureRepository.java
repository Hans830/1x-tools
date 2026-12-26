package com.hans.bet.storage;

import org.springframework.data.jpa.repository.JpaRepository;
import java.time.Instant;
import java.util.List;
public interface FixtureRepository extends JpaRepository<FollowedFixture,String>{
    List<FollowedFixture> findAllByOwnerIdOrderByKickoffDesc(String ownerId);
    List<FollowedFixture> findTop250ByNextCheckLessThanEqualOrderByNextCheckAsc(Instant now);
}
