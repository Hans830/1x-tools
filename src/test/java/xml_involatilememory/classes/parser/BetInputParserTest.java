package xml_involatilememory.classes.parser;

import org.junit.jupiter.api.Test;
import xml_involatilememory.classes.EventInformation;
import xml_involatilememory.classes.EventName;
import xml_involatilememory.classes.Match;
import xml_involatilememory.classes.MatchEvent;
import xml_involatilememory.parser.BetInputParser;
import xml_involatilememory.parser.ParseResult;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class BetInputParserTest {

    @Test
    void parse_shouldReadValidInput() throws Exception {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                               \s
                Manchester United vs Chelsea; HOME_WIN 2.10; DRAW 3.20; AWAY_WIN 3.80
                Liverpool vs Arsenal 2.00 3.30 4.10
                Bayern Munich vs Dortmund 2.50 HOME_WIN 1.95 3.60
                Real Madrid vs Barcelona HOME_WIN DRAW AWAY_WIN
                Juventus vs Inter e0 2.40 e1 3.00 e2 2.95
                2.20 3.40 3.10
                {
                Paris Saint Germain vs Marseille;
                HOME_WIN 1.80;
                DRAW 3.60;
                AWAY_WIN 4.50
                }
                ##
                ignored line
                Chelsea vs Spurs HOME_WIN 9.99
                ##
                Atletico Madrid vs Sevilla DRAW 3.10 2.05 3.90
                Napoli vs Roma 2.25 3.15
               \s""";

        BetInputParser parser = new BetInputParser();
        ParseResult result = parser.parse(toStream(input));

        assertEquals(List.of(EventName.HOME_WIN, EventName.DRAW, EventName.AWAY_WIN), result.getEvents());
        assertEquals(8, result.getMatches().size());

        Match first = result.getMatches().getFirst();
        assertMatch(first, "Manchester United", "Chelsea");
        assertMultiplier(first, EventName.HOME_WIN, 2.10);
        assertMultiplier(first, EventName.DRAW, 3.20);
        assertMultiplier(first, EventName.AWAY_WIN, 3.80);

        Match second = result.getMatches().get(1);
        assertMatch(second, "Liverpool", "Arsenal");
        assertMultiplier(second, EventName.HOME_WIN, 2.00);
        assertMultiplier(second, EventName.DRAW, 3.30);
        assertMultiplier(second, EventName.AWAY_WIN, 4.10);

        Match third = result.getMatches().get(2);
        assertMatch(third, "Bayern Munich", "Dortmund");
        assertMultiplier(third, EventName.HOME_WIN, 1.95);
        assertMultiplier(third, EventName.DRAW, 2.50);
        assertMultiplier(third, EventName.AWAY_WIN, 3.60);

        Match fourth = result.getMatches().get(3);
        assertMatch(fourth, "Real Madrid", "Barcelona");
        assertMultiplier(fourth, EventName.HOME_WIN, -1.0);
        assertMultiplier(fourth, EventName.DRAW, -1.0);
        assertMultiplier(fourth, EventName.AWAY_WIN, -1.0);

        Match fifth = result.getMatches().get(4);
        assertMatch(fifth, "Juventus", "Inter");
        assertMultiplier(fifth, EventName.HOME_WIN, 2.40);
        assertMultiplier(fifth, EventName.DRAW, 3.00);
        assertMultiplier(fifth, EventName.AWAY_WIN, 2.95);

        Match sixth = result.getMatches().get(5);
        assertMatch(sixth, "Home5", "Away5");
        assertMultiplier(sixth, EventName.HOME_WIN, 2.20);
        assertMultiplier(sixth, EventName.DRAW, 3.40);
        assertMultiplier(sixth, EventName.AWAY_WIN, 3.10);

        Match seventh = result.getMatches().get(6);
        assertMatch(seventh, "Paris Saint Germain", "Marseille");
        assertMultiplier(seventh, EventName.HOME_WIN, 1.80);
        assertMultiplier(seventh, EventName.DRAW, 3.60);
        assertMultiplier(seventh, EventName.AWAY_WIN, 4.50);

        Match eighth = result.getMatches().get(7);
        assertMatch(eighth, "Atletico Madrid", "Sevilla");
        assertMultiplier(eighth, EventName.HOME_WIN, 2.05);
        assertMultiplier(eighth, EventName.DRAW, 3.10);
        assertMultiplier(eighth, EventName.AWAY_WIN, 3.90);
    }

    @Test
    void parse_shouldApplyDefaultsForMissingMultipliers() throws Exception {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                Napoli vs Roma 2.25 3.15
                """;

        BetInputParser parser = new BetInputParser();
        ParseResult result = parser.parse(toStream(input));

        Match match = result.getMatches().getFirst();
        assertMultiplier(match, EventName.HOME_WIN, 2.25);
        assertMultiplier(match, EventName.DRAW, 3.15);
        assertMultiplier(match, EventName.AWAY_WIN, -1.0);
    }

    @Test
    void parse_shouldRejectUnknownEventName() {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                Manchester vs Chelsea INVALID_EVENT 2.0
                """;

        BetInputParser parser = new BetInputParser();
        assertThrows(IllegalArgumentException.class, () -> parser.parse(toStream(input)));
    }

    @Test
    void parse_shouldRejectUnknownEventIndex() {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                Manchester vs Chelsea e9 2.0
                """;

        BetInputParser parser = new BetInputParser();
        assertThrows(IllegalArgumentException.class, () -> parser.parse(toStream(input)));
    }

    @Test
    void parse_shouldRejectTooManyMultipliers() {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                Manchester vs Chelsea 2.0 3.0 4.0 5.0
                """;

        BetInputParser parser = new BetInputParser();
        assertThrows(IllegalArgumentException.class, () -> parser.parse(toStream(input)));
    }

    @Test
    void parse_shouldRejectDuplicateExplicitAssignment() {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                Manchester vs Chelsea HOME_WIN 2.0 HOME_WIN 3.0
                """;

        BetInputParser parser = new BetInputParser();
        assertThrows(IllegalArgumentException.class, () -> parser.parse(toStream(input)));
    }

    @Test
    void parse_shouldRejectMissingEventDefinitionLine() {
        String input = """
                Manchester vs Chelsea HOME_WIN 2.0 DRAW 3.0 AWAY_WIN 4.0
                """;

        BetInputParser parser = new BetInputParser();
        assertThrows(IllegalArgumentException.class, () -> parser.parse(toStream(input)));
    }

    @Test
    void parse_shouldRejectUnclosedBraceBlock() {
        String input = """
                (HOME_WIN DRAW AWAY_WIN)
                {
                Manchester vs Chelsea HOME_WIN 2.0
                """;

        BetInputParser parser = new BetInputParser();
        assertThrows(IllegalArgumentException.class, () -> parser.parse(toStream(input)));
    }

    private InputStream toStream(String text) {
        return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));
    }

    private void assertMatch(Match match, String expectedHome, String expectedAway) {
        assertEquals(expectedHome + " vs " + expectedAway, match.asString());
    }

    private void assertMultiplier(Match match, EventName eventName, double expected) throws Exception {
        MatchEvent event = match.getInfoAllEvents().stream()
                .map(EventInformation::getEvent)
                .filter(e -> e.getName() == eventName)
                .findFirst()
                .orElseThrow();

        double actual = match.getMultipliers(event).getFirst();
        assertEquals(expected, actual, 1e-9);
    }
}