package xml_involatilememory.classes;

import xml_involatilememory.parser.BetInputParser;

import java.util.*;
import java.util.function.Predicate;
import java.util.stream.Collectors;

import static xml_involatilememory.classes.Match.compareBasedOnGainTo;

public class ArbitrageBonusRetriever{

    public static BetSlip getBestSlipForBonus(Predicate<BetSlip> isBonusValidSlip, List<BetSlip> betSlips){
        return BonusRetriever.getBestSlipForBonus(isBonusValidSlip, betSlips);
    }



    public static List<BetSlip> summarizeSlips(List<? extends Match> matches,
                                               Map<Match,TreeSet<MatchEvent>> mapOfPossibleEvents/*possible keys*/,
                                               List<BetSlip> betSlips,
                                               BetSlip... pivots) {

        Null.checkNull(matches, mapOfPossibleEvents, betSlips, pivots);
        return summarizeSlipsObj(matches,mapOfPossibleEvents, betSlips,pivots);
        //getting table parameters

    }
    public static List<BetSlip> summarizeSlips(List<? extends Match> matches,
                                               TreeSet<MatchEvent> possibleEvents/*possible keys*/,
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
        List<List<Optional<EventInformation>>> slipTable = new ArrayList<>();
        ArbitrageMixer.KeySmith<EventInformation, MatchEvent> recordKeySmith = EventInformation::getEvent;
        ArbitrageMixer.KeySmith<EventInformation, Match> columnKeySmith = EventInformation::getMatch;
        NavigableSet<Match> columns = new TreeSet<>((o1,o2)->-compareBasedOnGainTo(o1.getInfoAllEvents(),o2.getInfoAllEvents()));
        columns.addAll(matches);
        columns.reversed();
        for(BetSlip slip:betSlips){
            List<Optional<EventInformation>> row =new ArrayList<>();
            for(EventInformation ei:slip.getEvents()){
                row.add(Optional.of(ei));
            }
            slipTable.add(row);
        }


      //  slipTable = betSlips.stream().map(betSlip -> betSlip.getEvents().stream().map(Optional::of).collect(Collectors.toList())).collect(Collectors.toList());

        if (possibleEvents instanceof Set<?> set && set.stream().allMatch(e -> e instanceof MatchEvent)) {
            ArbitrageMixer.groupTableByColumns(slipTable, (TreeSet<MatchEvent>) possibleEvents, recordKeySmith, columnKeySmith, columns);//summarize
        } else if (possibleEvents instanceof Map<?, ?> map &&
                map.entrySet().
                        stream().
                        allMatch(e -> e.getKey() instanceof Match &&
                                e.getValue() instanceof Set<?> set && set.stream().allMatch(s -> s instanceof MatchEvent))) {
            ArbitrageMixer.groupTableByColumns(slipTable, (Map<Match,TreeSet<MatchEvent>>) possibleEvents, recordKeySmith, columnKeySmith, columns);//summarize
        } else {
            throw new IllegalArgumentException("possible Events must either be of type Set<MatchEvent> or Map<Match, Set<MatchEvent>");
        }


        //create slips from rows

        betSlips = slipTable.stream().map(row ->
                        new BetSlip(new LinkedHashSet<>(row.stream().filter(Optional::isPresent).
                                map(Optional::get).
                                collect(Collectors.toList())))).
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
