package xml_involatilememory.parser;

import xml_involatilememory.classes.*;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parses betting input into Match objects containing EventInformation.
 * Rules implemented:
 * - first logical line defines mutually exclusive event groups: (HOME_WIN DRAW AWAY_WIN)
 * - comments:
 *      # line comment
 *      ## ... ## block comment
 * - logical records can span multiple physical lines inside { ... }
 * - events can be referenced by name or by index e0, e1, ...
 * - an event reference takes the first multiplier that appears AFTER it, before the next event reference
 * - unassigned multipliers are distributed in order to remaining events
 * - every match gets all events, missing values use default multiplier -1
 */
public class BetInputParser {

    private static final Pattern EVENT_GROUP_PATTERN = Pattern.compile("\\((.*?)\\)");
    private static final Pattern MULTIPLIER_PATTERN = Pattern.compile("[+-]?\\d+(?:[.,]\\d+)?");
    private static final Pattern EVENT_INDEX_PATTERN = Pattern.compile("e(\\d+)", Pattern.CASE_INSENSITIVE);

    private static final double DEFAULT_MULTIPLIER = -1.0;

    public static ParseResult parse(InputStream inputStream) {
        Objects.requireNonNull(inputStream, "inputStream must not be null");

        try (BufferedReader reader =
                     new BufferedReader(new InputStreamReader(inputStream, StandardCharsets.UTF_8))) {

            List<String> logicalLines = readLogicalLines(reader);
            if (logicalLines.isEmpty()) {
                throw new IllegalArgumentException("Input is empty.");
            }

            LinkedHashMap<EventName, MatchEvent> registry = parseEventDefinitions(logicalLines.getFirst());
            if (registry.isEmpty()) {
                throw new IllegalArgumentException("No events were defined.");
            }

            List<Match> matches = new ArrayList<>();
            for (int i = 1; i < logicalLines.size(); i++) {
                String logicalLine = logicalLines.get(i).trim();
                if (logicalLine.isBlank()) {
                    continue;
                }
                matches.add(parseMatchLine(logicalLine, i - 1, registry));
            }

            return new ParseResult(matches, new ArrayList<>(registry.values()));
        } catch (IOException e) {
            throw new RuntimeException("Failed to read betting input.", e);
        }
    }

    private static LinkedHashMap<EventName, MatchEvent> parseEventDefinitions(String firstLine) {
        LinkedHashMap<EventName, MatchEvent> registry = new LinkedHashMap<>();
        Matcher matcher = EVENT_GROUP_PATTERN.matcher(firstLine);

        boolean foundAnyGroup = false;
        while (matcher.find()) {
            foundAnyGroup = true;
            String content = matcher.group(1).trim();
            if (content.isEmpty()) {
                continue;
            }

            LinkedHashSet<MatchEvent> group = new LinkedHashSet<>();
            for (String rawToken : content.split("\\s+")) {
                if (rawToken.isBlank()) {
                    continue;
                }
                EventName eventName = parseEventName(rawToken);
                MatchEvent event = registry.computeIfAbsent(eventName, MatchEvent::new);
                group.add(event);
            }

            if (!group.isEmpty()) {
                MatchEvent.makeMutuallyExclusiveEvents(group);
            }
        }

        if (!foundAnyGroup) {
            throw new IllegalArgumentException("First line must contain event groups in parentheses.");
        }
        return registry;
    }

    private static Match parseMatchLine(String line, int lineIndex, LinkedHashMap<EventName, MatchEvent> registry) {
        ParsedMatchParts parts = splitMatchAndAssignments(line, lineIndex);
        List<String> tokens = tokenize(parts.assignmentPart);

        Map<MatchEvent, Double> resolvedMultipliers = resolveMultipliers(tokens, registry);

        Team home = new FootballTeam(parts.homeTeamName);
        Team away = new FootballTeam(parts.awayTeamName);
        FootBallMatch match = new FootBallMatch(home, away);

        for (Map.Entry<MatchEvent, Double> resolvedMultiplier : resolvedMultipliers.entrySet()) {
            match.addEventInfo(resolvedMultiplier.getKey(), resolvedMultiplier.getValue());
        }

        return match;
    }

