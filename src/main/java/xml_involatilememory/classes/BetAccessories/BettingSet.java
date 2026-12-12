package xml_involatilememory.classes.BetAccessories;

import xml_involatilememory.classes.BetSlip;

import java.util.Set;

public record BettingSet(
        BetSlip bonusSlip,
        Set<BetSlip> betSlips
) {
}
