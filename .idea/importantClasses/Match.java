package xml_involatilememory.classes.importantClasses;


import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

import static xml_involatilememory.classes.importantClasses.ArbitrageMixer.calculateGain;


public class Match{

    public final Team home;
    public final Team away;
    LinkedHashSet<EventInformation> eventInformation = new LinkedHashSet<>();
    private Instant startTime;
    private Instant endTime;
    private Date date;

    public Match() {
        home = Team.DEFAULT_HOME;
        away = Team.DEFAULT_AWAY;
    }

    public Match(Team home, Team away) {
        Null.checkNull(home, away);
        this.home = home;
        this.away = away;
    }

    public String asString() {
        return home.getTeamName() + " vs " + away.getTeamName();
    }


    public String toString() {
        return this.asString();
    }

    public static final Comparator<Match> comparator = (a, b) -> {
        if (a.getEndTime().isBefore(b.getStartTime())) {
            return -1;
        }
        if (b.getEndTime().isBefore(a.getStartTime())) {
            return 1;
        }
        return 0;
    };


    public boolean hasEvent(MatchEvent event) {
        return getInfoAllEvents().stream().anyMatch(ei -> ei.getEvent() == event);
    }


    public void addEventInfo(MatchEvent event, double multiplier) {
        Null.checkNull(event);
        eventInformation.add(new EventInformation(this, event, multiplier));
    }





    public boolean hasStarted() {
        return !Instant.now().isBefore(this.startTime);
    }


    public boolean hasFinished() {
        return !Instant.now().isBefore(this.endTime);
    }




    //-----------------setter--------------------


    public void setEndTime(Instant endTime) {
        this.endTime = endTime;
    }

    public void setStartTime(Instant startTime) {
        this.startTime = startTime;
    }

    public void setDate(Date date) {
        this.date = date;
    }



    //-----------------getter---------------------


    public Team getAway() {
        return away;
    }

    public Team getHome() {
        return home;
    }

    public Date getDate() {
        return date;
    }

    public Instant getEndTime() {
        if (endTime == null) {
            return startTime.plusSeconds(getDurationInSeconds());
        }
        return endTime;
    }

    public Instant getStartTime() {
        return startTime;
    }

    public Set<EventInformation> getInfoAllEvents() {
        return Set.copyOf(this.eventInformation);
    }

    public Set<EventInformation> getInfoAllEvents(Set<MatchEvent> events) throws Exception {
        Null.checkNull(events);
        Set<EventInformation> info_s = getInfoAllEvents().stream().filter(info -> events.contains(info.getEvent())).collect(Collectors.toSet());
        if (events.size() != info_s.size()) {
            throw new Exception("An event wasn't found");
        }
        return info_s;
    }

    public Status getStatus(MatchEvent event) throws Exception {
        return this.getInfoFor(event).getStatus();
    }

    private EventInformation getInfoFor(MatchEvent event) throws Exception {
        Null.checkNull1(event);
        Optional<EventInformation> ei = eventInformation.stream().filter(eventInformation1 -> eventInformation1.getEvent() == event).findFirst();
        try {
            return ei.orElseThrow();
        } catch (NoSuchElementException e) {
            throw new Exception(e);
        }
    }

    public List<Double> getMultipliers(Collection<MatchEvent> events) throws Exception {
        Null.checkNull(events);
        List<Double> multipliers = new ArrayList<>();
        for (MatchEvent event : events) {
            multipliers.add(this.getInfoFor(event).getMultiplier());
        }
        return multipliers;
    }

    public List<Double> getMultipliers(MatchEvent... events) throws Exception {
        return getMultipliers(Arrays.stream(events).toList());
    }

    public int getDurationInSeconds() {

        Instant startTime = getStartTime();
        Instant endTime = getEndTime();
        if (startTime != null && endTime != null) {
            return (int) Duration.between(startTime, endTime).getSeconds();
        }
        return -1;
    }

    public static int compareBasedOnGainTo(Collection<EventInformation> eventsM1, Collection<EventInformation> eventsM2){
        List<Double> multipliersForChosenEvent_this;
        List<Double> multipliersForChosenEvent_other;
        try {
           multipliersForChosenEvent_this = eventsM1.stream().map(EventInformation::getMultiplier).toList();
          multipliersForChosenEvent_other  = eventsM2.stream().map(EventInformation::getMultiplier).toList();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        double gainForThis= calculateGain(multipliersForChosenEvent_this);
        double gainForOther= calculateGain(multipliersForChosenEvent_other);
        if(gainForThis>gainForOther){
            return 1;
        }else if(gainForThis<gainForOther){
            return -1;
        }else if(gainForThis==gainForOther){
            return 0;
        }
        throw new RuntimeException("Unexplainable error");
    }

}
