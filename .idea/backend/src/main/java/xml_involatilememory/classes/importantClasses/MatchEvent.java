package xml_involatilememory.classes.importantClasses;

import org.jetbrains.annotations.NotNull;

import java.util.*;

public class MatchEvent implements Comparable<MatchEvent>{

    private final EventName name;
    private final Set<MatchEvent> mutuallyExclusiveEvents = new HashSet<>();

    public MatchEvent(EventName name) {
        Null.checkNull(name);
        this.name = name;
        this.addMutuallyExclusiveEvents(mutuallyExclusiveEvents.toArray(new MatchEvent[0]));
    }

    /**
     * Makes this event mutually exclusive to each event on a list of event and vice versa
     * @param events the list of events which will be mutually exclusive to this event
     */
    public void addMutuallyExclusiveEvents(MatchEvent... events){
        if(Arrays.stream(events).toList().contains(this)){
            throw new IllegalArgumentException("The list of events, "+events+" contains this event");
        }
        this.mutuallyExclusiveEvents.addAll(List.of(events));
        for(MatchEvent event:events){
            if(!event.isMutuallyExclusiveTo(this)){
                event.addMutuallyExclusiveEvents(this);
            }
        }
    }

    /**
     * Checks if all elements in a list of events are mutually exclusive to each other
     */
    public static boolean areMutuallyExclusive(Set<MatchEvent> events){
        Null.checkNull(events);
        for(MatchEvent testEvent:events){
            for(MatchEvent controlEvent: events){
                if(testEvent!=controlEvent){
                    if(!controlEvent.isMutuallyExclusiveTo(testEvent)){
                        return false;
                    }
                }
            }
        }
        return true;
    }

    /**
     * Makes all the events in a list of events mutually exclusive to each other
     * @param events list of events to be checked
     */

    public static void makeMutuallyExclusiveEvents(Set<MatchEvent> events) {
        Null.checkNull(events);

        for(MatchEvent event:events){
            List<MatchEvent> temp=new ArrayList<>(events);
            temp.remove(event);
            event.addMutuallyExclusiveEvents(temp.toArray(new MatchEvent[0]));
        }
    }

    @Override
    public int hashCode() {
        return Objects.hash(getName());
    }

    @Override
    public boolean equals(Object o) {
        if (o == null || getClass() != o.getClass()) return false;
        MatchEvent other = (MatchEvent) o;
        return this.getName()==other.getName();
    }

    //---------------------getter and setter-------------------



    public boolean isMutuallyExclusiveTo(Collection<MatchEvent> events){
        return events.stream().allMatch(this::isMutuallyExclusiveTo);

    }
    public boolean isMutuallyExclusiveTo(MatchEvent event){
        return this.mutuallyExclusiveEvents.contains(event);
    }
    public boolean isMutuallyExclusiveTo(MatchEvent... events){
        return isMutuallyExclusiveTo(Arrays.stream(events).toList());
    }

    public EventName getName() {
        return name;
    }

        @Override
    public String toString() {
        return getName().toString() ;
    }


    public List<MatchEvent> getMutuallyExclusiveEvents() {
        return List.copyOf(mutuallyExclusiveEvents);
    }

    @Override
    public int compareTo(@NotNull MatchEvent o) {
        return - this.getName().compareTo(o.getName());
    }

    public interface StatusPredicate{
        Status getStatuts(Match match, MatchEvent event);
    }

}
