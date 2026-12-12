package xml_involatilememory.classes.BetAccessories;


import xml_involatilememory.classes.*;
import xml_involatilememory.parser.BetInputParser;
import xml_involatilememory.parser.ParseResult;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;

import static xml_involatilememory.classes.ArbitrageMixer.calculateGain;
import static xml_involatilememory.classes.BetAccessories.FilePermissionUtil.makeReadOnly;
import static xml_involatilememory.classes.BetAccessories.FilePermissionUtil.makeWritable;
import static xml_involatilememory.classes.Match.compareBasedOnGainTo;

public class SlipCreate {

    private final static boolean SUMMARIZE = true;
    private final static double TOTAL_AMOUNT = 584933;
    private final static double BONUS = -100000;
    private final static double MINIMUM_MULTIPLIER_THRESHOLD = 1.8;
    private final static String FILE_PATH_STRING=
            "C:\\Users\\lando\\softwareprojects\\IdeaProjects\\Betting\\src\\main\\resources\\xml_involatilememory\\betting\\December-2026\\bets_2026_12_11_retrieval";
    private final static Path FILE_PATH=Path.of(FILE_PATH_STRING);
    final static int NUMBER_OF_ACCOUNTS = 1;
    private final static int NUMBER_OF_EVENTS_PER_SLIP=1;

    private final static Comparator<Map.Entry<? extends Collection<BetSlip>,BetSlip>> PROFITABILITY =
            (combination1,combination2)->{

        double determinant1= profitablitityOf(combination1.getKey(),combination1.getValue());

        double determinant2=profitablitityOf(combination2.getKey(),combination2.getValue());

        /*one bet combination is more profitable than the other, the profit determinant calculated by
        (((gain *(1+ choosen bonus betslip multiplier)+1)/(gain + 1)) is greater than that of the other
         */
                if(determinant1>determinant2){
                    return 1;
                }else if(determinant2>determinant1){
                    return -1;
                }
                return 0;
            };

    public static double profitablitityOf(Collection<BetSlip> betSlips, BetSlip bonusSlip){
        double gain1=calculateGain(betSlips.stream().map(BetSlip::getMultiplier).toList());
        double chosenMultiplier1=bonusSlip.getMultiplier();
        return (((gain1*(1.0+chosenMultiplier1))+1.0)/(gain1+1.0));
    }



