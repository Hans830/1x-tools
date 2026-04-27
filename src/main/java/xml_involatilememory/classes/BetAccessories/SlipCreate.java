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

    private final static double TOTAL_AMOUNT = 1679051.15;
    private final static double BONUS = -108016.03;
    private final static double MINIMUM_MULTIPLIER_THRESHOLD =1.6;
    private final static String FILE_PATH_STRING="C:\\Users\\lando\\IdeaProjects\\Betting\\src\\main\\resources\\xml_involatilememory\\betting\\bets_27_05_2026_Premier_league";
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

        List<Match> matches;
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

            ps.println(output);


            matches = parseResult.getMatches().stream()
                    .sorted((m1, m2) -> compareBasedOnGainTo(m1.getInfoAllEvents(), m2.getInfoAllEvents())).toList().reversed();

            if (matches.isEmpty()) {
                throw new IllegalStateException("No matches in parse result");
            }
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
                summarizedSlipsPlusbonus = summarizeSlips(arbitrageSlips, matchSubset);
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


            ps.println("###");
            ps.println("Slips: ");
            AtomicInteger i = new AtomicInteger();
            mostProfitableCombination.forEach(betSlip -> {
                ps.println(i.getAndIncrement() + " " + betSlip.printPossibilities(choosenBonusSlip.getPayout(),NUMBER_OF_ACCOUNTS));
            });
            ps.println();
            double totalStake = BetSlip.totalStake(mostProfitableCombination);
            ps.println("Total stake: " + totalStake);
            double stakeFromBalance = totalStake - BONUS;
            ps.println("Total stake from account balance: " + stakeFromBalance);
            double payout = choosenBonusSlip.getPayout();
            Reactualise.setPayoutTemp(payout);
            ps.println("Expected payouts: " + Stream.iterate(payout, (a)-> a+payout)
                    .limit(NUMBER_OF_ACCOUNTS)
                    .map(a ->
                            new AbstractMap.SimpleEntry<String,String>(" "+Math.ceil(a.intValue()/payout)+" ",
                                    " "+a+" "))
                    .toList());
            double profit = calculateGain(mostProfitableCombination.stream().map(BetSlip::getMultiplier).toList());
            ps.println("Profit relative to Stake (%): " + profit);
            ps.println("Profitability: "+profitablitityOf(mostProfitableCombination,choosenBonusSlip));
            ps.println("Profit: " + (payout - stakeFromBalance) + " ~ " + (BONUS + MultiplierStakeHandler.round(profit * totalStake, 2)));
            ps.println("Payout: " + TOTAL_AMOUNT * (1 + profit));
            ps.println("###");

        } catch (Exception e) {
            try (PrintStream ps2 = new PrintStream(new FileOutputStream(String.valueOf(FILE_PATH), true), true)) {
                ps2.println("###");
            } catch (Exception i) {
                throw new RuntimeException();
            }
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
