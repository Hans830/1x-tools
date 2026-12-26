package com.hans.bet.api;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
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
}
