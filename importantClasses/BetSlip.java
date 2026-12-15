package xml_involatilememory.classes.importantClasses;




import java.time.Instant;
import java.util.*;

public class BetSlip {
    private Instant timeStamp;
    private boolean withBonus;
    private final LinkedHashSet<EventInformation> events=new LinkedHashSet<>();
    private double stake=-1;

    public BetSlip(){
    }
    public BetSlip(Set<EventInformation> events) {
        Null.checkNull(events);
        this.addEvents(events);
    }
    public BetSlip(Set<EventInformation> events, double stake) {
        this(events);
        setStake(stake);
    }

    private static double round(double value, int decimalPlaces){
        return MultiplierStakeHandler.round(value, decimalPlaces);
    }

    private void addEvent(EventInformation event){
        Null.checkNull(event);
        if(!events.add(event)) {
            throw new UnsupportedOperationException("The event was not added to the betslip");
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

    public void removeEvents(EventInformation... events){
        Null.checkNull(events);
        Arrays.stream(events).forEach(this::removeEvent);
    }
    public void removeEvent(EventInformation event){
        this.events.remove(event);
    }

    private double getAccumulatorBonus(){
        return (events.size()<3 || this.isWithBonus())?1.0:1.03;
    }

    private double getProductsOfEventOdds(){
        Collection<EventInformation> events=this.getEvents();
        if(events.isEmpty()){
            throw new IllegalStateException("No events on this slip ");
        }
        double multiplierProduckt=1;
        for(EventInformation eI:events){
            multiplierProduckt= roundDown(multiplierProduckt * eI.getMultiplier(),3);
        }
        return multiplierProduckt;
    }

    public double getMultiplier() {
        return roundDown(this.getProductsOfEventOdds() * this.getAccumulatorBonus(),3);
    }

    public void setStake(double stake) {
        if (stake < 0) throw new IllegalArgumentException("Stake must be >= 0");
        this.stake = Math.ceil(stake*100.0)/100.0;
    }

    public LinkedHashSet<EventInformation> getEvents() {
        return new LinkedHashSet<>(this.events);
    }

    public double getStake() {
        return stake;
    }

    @Override
    public String toString() {

        String multiplierString;
        if(Objects.equals(this.getMultiplier(), this.getProductsOfEventOdds())){
            multiplierString = "Multiplier: " + this.getMultiplier();
        }else {
            multiplierString = "Multiplier: %s x %s => %s (verif: %s)".formatted(getAccumulatorBonus(), getProductsOfEventOdds(), this.getMultiplier(), getProductsOfEventOdds() * getStake());
        }
        multiplierString += (isWithBonus()?" (payout = %s)".formatted(this.getPayout()):"");

        return """
                Events: %s
                %s 
                Stake: %s
                """.formatted(this.events, multiplierString, this.getStake() );
    }


    public String printPossibilities(double desiredPayout, int numberOfPossibilieties) {
        //return this.toString();
        return "Events: "+this.events+
                "\nMultiplier: "+this.getMultiplier()+
                "\nStakes: "+this.getBetPosibilities(desiredPayout,numberOfPossibilieties).entrySet().stream()
                .map(entry-> new AbstractMap.SimpleEntry<>(" "+entry.getKey()+" "," "+entry.getValue()+" ")).toList() +
                "\n";
    }

    public Map<Integer,Double> getBetPosibilities(double atomicDesiredPayout, int numberOfPosibilities){
        Map<Integer,Double> betPosibilities=new TreeMap<>();
        for (double i=1.0;i<numberOfPosibilities+1;i++){
            betPosibilities.put((int)i,Math.ceil((i * atomicDesiredPayout * 100.0) / this.getMultiplier() )/100);
        }
        return betPosibilities;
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

    public static Comparator<BetSlip> getComparator(){
        return BetSlip::compare;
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

    public double getPayout() {
        if(getStake()<0 || getMultiplier()<0){
            return -1;
        }
        return  roundDown(getStake()*getMultiplier(),2);
    }

    public double roundDown(double value, double decimalPlaces){
        double decimalPlaceProtection=Math.pow(10,decimalPlaces);
        return (double)((int)(value*decimalPlaceProtection))/decimalPlaceProtection;
    }

    public void setWithBonus(boolean withBonus) {
        this.withBonus = withBonus;
    }

    public boolean isWithBonus() {
        return withBonus;
    }
}