    private static Map<MatchEvent, Double> resolveMultipliers(List<String> tokens, LinkedHashMap<EventName, MatchEvent> registry) {
        Map<MatchEvent, Double> explicitAssignments = new LinkedHashMap<>();
        boolean[] consumedMultiplier = new boolean[tokens.size()];

        for (int i = 0; i < tokens.size(); i++) {
            MatchEvent referencedEvent = registry.get(tryParseEventReference(tokens.get(i), registry));
            if (referencedEvent == null) {
                continue;
            }

            if (explicitAssignments.containsKey(referencedEvent)) {
                throw new IllegalArgumentException("Event " + referencedEvent + " was explicitly referenced more than once.");
            }

            Double explicitMultiplier = null;
            for (int j = i + 1; j < tokens.size(); j++) {
                if (tryParseEventReference(tokens.get(j), registry) != null) {
                    break;
                }

                if (!consumedMultiplier[j] && isMultiplierToken(tokens.get(j))) {
                    explicitMultiplier = parseMultiplier(tokens.get(j));
                    consumedMultiplier[j] = true;
                    break;
                }
            }

            explicitAssignments.put(referencedEvent, explicitMultiplier != null ? explicitMultiplier : DEFAULT_MULTIPLIER);
        }

        List<Double> unassignedMultipliers = new ArrayList<>();
        for (int i = 0; i < tokens.size(); i++) {
            if (!consumedMultiplier[i] && isMultiplierToken(tokens.get(i))) {
                unassignedMultipliers.add(parseMultiplier(tokens.get(i)));
            }
        }

        List<MatchEvent> remainingEvents = new ArrayList<>();
        for (MatchEvent event : registry.values()) {
            if(remainingEvents.size()==unassignedMultipliers.size()){
                break;
            }
            if (!explicitAssignments.containsKey(event)) {
                remainingEvents.add(event);
            }
        }

        if (unassignedMultipliers.size() > remainingEvents.size()) {
            throw new IllegalArgumentException(
                    "There are more unassigned multipliers (" + unassignedMultipliers.size() +
                            ") than remaining events (" + remainingEvents.size() + ")."
            );
        }

        Map<MatchEvent, Double> result = new LinkedHashMap<>(explicitAssignments);

        int remainingEventIndex = 0;
        for (Double unassignedMultiplier : unassignedMultipliers) {
                result.put(remainingEvents.get(remainingEventIndex++), unassignedMultiplier);
        }

        return result;
    }

    private static ParsedMatchParts splitMatchAndAssignments(String line, int lineIndex) {
        String normalized = line.replace(';', ' ').trim();
        if (normalized.isBlank()) {
            return new ParsedMatchParts("Home" + lineIndex, "Away" + lineIndex, "");
        }

        String[] words = normalized.split("\\s+");
        int vsIndex = -1;
        for (int i = 0; i < words.length; i++) {
            if ("vs".equalsIgnoreCase(words[i])) {
                vsIndex = i;
                break;
            }
        }

        if (vsIndex < 0) {
            return new ParsedMatchParts("Home" + lineIndex, "Away" + lineIndex, normalized);
        }

        if (vsIndex == 0) {
            throw new IllegalArgumentException("Missing home team before 'vs' in line: " + line);
        }

        String homeTeam = join(words, 0, vsIndex);

        int firstAssignmentIndex = words.length;
        for (int i = vsIndex + 1; i < words.length; i++) {
            if (looksLikeAssignmentToken(words[i])) {
                firstAssignmentIndex = i;
                break;
            }
        }

        String awayTeam = join(words, vsIndex + 1, firstAssignmentIndex);
        if (awayTeam.isBlank()) {
            awayTeam = "Away" + lineIndex;
        }

        String assignmentPart = firstAssignmentIndex < words.length
                ? join(words, firstAssignmentIndex, words.length)
                : "";

        return new ParsedMatchParts(homeTeam, awayTeam, assignmentPart);
    }

    private static boolean looksLikeAssignmentToken(String token) {
        return isMultiplierToken(token) || EVENT_INDEX_PATTERN.matcher(token).matches() || tryParseEventNameSilently(token) != null;
    }

    private static List<String> tokenize(String assignmentPart) {
        List<String> tokens = new ArrayList<>();
        if (assignmentPart == null || assignmentPart.isBlank()) {
            return tokens;
        }

        for (String token : assignmentPart.split("[;\\s]+")) {
            if (!token.isBlank()) {
                tokens.add(token.trim());
            }
        }
        return tokens;
    }