    public static void main(String[] args) {

        makeWritable(FILE_PATH_STRING);
        System.out.println("Creating the matches for your given in put");
        Reactualise.setFilePath(FILE_PATH);

        List<Match> matchesTemp;
        ParseResult parseResult;


        String output;

        try (InputStream is = Files.newInputStream(FILE_PATH);
             InputStream is2 = Files.newInputStream(FILE_PATH)) {
            parseResult = BetInputParser.parse(is);
            output = stripComments(is2);
        } catch (IOException e) {
            System.out.println(FILE_PATH + " not found.");
            return;
        }

        try (OutputStream os = new FileOutputStream(String.valueOf(FILE_PATH));
             PrintStream ps = new PrintStream(os, true)) {

            ps.print(output);


            matchesTemp = parseResult.getMatches().stream()
                    .sorted((m1, m2) -> compareBasedOnGainTo(m1.getInfoAllEvents(), m2.getInfoAllEvents())).toList().reversed();

            if (matchesTemp.isEmpty()) {
                throw new IllegalStateException("No matches in parse result");
            }

            Match temp = null;
            List<Match> matches = new ArrayList<>();
            for(Match match: matchesTemp){
                if(match.getHome().getTeamName().trim().startsWith("___")){
                    temp = match;
                }else {
                    matches.add(match);
                }
            }
            final Match completingMatch = temp;
            assert (completingMatch != null);
            List<List<Match>> matchSubsets = SubsetFactory.orderedSubsetsOfSize(matches, NUMBER_OF_EVENTS_PER_SLIP);
            List<BetSlip> arbitrageSlips;
            Map.Entry<List<BetSlip>, BetSlip> summarizedSlipsPlusbonus;
            Map.Entry<List<BetSlip>, BetSlip> mostProfitableCombinationMap = null;

            int j = 0;
            if (matchSubsets.isEmpty()) {
                throw new IllegalStateException("No match subsets could be made");
            }
            for (List<Match> matchSubset : matchSubsets) {
                LinkedHashSet<Set<EventInformation>> matchesAsEventSets = matchesAsSetOFEvents(matchSubset);
                arbitrageSlips = ArbitrageMixer.createArbitrageSlips(matchesAsEventSets);
                if(SUMMARIZE) {
                    summarizedSlipsPlusbonus = summarizeSlips(arbitrageSlips, matchSubset);
                }else {
                    summarizedSlipsPlusbonus = new AbstractMap.SimpleEntry<>( arbitrageSlips,arbitrageSlips.getFirst());
                }
                if (mostProfitableCombinationMap == null) {
                    mostProfitableCombinationMap = summarizedSlipsPlusbonus;

                } else {
                    if (PROFITABILITY.compare(mostProfitableCombinationMap, summarizedSlipsPlusbonus) < 0) {
                        mostProfitableCombinationMap = summarizedSlipsPlusbonus;
                    }
                }
                j++;
            }

            System.out.println(j + "combinations checked out");
            BetSlip choosenBonusSlip = mostProfitableCombinationMap.getValue();
            List<BetSlip> mostProfitableCombination = mostProfitableCombinationMap.getKey();

            if(args.length==1){
                double intendedPayout= Double.parseDouble(args[0]);
            }if(args.length>1){
                throw new RuntimeException("There can not be more than one Arguement;");
            }else{
            if (BONUS > 0 && TOTAL_AMOUNT <= 0) {
                ArbitrageBonusRetriever.setStakes(BONUS, choosenBonusSlip, mostProfitableCombination);
            } else if (TOTAL_AMOUNT > 0 && BONUS <= 0) {
                ArbitrageMixer.setBetSlipStakesBasedOnTotalStake(TOTAL_AMOUNT, mostProfitableCombination, BetSlip::getMultiplier, BetSlip::setStake);
            } else {
                throw new IllegalStateException("Bonus and Total amount can't both be positive");
            }
            }

            StringBuilder summary = new StringBuilder();

            summary.append("###");

            summary.append("\n").append("Payout: ").append(choosenBonusSlip.getPayout());

            summary.append("\nSlips: ");

            EventInformation eventToCompleteBonus = completingMatch.getInfoAllEvents().stream().min(Comparator.comparingDouble(EventInformation::getMultiplier)).orElseThrow(() ->new RuntimeException("Error occured while trying to get the event with the minimum odd from %s.".formatted(completingMatch)));

            choosenBonusSlip.addEvents(eventToCompleteBonus);
            AtomicInteger i = new AtomicInteger();

            mostProfitableCombination.forEach(betSlip -> {
                summary.append("\n").append(i.getAndIncrement()).append(" ").append(betSlip);
            });

            choosenBonusSlip.removeEvent(eventToCompleteBonus);
           summary.append("\n");
            double totalStake = BetSlip.totalStake(mostProfitableCombination);
            summary.append("\n").append("Total stake: ").append(totalStake);
            double stakeFromBalance = totalStake - ((BONUS >= 0)?BONUS:0);
            summary.append("\n").append("Total stake from account balance: ").append(stakeFromBalance);
            double payout = choosenBonusSlip.getPayout();
            Reactualise.setPayoutTemp(payout);
            summary.append("\n").append("Expected payouts: ").append(Stream.iterate(payout, (a) -> a + payout)
                    .limit(NUMBER_OF_ACCOUNTS)
                    .map(a ->
                            new AbstractMap.SimpleEntry<String, String>(" " + Math.ceil(a.intValue() / payout) + " ",
                                    " " + a + " "))
                    .toList());
            double profit = calculateGain(mostProfitableCombination.stream().map(BetSlip::getMultiplier).toList());
            summary.append("\n").append("Profit relative to Stake (%): ").append(profit);
            summary.append("\n").append("Profitability: ").append(profitablitityOf(mostProfitableCombination, choosenBonusSlip));
            summary.append("\n").append("Profit: ").append(payout - stakeFromBalance).append(" ~ ").append((BONUS>=0? BONUS: 0) + MultiplierStakeHandler.round(profit * totalStake, 2));
            summary.append("\n").append("Payout: ").append(TOTAL_AMOUNT * (1 + profit));
            summary.append("\n").append("###");
            ps.println(summary);

        } catch (Exception e) {
            System.out.println("Output error " + e.getMessage());
        }
        makeReadOnly(FILE_PATH_STRING);
        System.out.println("Betslips Created");
    }


   private static LinkedHashSet<Set<EventInformation>> matchesAsSetOFEvents(List<Match> matches){
       LinkedHashSet<Set<EventInformation>> outputSet=new LinkedHashSet<>();
       for (Match match : matches) {
           outputSet.add(match.getInfoAllEvents());
       }
       return outputSet;
   }

   public static Map.Entry<List<BetSlip>,BetSlip> summarizeSlips(List<BetSlip> betSlips, List<Match> matches){
       Map<Match, TreeSet<MatchEvent>> possibleKeyMap = new LinkedHashMap<>();
       BetSlip bonusSlip=ArbitrageBonusRetriever.getBestSlipForBonus(
               (bs) -> bs.getEvents().stream().noneMatch(eI -> eI.getMultiplier() < MINIMUM_MULTIPLIER_THRESHOLD),
               new ArrayList<>(betSlips));
       bonusSlip.setWithBonus(true);

       for(Match match:matches){
           TreeSet<MatchEvent> value= new TreeSet<>();
           for(EventInformation ei:match.getInfoAllEvents()){
               value.add(ei.getEvent());
           }
           possibleKeyMap.put(match,value);
       }

       return new AbstractMap.SimpleEntry<>( ArbitrageBonusRetriever.summarizeSlips(matches, possibleKeyMap, betSlips, bonusSlip),bonusSlip);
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
