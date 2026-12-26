package com.hans.bet.api;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class FixtureTest {
    private final ObjectMapper json=new ObjectMapper();
    private SportsFeed.Game football(String status)throws Exception{
        return SportsFeed.parse("football",json.readTree("""
          {"fixture":{"id":120,"date":"2026-03-01T23:15:00+00:00","status":{"short":"STATUS"}},
           "teams":{"home":{"name":"Köln"},"away":{"name":"Mainz"}},"league":{"name":"Cup"},
           "score":{"fulltime":{"home":1,"away":1}},"goals":{"home":3,"away":2}}
          """.replace("STATUS",status)));
    }
    @Test void regulationTimeOnly()throws Exception{
        assertEquals("Draw",football("PEN").outcome());
        assertEquals("Draw",football("FT").outcome());
        assertNull(football("2H").outcome());
        assertNull(football("PST").outcome());
        assertNull(football("TBD"));
    }
    @Test void lookupUsesLocalDayBothTeamsAndOptionalTime()throws Exception{
        ZoneId zone=ZoneId.of("Europe/Berlin");
        var game=football("NS");
        var list=List.of(game,game);
        var date=LocalDate.of(2026,3,2);
        var q=new FixtureController.Search("Football","Koln","Mainz",date,zone.toString(),"",null);
        assertEquals(2,FixtureController.candidates(q,list,zone).size());
        assertEquals("2026-03-02T00:15",FixtureController.local(game,zone));
        for(var bad:List.of(
            new FixtureController.Search("Football","Mainz","Koln",date,"","",null),
            new FixtureController.Search("Football","Koln","Mainz",date.minusDays(1),"","",null),
            new FixtureController.Search("Football","Koln","Mainz",date,"","02:00",null),
            new FixtureController.Search("Football","Koln","Mainz",date,"","",99L)))
            assertTrue(FixtureController.candidates(bad,list,zone).isEmpty());
    }
    @Test void gameScoresRequireFinalStatusAndNumbers()throws Exception{
        var row=json.readTree("""
            {"id":2,"date":"2026-03-01T23:15:00+00:00","status":{"short":"FT"},
            "teams":{"home":{"name":"A"},"away":{"name":"B"}},"scores":{"home":{"total":95},"away":{"total":99}}}
            """);
        assertEquals("Away win",SportsFeed.parse("basketball",row).outcome());
        assertEquals("Away win",SportsFeed.parse("baseball",row).outcome());
        var scores=(com.fasterxml.jackson.databind.node.ObjectNode)row.get("scores");
        scores.put("home",3).put("away",1);
        assertEquals("Home win",SportsFeed.parse("volleyball",row).outcome());
        scores.putNull("away");
        assertNull(SportsFeed.parse("volleyball",row).outcome());
    }
}
