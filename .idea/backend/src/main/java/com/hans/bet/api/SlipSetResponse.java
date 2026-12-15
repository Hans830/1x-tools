package com.hans.bet.api;

import java.time.Instant;
import java.util.List;

public record SlipSetResponse(String id, String viewKey, String requestHash, boolean cached,
                              double payout, double totalStake, double totalNonBonusStake,
                              double profit, double profitability, Instant createdAt, List<Slip> slips) {
    public record Slip(int index, double multiplier, double stake, double payout, List<Event> events) {}
    public record Event(String match, String event, double multiplier) {}
}
