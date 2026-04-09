package xml_involatilememory.classes;

import xml_involatilememory.classes.BettingAccounts.Account;

import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

public class BetSlip {

    private final int ID;
    private final Account account;
    private LocalDate date;
    private Instant timeStamp;
    private final TreeSet<EventInformation> events=new TreeSet<>();
    private double stake=-1;
    private double multiplier=-1.0;
    private Double totalBonusStake;


    public BetSlip(int ID, Account account) {
        Null.checkNull(account);
        if(ID<=0){
            throw new IllegalArgumentException("ID must be a positive integer "+ID);
        }
        this.ID = ID;
        this.account = account;
    }

    public BetSlip(int ID, Account account, Collection<EventInformation> events) {
        this(ID,account);
    }


    private static double round(double value, int decimalPlaces){
        return MultiplierStakeHandler.round(value, decimalPlaces);
    }

    private void addEvent(EventInformation event){
        Null.checkNull(event);
        if(!events.add(event)) {
            return;
        }
        if(multiplier==-1){
            multiplier=event.getMultiplier();
        }else {
            multiplier=round(multiplier*event.getMultiplier(),3);
        }
    }

    public void addEvents(Collection<EventInformation> events){
        Null.checkNull(events);
        addEvents(events.toArray(new EventInformation[0]));
    }

    public void addEvents(EventInformation... events){
        Null.checkNull(events);
        Arrays.stream(events).forEach(this::addEvent);
    }


    public static double totalStake(List<BetSlip> betSlips) {
        if (betSlips == null) throw new NullPointerException("betSlips must not be null");
        double output=0;
        for(BetSlip bs:betSlips){
            output+=bs.getStake();
        }
        return output;
    }

    private int eventNameIndex(MatchEvent event){
        return Arrays.stream(EventName.values()).toList().indexOf(event.getName());
    }
    private double betSleepPositionDeterminant(int numberOfEvents){
        double mostValuablePosition=numberOfEvents-1;
        double determinant=0;
        for(int evenNameIndex: this.events.stream().map(eventInformation -> this.eventNameIndex(eventInformation.getEvent())).toList()){
            determinant+=(evenNameIndex*Math.pow(2,mostValuablePosition));
            mostValuablePosition--;
        }
        if(mostValuablePosition<-1){
            throw new RuntimeException();
        }
        return determinant;
    }


    public static int compare(BetSlip a,BetSlip b){
        int numberOfEvents=Math.min(a.getEvents().size(),b.getEvents().size());
        if(numberOfEvents==0){
            return (a.getEvents().isEmpty() && b.getEvents().isEmpty())?0:(a.getEvents().isEmpty())?-1:1;
        }
        Comparator<BetSlip> betSlipComparator = Comparator.comparing(betSlip -> new ArrayList<>(betSlip.getEvents()).getFirst().getEvent());
        
        for(int i=1;i<numberOfEvents;i++){
            int finalI = i;
            betSlipComparator = betSlipComparator.thenComparing(betSlip -> new ArrayList<>(betSlip.getEvents()).get(finalI).getEvent());
        }

        return betSlipComparator.compare(a,b);
        
    }

    public double calculateExpectedStake(){
       return getEvents().stream().map(EventInformation::getMultiplier).reduce((a,b)->a*b).orElseThrow();
    }



    //----------------------------setter-------------------------------


    public void setStake(double stake) {
        if (stake < 0) throw new IllegalArgumentException("Stake must be >= 0");
        this.stake = round(stake,2);
    }

    public void setMultiplier(double multiplier) {
        if(multiplier<=1){
            throw new IllegalArgumentException("Multiplier must be greater than 1 "+multiplier);
        }
        this.multiplier = multiplier;
    }

    public void setDate(LocalDate date) {
        Null.checkNull(date);
        if(date.isAfter(LocalDate.now())){
            throw new IllegalArgumentException("The date must be a date before today "+date);
        }
        this.date = date;
    }

    public void setTimeStamp(Instant timeStamp) {
        Null.checkNull(timeStamp);
        if(timeStamp.isAfter(Instant.now())){
            throw new IllegalArgumentException("The time must be a date before now "+timeStamp);
        }
        this.timeStamp = timeStamp;
    }

    public void setTotalBonusStake(Double totalBonusStake) {
        Null.checkNull(totalBonusStake);
        if(totalBonusStake<=0){
            throw new IllegalArgumentException("The bonus Stake must be positive");
        }
        this.totalBonusStake = totalBonusStake;
    }
    //----------------------------getter-------------------------------


    public int getID() {
        return ID;
    }

    public static Comparator<BetSlip> getComparator(){
        return BetSlip::compare;
    }

    public double getPayout() {
        if(getStake()<0 || getMultiplier()<0){
            return -1;
        }
        return  MultiplierStakeHandler.round(getStake()*getMultiplier(),2);
    }

    public double getMultiplier() {
        if(multiplier<0){
            throw new IllegalStateException("multiplier: "+multiplier);
        }
        return multiplier;
    }

    public double getStake() {
        return stake;
    }

    public Account getAccount() {
        return account;
    }

    public Set<EventInformation> getEvents() {
        return Set.copyOf(this.events);
    }

    public Double getTotalBonusStake() {
        return totalBonusStake;
    }

    public Instant getTimeStamp() {
        return timeStamp;
    }

    public LocalDate getDate() {
        return date;
    }

    //----------------------------------utilities-------------------------

    @Override
    public String toString() {

        return "Events: "+this.events+
                "\nMultiplier: "+this.getMultiplier()+
                "\nStake: "+this.getStake();
    }

    @Override
    public int hashCode() {
        return Objects.hash(getAccount(),getID());
    }

    @Override
    public boolean equals(Object o) {
        if (o == null || getClass() != o.getClass()) return false;
        BetSlip betSlip = (BetSlip) o;
        return getID() == betSlip.getID() && Objects.equals(getAccount(), betSlip.getAccount()) && Objects.equals(getEvents(), betSlip.getEvents());
    }
}
