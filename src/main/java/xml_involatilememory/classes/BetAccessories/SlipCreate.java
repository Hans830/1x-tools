package xml_involatilememory.classes.BetAccessories;

import xml_involatilememory.classes.*;
import xml_involatilememory.parser.BetInputParser;
import xml_involatilememory.parser.ParseResult;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

import static xml_involatilememory.classes.ArbitrageMixer.calculateGain;
import static xml_involatilememory.classes.EventName.*;
import static xml_involatilememory.classes.Match.compareBasedOnGainTo;

public class SlipCreate {

    final static double TOTAL_AMOUNT = 538999.93;
    final static double BONUS = 50000;
    public static void main(String[] args) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {

            System.out.println("Enter file path to odds . Type 'exit' to quit.");

            final List<MatchEvent> events = List.of(new MatchEvent(HOME_WIN), new MatchEvent(DRAW), new MatchEvent(AWAY_WIN));
            MatchEvent.makeMutuallyExclusiveEvents(new LinkedHashSet<>(events));
//            List<String> lines = new ArrayList<>();
            List<Match> matches;
            Map<Match,Set<EventInformation>> eventInformation;
            ParseResult parseResult;

            String line;
            while (true) {

                System.out.print("> ");
                line = reader.readLine();


                if (line == null || line.equalsIgnoreCase("exit")) {
                    break;
                }

                String output;
                Path path;
                try {
                    path = Path.of(line);
                } catch (InvalidPathException e) {
                    System.out.println(line + " is an invalid path. Type in a new path.");
                    continue;
                }

                try (InputStream is = Files.newInputStream(path);
                     InputStream is2 = Files.newInputStream(path)){
                    parseResult = BetInputParser.parse(is);
                    output = stripComments(is2)+"###";
                }catch (NoSuchFileException e){
                    System.out.println(line+ " not found.");
                    continue;
                }

                try (OutputStream os = new FileOutputStream(line);
                     PrintStream ps = new PrintStream(os,true)) {

                    ps.println(output);


                    matches = parseResult.getMatches().stream()
                            .sorted((m1,m2)-> compareBasedOnGainTo(m1.getInfoAllEvents(),m2.getInfoAllEvents())).toList().reversed();

                    eventInformation =new LinkedHashMap<>();
                    for(Match match: matches){
                        eventInformation.put(match,match.getInfoAllEvents());
                    }

                    if (eventInformation.isEmpty()) {
                        continue;
                    }

                    List<BetSlip> betSlips = ArbitrageMixer.createArbitrageSlips(new LinkedHashSet<>(eventInformation.values()));
                    BetSlip bonusSlip = ArbitrageBonusRetriever.getBestSlipForBonus((bs) -> bs.getEvents().stream().noneMatch(eI -> eI.getMultiplier() < 1.6), betSlips);
                    Map<Match, TreeSet<MatchEvent>> possibleKeyMap = new LinkedHashMap<>();
                    for(Match match:matches){
                        TreeSet<MatchEvent> value= new TreeSet<>();
                        for(EventInformation ei:match.getInfoAllEvents()){
                            value.add(ei.getEvent());
                        }
                        possibleKeyMap.put(match,value);
                    }
                           // matches.stream().collect(Collectors.toMap(m -> m, m -> new TreeSet<>(m.getInfoAllEvents().stream().map(EventInformation::getEvent).collect(Collectors.toSet()))));
                    betSlips = ArbitrageBonusRetriever.summarizeSlips(matches, possibleKeyMap, betSlips, bonusSlip);
                    ArbitrageBonusRetriever.setStakes(BONUS, bonusSlip, betSlips);
 //                   ArbitrageMixer.setBetSlipStakesBasedOnTotalStake(TOTAL_AMOUNT, betSlips, BetSlip::getMultiplier, BetSlip::setStake);

                    ps.println("Slips: ");
                    AtomicInteger i = new AtomicInteger();
                    betSlips.forEach(betSlip -> ps.println(i.getAndIncrement() + "" + betSlip));
                    ps.println();
                    double totalStake= BetSlip.totalStake(betSlips);
                    ps.println("Total stake: " +totalStake);
                    double stakeFromBalance=totalStake-BONUS;
                    ps.println("Total stake from account balance: "+stakeFromBalance);
                    double payout=betSlips.stream().findAny().map(BetSlip::getPayout).orElseThrow();
                    ps.println("Expected payout: "+payout);
                    double profit=calculateGain(betSlips.stream().map(BetSlip::getMultiplier).toList());
                    ps.println("Profit (%): "+profit);
                    ps.println("Profit: "+(payout-stakeFromBalance) +" ~ "+(BONUS+ MultiplierStakeHandler.round(profit*totalStake,2)));
                    ps.println("Payout: " + TOTAL_AMOUNT * (1 + profit));
                    ps.println("###");
                } catch (Exception e) {
                    try(PrintStream ps2=new PrintStream(new FileOutputStream(line,true),true)){
                        ps2.println("###");
                    }catch (Exception i){
                        throw new RuntimeException();
                    }
                    System.out.println("Output error "+e.getMessage());
                }
                System.out.println("> Ready for next file");
            }

        } catch (IOException e) {
            throw new RuntimeException("Error reading from console", e);
        }
        System.out.println("Rae");
    }

    public static String stripComments(InputStream inputStream) throws IOException {
        if (inputStream == null) {
            throw new NullPointerException("inputStream must not be null");
        }

        StringBuilder result = new StringBuilder();
        boolean insideBlockComment = false;

        try (BufferedReader reader =
                     new BufferedReader(new InputStreamReader(inputStream, StandardCharsets.UTF_8))) {

            String line;
            while ((line = reader.readLine()) != null) {
                String trimmed = line.trim();

                // Toggle block comment mode when a line is exactly ---
                if (trimmed.equals("###")) {
                    insideBlockComment = !insideBlockComment;
                    continue;
                }

                // Ignore everything inside block comments
                if (insideBlockComment) {
                    continue;
                }

                // Ignore line comments starting with --
                if (trimmed.startsWith("--")) {
                    continue;
                }

                result.append(line).append(System.lineSeparator());
            }
        }

        return result.toString();
    }
}
