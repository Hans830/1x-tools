package xml_involatilememory.classes;

import java.util.*;
import java.util.function.Predicate;

public class TimeBaseBonusRetriever{




    public static double getGain(List<BetSlip> betSlips) {
        return 0;
    }


    public static void setStakes(double bonusStake, List<BetSlip> betSlips, Predicate<BetSlip> bonusPredicate) {

    }
  /**
     * Creates n extra bet slips with the matches and events on the bonus slip as reference. n is the number of independent outcomes in the
     * bonus bet slip. It is assumed that the matches on
     * the bonus slip are all well spaced apart. These slips are meant to be staked on 1 after the other when.
     * So the n bet slips are meant to be templates in case an event on the bonus bet slip doesn't win and every until now bet on a bonus retriever
     * slip has lost. Then the amount bet on the nth slip is adjusted such that all the money lost is won back.
     * Note the odds of the bonus retriever slips can change. So one must pay attention
     * @return the retriever slips and the bonus slip itSelf.
     */
    public static List<BetSlip> createBetSlips(Set<Set<EventInformation>> setsOfEventsFromDifMatches, Predicate<EventInformation> predicate){
        BetSlip bonusSlip=createBonusSlip(predicate,setsOfEventsFromDifMatches);
        List<BetSlip> betSlips = new ArrayList<>();
        setsOfEventsFromDifMatches.forEach(set-> {
            int initialSize = set.size();
            new HashSet<>(set).forEach(eventInformation -> {
                        if (bonusSlip.getEvents().contains(eventInformation)) {
                            set.remove(eventInformation);
                        }else {
                            betSlips.add(new BetSlip(Set.of(eventInformation)));
                        }
                    }
            );
            if (set.size() - initialSize != 1) {
                throw new IllegalStateException("More than one element was removed from " + set);
            }

        });
        return betSlips;
    }

    /**
     * sets the stake on a list of bonusSlips created by the
     * @param bonus
     * @param bonusSlip
     * @param betSlips
     */
    public static void setStakes(double bonus, BetSlip bonusSlip, Set<BetSlip> betSlips){
        Null.checkNull(bonusSlip,bonusSlip);
        Null.areEmpty(betSlips);
        betSlips=new HashSet<>(betSlips);
        betSlips.remove(bonusSlip);
        List<EventInformation> events=betSlips.stream().
                flatMap(betSlip -> betSlip.getEvents().stream()).
                toList();
        bonusSlip.setStake(bonus);
        double totalStaked = bonus;
        double recoveryStake;//the amount staked to recover what has been lost
        List<BetSlip> betSlipsN;//the betslips whith the events mutually exclusive to the nth playing match
        double gain;
        List<EventInformation> sortEvents=bonusSlip.getEvents().
                stream().
                sorted((a,b)-> Match.comparator.compare(a.getMatch(),b.getMatch())).
                toList();
        for(EventInformation eI: sortEvents){
            //get the events which are mutually exclusive the match at the nth position in oder of the events in the bonus slip
            //bet slips should have only mutually exclusive events of one match
            betSlipsN=betSlips.stream().filter(betslip-> eI.getEvent().isMutuallyExclusiveTo(betslip.getEvents().stream().map(EventInformation::getEvent).toList())).toList();
            //calculate the gain which can be made from arbitrage of those events
            gain=ArbitrageMixer.calculateGain(betSlipsN.stream().map(BetSlip::getMultiplier).toList());
            if(gain<=0){
                throw new IllegalArgumentException("It is not possible to make profit with this list of tickets");
            }
            //calculate total output such that the gain is the total amount staked sofar
            recoveryStake=totalStaked/gain;
            //Set stakes based on desired output
            ArbitrageMixer.setBetSlipStakesBasedOnTotalStake(recoveryStake,betSlipsN,BetSlip::getMultiplier,BetSlip::setStake);
            //refresh the total amount which has been staked
            totalStaked+=recoveryStake;
        }
    }


    public static List<BetSlip> createBetSlips(BetSlip bonusSlip, List<? extends Match> matches, List<MatchEvent> events) {
        Null.checkNull(bonusSlip,matches,events,matches.stream().map(match -> List.of(match.getStartTime(),match.getEndTime())).toList());

        matches= matches.stream().sorted(Match.comparator).toList();
        for(int i=0;i<matches.size()-1;i++){
            if(Match.comparator.compare(matches.get(i),matches.get(i+1))==0){
                throw new IllegalArgumentException("The matches: "+ matches.get(i) +" and "+matches.get(i)+" over lap ");
            }
        }
        List<BetSlip> betSlips=new ArrayList<>();
        betSlips.add(bonusSlip);
        BetSlip temp;
        Match currentMatch;
        for(EventInformation event:bonusSlip.getEvents()){
            currentMatch=event.getMatch();
            for(MatchEvent name: events){
                if(name == event.getEvent()){
                    continue;
                }
                temp=new BetSlip();
                try {
                    temp.addEvents(currentMatch.getInfoAllEvents(Set.of(name)));
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
                betSlips.add(temp);
            }
        }

        return betSlips;
    }


    /**
     * Creates a bet slip with the minimum event from each set which is valid for the given predicate
     * @param eventValid The condition each event in the slip must fulfill
     * @param setsOfEventsFromDifMatches the set of sets of the events from the different matches
     * @return the bonus slip
     */
     public static BetSlip createBonusSlip(Predicate<EventInformation> eventValid, Set<Set<EventInformation>> setsOfEventsFromDifMatches){
        Null.checkNull(eventValid,setsOfEventsFromDifMatches);
        Null.areEmpty(setsOfEventsFromDifMatches);
        //check if the events in each set come from the same match
        setsOfEventsFromDifMatches.forEach(set-> {
                    //get match of the first element of the set
                    Match controlMatch = set.toArray(new EventInformation[0])[0].getMatch();
                    set.forEach(eI -> {
                                if (Objects.equals(controlMatch, eI.getMatch())) {
                                    throw new IllegalArgumentException("The event " + eI + " isn't from the same match as other events in the set " + set);
                                }
                            }
                    );
                }
        );

        BetSlip betSlip=new BetSlip();
        for(Set<EventInformation> eventsFromCurrentMatch: setsOfEventsFromDifMatches){
            //For each set of events from a match
            betSlip.addEvents(eventsFromCurrentMatch.stream().filter(eventValid).min(Comparator.comparingDouble(EventInformation::getMultiplier)).orElseThrow());
        }
        return betSlip;
    }

    private static EventInformation getMostSuitableEvent(Predicate<EventInformation> eventValid, Match match, List<MatchEvent> eventNames){
        Null.checkNull(eventValid,match,eventNames);
        return eventNames.stream().
                map(name->{
                    if(!match.hasEvent(name)){
                        throw new IllegalArgumentException(match+" does not have the event "+name);
                    }
                    try {
                        return match.getInfoAllEvents(Set.of(name)).stream().toList().getFirst();
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                }).
                filter(eventValid).
                min(Comparator.comparingDouble(EventInformation::getMultiplier)).orElseThrow();
    }
}
