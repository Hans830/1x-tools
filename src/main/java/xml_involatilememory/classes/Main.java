package xml_involatilememory.classes;

import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static xml_involatilememory.classes.EventName.*;


public class Main {
    public static void main(String[] args) {
        List<FootBallMatch> matches=new ArrayList<>();
        MatchEvent.StatusPredicate predicate=(m,e)->Status.PENDING;
        Predicate<BetSlip> validFor10PercentBonus= (bs) -> bs.getEvents().stream().noneMatch(event-> event.getMultiplier() < 1.6);


        List<List<Double>> multplierSets= Stream.generate(()->MultiplierStakeHandler.generateMultiplier(3,-0.015,1,10)).limit(7).toList();
        List<MatchEvent> events=List.of(new MatchEvent(HOME_WIN), new MatchEvent(DRAW), new MatchEvent(AWAY_WIN));
        MatchEvent.makeMutuallyExclusiveEvents(new HashSet<>(events));
        FootBallMatch match;

        int matchIndex=0;
        Team home;
        Team away;

        for(List<Double> multiplierSet: multplierSets){

            int finalMatchIndex = matchIndex;
            int finalMatchIndex1 = matchIndex;

            home= () -> "Home"+ finalMatchIndex;
            away= () -> "Away"+ finalMatchIndex1;
            matches.add(createMatch(home,away,multiplierSet,events));

            matchIndex++;
        }


        List<BetSlip> betSlips=ArbitrageMixer.createArbitrageSlips(matches, new HashSet<>(events));
        BetSlip bonusSlip=BonusRetriever.getBestSlipForBonus(validFor10PercentBonus,betSlips);
        System.out.println("Bonus Slip: "+bonusSlip+"\n");

        ArbitrageBonusRetriever.setStakes(10000,bonusSlip,betSlips);
//
//        int index=0;
//        betSlips=betSlips.stream().sorted(BetSlip.compare()).toList();
//        matches.forEach(m-> {
//            System.out.print(m +": ");
//            try {
//                System.out.println(m.getEvents(events.stream().map(MatchEvent::getEventName).collect(Collectors.toSet())));
//            } catch (Exception e) {
//                throw new RuntimeException(e);
//            }
//        });
//        betSlips.forEach(System.out::println);
//
//        System.out.println();
        System.out.println("Percentage Gain: "+ ArbitrageMixer.getGain(betSlips)*100);
        System.out.println("Total stake: "+BetSlip.totalStake(betSlips));
        System.out.println("Total payout: "+betSlips.stream().findAny().map(slip-> slip.getStake()* slip.getMultiplier()).orElseThrow());
//
//        System.out.println();
//        System.out.println();


        List<BetSlip> summary=ArbitrageBonusRetriever.summarizeSlips(matches, new TreeSet<>(events),new ArrayList<>(betSlips),bonusSlip);

        ArbitrageBonusRetriever.setStakes(10000,bonusSlip,summary);
        System.out.println("Bonus Slip: "+bonusSlip+"\n");

        summary=summary.stream().sorted(BetSlip.getComparator()).toList();
        AtomicInteger index= new AtomicInteger();
        summary.forEach((bs)->System.out.println(index.getAndIncrement() +": "+ bs));


        System.out.println();
        System.out.println("Percentage Gain summary: "+ ArbitrageMixer.getGain(summary)*100);
        System.out.println("Total stake: "+BetSlip.totalStake(summary));
        System.out.println("Total payout: "+summary.stream().findAny().map(slip-> slip.getStake()* slip.getMultiplier()).orElseThrow());



    }

    public static FootBallMatch createMatch(Team home,Team Away,List<Double> multipliers, List<MatchEvent> events){
        if(multipliers.size()!=events.size()){
            throw new IllegalArgumentException("event size: "+events.size()+" multiplier size: "+multipliers.size());
        }
        FootBallMatch match=new FootBallMatch(home,Away);
        for(int i=0;i<multipliers.size();i++){
            match.addEventInfo(events.get(i),multipliers.get(i));
        }
        return match;
    }


}
