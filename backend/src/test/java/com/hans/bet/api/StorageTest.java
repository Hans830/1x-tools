package com.hans.bet.api;

import com.hans.bet.storage.*;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;

import static org.junit.jupiter.api.Assertions.*;

@DataJpaTest
class StorageTest {
    @Autowired FormulaRepository formulas;

    @Test void formulaLibraryFollowsAccountAndRejectsStaleWrites() throws Exception {
        var auth=org.mockito.Mockito.mock(AuthService.class);
        var account=org.mockito.Mockito.mock(UserAccountEntity.class);
        var req=new org.springframework.mock.web.MockHttpServletRequest();
        org.mockito.Mockito.when(auth.requireAccount(req)).thenReturn(account);
        org.mockito.Mockito.when(account.getId()).thenReturn("a");
        var api=new FormulaController(formulas,auth,new com.fasterxml.jackson.databind.ObjectMapper());
        var entry=new FormulaController.Formula(java.util.UUID.randomUUID(),"Profit",1,"max","return set.profit");
        var initial=new FormulaController.Library("a",null,java.util.List.of(entry));
        var stored=api.write(req,initial);
        assertEquals(stored,api.read(req));
        assertThrows(org.springframework.web.server.ResponseStatusException.class,()->api.write(req,initial));
        org.mockito.Mockito.when(account.getId()).thenReturn("b");
        assertTrue(api.read(req).items().isEmpty());
        assertThrows(org.springframework.web.server.ResponseStatusException.class,()->api.write(req,stored));
    }
    @Autowired SyncRecordRepository records;
    @Autowired SlipSetRepository sets;
    @Autowired UserAccountRepository users;
    private static final Instant TIME = Instant.parse("2026-01-01T00:00:00Z");

    private void save(String client, String kind, int seconds, String payload) {
        records.save(new SyncRecordEntity(client, payload, kind, TIME, TIME.plusSeconds(seconds), payload));
    }

    @Test void resultHistoryCombinesDevicesButNeverAccountsOrOtherKinds() {
        save("a:desktop", "match-results", 200, "correction");
        save("a:phone", "match-results", 1, "initial");
        save("aa:desktop", "match-results", 2, "foreign");
        save("a:desktop", "slip-set", 3, "set");
        assertEquals(java.util.List.of("initial","correction"),
                records.findAllByClientIdStartingWithAndKindOrderByUpdatedAtAscIdAsc("a:", "match-results")
                       .stream().map(SyncRecordEntity::getPayload).toList());
    }

    @Test void catalogSelectsLatestWithinAccountAndKind() {
        save("a:one", "teams", 1, "old");
        save("a:two", "teams", 5, "new");
        save("aa:one", "teams", 6, "foreign");
        save("a:one", "sports", 7, "other");
        assertEquals("new", records.findFirstByClientIdStartingWithAndKindOrderByUpdatedAtDescIdDesc(
                "a:", "teams").orElseThrow().getPayload());
        assertTrue(records.findFirstByClientIdStartingWithAndKindOrderByUpdatedAtDescIdDesc(
                "b:", "teams").isEmpty());
    }

    @Test void lookupAndHistoryRespectOwnerAndExclusiveEnd() {
        sets.save(new SlipSetEntity("s", "h", "v", "{}", "{}", TIME, "a"));
        sets.save(new SlipSetEntity("t", "i", "w", "{}", "{}", TIME.plusSeconds(1), "a"));
        sets.save(new SlipSetEntity("u", "j", "x", "{}", "{}", TIME, "b"));
        assertTrue(sets.findByIdAndOwnerId("s","b").isEmpty());
        assertTrue(sets.findByIdAndOwnerId("s","a").isPresent());
        var history = sets.findAllByOwnerIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByCreatedAtDesc(
                "a", TIME, TIME.plusSeconds(1));
        assertEquals(1, history.size());
        assertEquals("s", history.getFirst().getId());
    }

    @Test void retiringLegacyCredentialsIsIdempotent() {
        users.save(new UserAccountEntity("u","alice","old","USER",TIME));
        assertEquals(1, users.retireLocalPasswordHashes("retired"));
        assertEquals(0, users.retireLocalPasswordHashes("retired"));
    }
}
