package com.hans.bet.api;

import java.util.List;

public record SlipGenerationRequest(
        boolean summarize,
        String method,
        double amount,
        double minimumMultiplier,
        int numberOfEventPerSlip,
        List<MatchInput> matches
) {
    public record MatchInput(String id, String home, String away, String startTime, boolean setAside,
                             List<EventInput> events) {}
    public record EventInput(String name, double multiplier) {}
}
