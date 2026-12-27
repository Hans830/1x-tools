package com.hans.bet.api;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import com.fasterxml.jackson.databind.*;
import com.hans.bet.storage.*;
import static org.mockito.Mockito.*;
import java.math.BigDecimal;
import static com.hans.bet.api.LedgerLink.*;

class LedgerLinkTest {
    @Test void flowsAndOutcome(){
        var d=calculate(new Placement("set",0,UUID.randomUUID(),List.of(
            new Flow(new BigDecimal("100"),new BigDecimal("2")),
            new Flow(new BigDecimal("50"),new BigDecimal("3"))),new BigDecimal("1.03"),
            List.of(new Pick("m","Home win"))));
        assertEquals("360.50",d.payout());
        assertEquals(List.of("100.00","50.00"),d.stakes());
        assertEquals("Pending",outcome(d,new Results(Map.of(),Map.of())));
        assertEquals("Won",outcome(d,new Results(Map.of("m","Home win"),Map.of())));
        assertEquals("Lost",outcome(d,new Results(Map.of("m","Home win"),Map.of("m","Draw"))));
        assertThrows(IllegalArgumentException.class,()->calculate(new Placement("set",0,UUID.randomUUID(),List.of(),BigDecimal.ONE,d.picks())));
    }
    @Test void factsRefreshWithoutFinancialPosts() throws Exception {
        var mapper=new ObjectMapper();
        var fixtures=mock(FixtureRepository.class);
        var game=new FollowedFixture();
        game.resultKey="m";
        game.snapshot="{\"homeScore\":0}";
        when(fixtures.findAllByOwnerIdOrderByKickoffDesc("owner")).thenReturn(List.of(game));
        var payloads=new ArrayList<JsonNode>();
        class Client extends LedgerLink {
            Client(){super("",mapper,null,null,null,fixtures,null);}
            @Override JsonNode call(String path,Object body){
                assertEquals("facts",path);
                payloads.add(mapper.valueToTree(body));
                return mapper.createObjectNode().put("matched",2);
            }
        }
        var t=new LinkedTicket();
        t.id=UUID.randomUUID();t.accountId=UUID.randomUUID();t.subject="owner";t.debited=true;
        t.details=mapper.writeValueAsString(new Details(List.of("10","20"),"60",List.of(new Pick("m","Draw"))));
        var manual=new Results(Map.of("m","Home win"),Map.of("m","Draw"));
        var client=new Client();
        client.publishFacts("owner",List.of(t),manual);
        client.publishFacts("owner",List.of(t),manual);
        assertEquals(1,payloads.size());
        var pick=mapper.readTree(payloads.getFirst().path("details").asText()).at("/events/0");
        assertTrue(pick.path("manual").asBoolean());
        assertEquals("Draw",pick.path("result").asText());
        game.snapshot="{\"homeScore\":2}";
        client.publishFacts("owner",List.of(t),manual);
        assertEquals(2,mapper.readTree(payloads.get(1).path("details").asText()).at("/events/0/match/homeScore").asInt());
        new Client().publishFacts("owner",List.of(t),manual);
        assertEquals(payloads.get(1),payloads.get(2));
        when(fixtures.findAllByOwnerIdOrderByKickoffDesc("owner")).thenReturn(List.of());
        client.publishFacts("owner",List.of(t),manual);
        assertTrue(mapper.readTree(payloads.get(3).path("details").asText()).at("/events/0/match").isMissingNode());
    }
}
