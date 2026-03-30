package xml_involatilememory.parser;

import xml_involatilememory.classes.Match;
import xml_involatilememory.classes.MatchEvent;

import java.util.List;

public class ParseResult {
    private final List<Match> matches;
    private final List<MatchEvent> eventNames;

    public ParseResult(List<Match> matches, List<MatchEvent> eventNames) {
        this.matches = List.copyOf(matches);
        this.eventNames = List.copyOf(eventNames);
    }

    public List<Match> getMatches() {
        return matches;
    }

    public List<MatchEvent> getEvents() {
        return eventNames;
    }
}