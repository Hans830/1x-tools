package xml_involatilememory.classes;

import xml_involatilememory.parser.BetInputParser;

import java.util.*;
import java.util.function.Predicate;
import java.util.stream.Collectors;
public class ArbitrageBonusRetriever{

    public static BetSlip getBestSlipForBonus(Predicate<BetSlip> isBonusValidSlip, List<BetSlip> betSlips){
        return BonusRetriever.getBestSlipForBonus(isBonusValidSlip, betSlips);
    }



    public static List<BetSlip> summarizeSlips(List<? extends Match> matches,
                                               Map<Match, Set<MatchEvent>> mapOfPossibleEvents/*possible keys*/,
                                               List<BetSlip> betSlips,
                                               BetSlip... pivots) {

        Null.checkNull(matches, mapOfPossibleEvents, betSlips, pivots);
        return summarizeSlipsObj(matches,mapOfPossibleEvents, betSlips,pivots);
        //getting table parameters

    }
    public static List<BetSlip> summarizeSlips(List<? extends Match> matches,
                                               Set<MatchEvent> possibleEvents/*possible keys*/,
                                               List<BetSlip> betSlips,
                                               BetSlip... pivots) {


        Null.checkNull(matches, possibleEvents, betSlips, pivots);
        return summarizeSlipsObj(matches,possibleEvents, betSlips,pivots);
    }

    private static List<BetSlip> summarizeSlipsObj(List<? extends Match> matches,
                                                Object possibleEvents/*possible keys*/,
                                                List<BetSlip> betSlips,
                                                BetSlip... pivots) {
        betSlips.removeAll(Arrays.stream(pivots).toList());
        List<List<Optional<EventInformation>>> slipTable;
        ArbitrageMixer.KeySmith<EventInformation, MatchEvent> recordKeySmith = EventInformation::getEvent;
        ArbitrageMixer.KeySmith<EventInformation, Match> columnKeySmith = EventInformation::getMatch;
        NavigableSet<Match> columns = new TreeSet<>(Comparator.comparing(Match::asString));
        columns.addAll(matches);

        slipTable = betSlips.stream().map(betSlip -> betSlip.getEvents().stream().map(Optional::of).collect(Collectors.toList())).collect(Collectors.toList());

        if (possibleEvents instanceof Set<?> set && set.stream().allMatch(e -> e instanceof MatchEvent)) {
            ArbitrageMixer.groupTableByColumns(slipTable, (Set<MatchEvent>) possibleEvents, recordKeySmith, columnKeySmith, columns);//summarize
        } else if (possibleEvents instanceof Map<?, ?> map &&
                map.entrySet().
                        stream().
                        allMatch(e -> e.getKey() instanceof Match &&
                                e.getValue() instanceof Set<?> set && set.stream().allMatch(s -> s instanceof MatchEvent))) {
            ArbitrageMixer.groupTableByColumns(slipTable, (Map<Match,Set<MatchEvent>>) possibleEvents, recordKeySmith, columnKeySmith, columns);//summarize
        } else {
            throw new IllegalArgumentException("possible Events must either be of type Set<MatchEvent> or Map<Match, Set<MatchEvent>");
        }
        //create slips from rows
        betSlips = slipTable.stream().map(row ->
                        new BetSlip(row.stream().filter(Optional::isPresent).
                                map(Optional::get).
                                collect(Collectors.toSet()))).
                collect(Collectors.toList());
        betSlips.addAll(0,List.of(pivots));
        return betSlips;
    }



    public static double getGain(List<BetSlip> betSlips) {
        return ArbitrageMixer.getGain(betSlips);
    }

    public static void setStakes(double bonusStake, BetSlip bonusSlip, List<BetSlip> betSlips) {
        double totalPayOut=bonusSlip.getMultiplier()*bonusStake;
        ArbitrageMixer.setBetSlipStakesBasedOnTotalPayout(totalPayOut, betSlips, BetSlip::getMultiplier,BetSlip::setStake);
    }

    public static List<BetSlip> createBetSlips(List<? extends Match> matches, Set<MatchEvent> events) {
        return ArbitrageMixer.createArbitrageSlips(matches,events);
    }



//    //public BetSlip getBonusSlip(){
//        return getSlipForBonus(bonusCondition,betSlips);
//    }




}
