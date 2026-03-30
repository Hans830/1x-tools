package xml_involatilememory.classes;

import org.jetbrains.annotations.NotNull;

import java.util.Comparator;
import java.util.Objects;

import static xml_involatilememory.classes.Status.PENDING;
import static xml_involatilememory.classes.Status.WIN;

public class EventInformation implements Comparable<EventInformation>{
    private final Match match;
    private final MatchEvent event;
    private double multiplier = -1;
    private Status status=Status.PENDING;


    public EventInformation(Match match, MatchEvent event, double multiplier) {
        this.match = match;
        this.event = event;
        this.multiplier = multiplier;
    }

    @Override
    public int hashCode() {
        return Objects.hash(getMatch(), getEvent());
    }

    @Override
    public boolean equals(Object o) {
        if (o == null || getClass() != o.getClass()) return false;
        EventInformation other = (EventInformation) o;
        return other.getMatch()==this.getMatch() && this.getEvent()==other.getEvent();
    }


    @Override
    public int compareTo( EventInformation o) {

        return (o==null)? -1: Comparator
                .comparing((EventInformation eI) -> eI.getMatch().toString())
                .thenComparing(EventInformation::getEvent)
                .compare(this, o);
    }

    public void setMultiplier(double multiplier) {
        if(multiplier<=1){
            throw new IllegalArgumentException("Multiplier: "+multiplier);
        }
        this.multiplier = multiplier;
    }

    public double getMultiplier() {
        return multiplier;
    }

    public Match getMatch() {
        return match;
    }

    public MatchEvent getEvent() {
        return event;
    }

    /**
     * @return the status of the event
     * @throws IllegalStateException if the match has ended but the state has not yet been actualized.
     */
    public Status getStatus(){
        Null.checkNull(status);
        return status;
    }

    /**
     *
     * @param status the status of this match
     * @throws StatusAlreadySetException the status is already set to won or loss
     * @throws StatusClashException a mutually exclusive event has already been set to win and we are try to set the status of
     * this to win
     */
    public void setStatus(Status status) throws StatusAlreadySetException, StatusClashException {
        Null.checkNull1(status);

        if (status == PENDING) {
            throw new IllegalArgumentException("The status can not be changed to pending");
        }
        //if the status has already been set to win or loss a new status can not be set
        //if Any mutually exclusive even has already then this can not be set to won
        if (this.getStatus() == WIN || this.getStatus() == Status.LOSS) {
            throw new StatusAlreadySetException("The status of " + this + " has already been set to" + this.getStatus());
        }
        //None of the mutually exclusive events to that of this in this match should have won
        if (status == WIN && match.getInfoAllEvents().stream().
                filter(eI -> eI.getEvent().isMutuallyExclusiveTo(this.getEvent())).
                anyMatch(eI -> eI.getStatus() == WIN)) {
            throw new StatusClashException("Another mutually exclusive even already won");
        }

        this.status=status;

    }

    @Override
    public String toString() {
        return match.asString()+" "+event+" "+multiplier;
    }

    public static class StatusAlreadySetException extends Exception{
        public StatusAlreadySetException(String message){
            super(message);
        }
    }

    public static class StatusClashException extends Exception{
        public StatusClashException(String message){
            super(message);
        }
    }

}
