package com.hans.bet.api;

import com.fasterxml.jackson.databind.*;
import com.hans.bet.storage.*;
import java.util.*;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static com.hans.bet.api.LedgerLink.*;

@DataJpaTest
class AllocationTest {
    @Autowired TicketRepository tickets;
    @Autowired SelectionRepository selections;
    @Autowired FixtureRepository fixtures;
    @Autowired SyncRecordRepository changes;
    @Test void splitAndWholeAcrossAccounts()throws Exception{
        var auth=mock(AuthService.class);
        var req=new MockHttpServletRequest();
        var user=mock(UserAccountEntity.class);
        when(auth.requireAccount(req)).thenReturn(user);
        when(user.getId()).thenReturn("owner");
        when(user.getAuthSubject()).thenReturn(UUID.randomUUID().toString());
        var a=UUID.randomUUID();
        var b=UUID.randomUUID();
        var json=new ObjectMapper().findAndRegisterModules();
        var posts=new ArrayList<JsonNode>();
        var facts=new ArrayList<JsonNode>();
        var service=new LedgerLink("s".repeat(32),json,auth,selections,tickets,fixtures,changes){
            @Override JsonNode call(String path,Object body){
                if(path.startsWith("accounts"))return json.valueToTree(List.of(Map.of("id",a,"canEdit",true),Map.of("id",b,"canEdit",true)));
                if(path.equals("facts")){
                    JsonNode info=json.valueToTree(body);facts.add(info);
                    return json.valueToTree(Map.of("matched",info.path("won").asBoolean()?2:1));
                }
                assertEquals("post",path);
                posts.add(json.valueToTree(body));
                return json.valueToTree(Map.of("status","ACCEPTED"));
            }
        };
        service.choose(Set.of(a,b),req);
        var picks=List.of(new Pick("m","Home win"));
        var slip=new Capture("one",0,List.of(new Flow(new BigDecimal("100"),BigDecimal.TWO),
            new Flow(new BigDecimal("50"),new BigDecimal("3"))),BigDecimal.ONE,picks,true,List.of(1700000000200L,1700000000100L));
        var rows=service.capture(slip,req);
        assertEquals(2,service.capture(slip,req).size());
        var first=rows.stream().filter(t->t.flow()==1).findFirst().orElseThrow();
        var second=rows.stream().filter(t->t.flow()==2).findFirst().orElseThrow();
        service.retry();
        assertTrue(posts.isEmpty());
        service.assign(new Assignment(a,Map.of(first.id(),first.version())),req);
        service.assign(new Assignment(b,Map.of(second.id(),second.version())),req);
        service.retry();
        assertEquals(2,posts.size());
        assertEquals(b.toString(),posts.getFirst().get("account").asText());
        assertEquals(a.toString(),posts.getLast().get("account").asText());
        var game=new FollowedFixture();
        game.id="game";game.ownerId="owner";game.resultKey="m";game.snapshot="{\"outcome\":\"Home win\"}";
        fixtures.saveAndFlush(game);
        service.retry();service.retry();
        assertEquals(4,posts.size());
        assertEquals(4,facts.size());
        assertTrue(facts.getLast().path("details").asText().contains("Home win"));
        assertTrue(facts.getLast().path("won").asBoolean());
        assertEquals("150.00",posts.get(2).get("amounts").get(0).asText());
        assertEquals("200.00",posts.get(3).get("amounts").get(0).asText());
        var current=service.history(req).stream().filter(t->t.flow()==1).findFirst().orElseThrow();
        service.amend(new Amendment(first.id(),current.version(),new BigDecimal("120")),req);
        service.retry();service.retry();
        assertEquals(6,posts.size());
        assertEquals(1,posts.getLast().get("revision").asInt());
        assertEquals("240.00",posts.getLast().get("amounts").get(0).asText());
        var whole=service.capture(new Capture("one",1,List.of(slip.flows().getFirst()),BigDecimal.ONE,picks,false,List.of(0L)),req)
            .stream().filter(t->t.flow()==0).findFirst().orElseThrow();
        service.retry();assertEquals(6,posts.size());
        assertNull(whole.account());
        assertThrows(IllegalArgumentException.class,()->service.assign(new Assignment(UUID.randomUUID(),Map.of(whole.id(),whole.version())),req));
    }
}
