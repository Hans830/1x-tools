package xml_involatilememory.classes;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
public interface BonusRetriever {
    static BetSlip getBestSlipForBonus(Predicate<BetSlip> betSlipPredicate, List<BetSlip> betSlips){
        Null.checkNull(betSlipPredicate,betSlips);

        Comparator<BetSlip> compareByOdds= Comparator.comparingDouble(BetSlip::getMultiplier);

        Optional<BetSlip> output= betSlips.stream().filter(betSlipPredicate).min(compareByOdds);
        if(output.isPresent()){
            return output.get();
        }
        throw new IllegalArgumentException("Valid Bet slips for predicate "+betSlipPredicate+" not found");
    }

}
