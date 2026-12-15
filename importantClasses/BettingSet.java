package xml_involatilememory.classes.importantClasses;



import java.util.LinkedHashSet;
import java.util.Set;

public record BettingSet(
        BetSlip minMultiplierSlip,
        LinkedHashSet<BetSlip> betSlips,
        LinkedHashSet<Match> matches,
        Set<Match> setAssideMatches
) {

    public double arbitrageMultiplier(){
        double output = 0;
        for(BetSlip betSlip: betSlips){
            output = output + (1.0/betSlip.getMultiplier());
        }
        output = (1.0/output);
        return output;
    }
}