    private static List<String> readLogicalLines(BufferedReader reader) throws IOException {
        List<String> logicalLines = new ArrayList<>();
        boolean inBlockComment = false;
        boolean inBraceBlock = false;
        Deque<String> braceBuffer = new ArrayDeque<>();

        String rawLine;
        while ((rawLine = reader.readLine()) != null) {
            String processed = stripComments(rawLine, CommentState.of(inBlockComment));
            inBlockComment = CommentState.lastBlockState();

            if (processed.isBlank()) {
                continue;
            }

            String trimmed = processed.trim();

            if (!inBraceBlock) {
                if ("{".equals(trimmed)) {
                    inBraceBlock = true;
                    braceBuffer.clear();
                    continue;
                }
                if (trimmed.startsWith("{") && trimmed.endsWith("}") && trimmed.length() > 2) {
                    logicalLines.add(trimmed.substring(1, trimmed.length() - 1).trim());
                    continue;
                }
                if (trimmed.startsWith("{")) {
                    inBraceBlock = true;
                    String rest = trimmed.substring(1).trim();
                    if (!rest.isBlank()) {
                        braceBuffer.add(rest);
                    }
                    continue;
                }
                logicalLines.add(trimmed);
            } else {
                if ("}".equals(trimmed)) {
                    logicalLines.add(String.join(" ", braceBuffer));
                    braceBuffer.clear();
                    inBraceBlock = false;
                    continue;
                }
                if (trimmed.endsWith("}")) {
                    String beforeClose = trimmed.substring(0, trimmed.length() - 1).trim();
                    if (!beforeClose.isBlank()) {
                        braceBuffer.add(beforeClose);
                    }
                    logicalLines.add(String.join(" ", braceBuffer));
                    braceBuffer.clear();
                    inBraceBlock = false;
                    continue;
                }
                braceBuffer.add(trimmed);
            }
        }

        if (inBraceBlock) {
            throw new IllegalArgumentException("Unclosed multiline block '{ ... }'.");
        }
        if (inBlockComment) {
            throw new IllegalArgumentException("Unclosed block comment '## ... ##'.");
        }

        return logicalLines;
    }

    private static String stripComments(String line, CommentState state) {
        StringBuilder result = new StringBuilder();
        int i = 0;

        while (i < line.length()) {
            if (state.inBlockComment) {
                int end = line.indexOf("##", i);
                if (end < 0) {
                    CommentState.setLastBlockState(true);
                    return result.toString();
                }
                state.inBlockComment = false;
                i = end + 2;
                continue;
            }

            int blockStart = line.indexOf("##", i);
            int lineComment = line.indexOf('#', i);

            if (lineComment >= 0 && (blockStart < 0 || lineComment < blockStart)) {
                result.append(line, i, lineComment);
                CommentState.setLastBlockState(false);
                return result.toString();
            }

            if (blockStart >= 0) {
                result.append(line, i, blockStart);
                state.inBlockComment = true;
                i = blockStart + 2;
                continue;
            }

            result.append(line.substring(i));
            break;
        }

        CommentState.setLastBlockState(state.inBlockComment);
        return result.toString();
    }

    private static EventName tryParseEventReference(String token, LinkedHashMap<EventName, MatchEvent> registry) {
        EventName byName = tryParseEventNameSilently(token);
        if (byName != null) {
            if (!registry.containsKey(byName)) {
                throw new IllegalArgumentException("Event " + byName + " was not defined in the first line.");
            }
            return byName;
        }

        Matcher matcher = EVENT_INDEX_PATTERN.matcher(token);
        if (matcher.matches()) {
            int index = Integer.parseInt(matcher.group(1));
            List<EventName> eventNames = new ArrayList<>(registry.keySet());
            if (index < 0 || index >= eventNames.size()) {
                throw new IllegalArgumentException("Unknown event index: " + token);
            }
            return eventNames.get(index);
        }

        return null;
    }

    private static EventName parseEventName(String token) {
        try {
            return EventName.valueOf(token.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid event name: " + token, e);
        }
    }

    private static EventName tryParseEventNameSilently(String token) {
        try {
            return EventName.valueOf(token.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static boolean isMultiplierToken(String token) {
        return MULTIPLIER_PATTERN.matcher(token).matches();
    }

    private static double parseMultiplier(String token) {
        try {
            return Double.parseDouble(token.replace(',', '.'));
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Invalid multiplier: " + token, e);
        }
    }

    private static String join(String[] array, int fromInclusive, int toExclusive) {
        if (fromInclusive >= toExclusive) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = fromInclusive; i < toExclusive; i++) {
            if (!sb.isEmpty()) {
                sb.append(' ');
            }
            sb.append(array[i]);
        }
        return sb.toString().trim();
    }

    private record ParsedMatchParts(String homeTeamName, String awayTeamName, String assignmentPart) {
    }

    private static class CommentState {
        private static boolean lastBlockState;
        private boolean inBlockComment;

        private CommentState(boolean inBlockComment) {
            this.inBlockComment = inBlockComment;
        }

        static CommentState of(boolean inBlockComment) {
            return new CommentState(inBlockComment);
        }

        static void setLastBlockState(boolean value) {
            lastBlockState = value;
        }

        static boolean lastBlockState() {
            return lastBlockState;
        }
    }
}