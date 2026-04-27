package xml_involatilememory.DataBase.WriteToDB;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class DbWriteBetSlipParserTest {

    private final BetSlipDbWriteRequestParser parser = new BetSlipDbWriteRequestParser();

    @Test
    void parse_shouldReadExplicitBetSlipTokens() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP
                accountId=1504141171
                date=2026-04-24
                time=12:30:56
                currency=EUR
                multiplier=2.500
                bonusStake=100.00
                totalPayout=2500.00
                status=PENDING
                createStatus=DRAFT
                totalStake=1000.00
                """);

        assertEquals(1, requests.size());
        BetSlipRequest request = requests.getFirst();
        assertEquals(1504141171, request.accountId());
        assertEquals(LocalDate.of(2026, 4, 24), request.recordedDate());
        assertEquals(LocalTime.of(12, 30, 56), request.recordedTime());
        assertEquals("EUR", request.currency());
        assertEquals(new BigDecimal("2.500"), request.multiplier());
        assertEquals(new BigDecimal("100.00"), request.bonusStake());
        assertEquals(new BigDecimal("2500.00"), request.totalPayout());
        assertEquals("PENDING", request.status());
        assertEquals("DRAFT", request.createStatus());
        assertEquals(new BigDecimal("1000.00"), request.totalStake());
    }

    @Test
    void parse_shouldReadImplicitBetSlipTokens() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP a1504141171 2026/04/24 12:30 XAF 2.500 1000.00
                """);

        assertEquals(1, requests.size());
        BetSlipRequest request = requests.getFirst();
        assertEquals(1504141171, request.accountId());
        assertEquals("XAF", request.currency());
        assertEquals(LocalDate.of(2026, 4, 24), request.recordedDate());
        assertEquals(LocalTime.of(12, 30), request.recordedTime());
        assertEquals(new BigDecimal("2.500"), request.multiplier());
        assertEquals(new BigDecimal("1000.00"), request.totalStake());
    }

    @Test
    void parse_shouldReadPrefixedImplicitStakeAndMultiplier() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP a1504141171 m3.125 s500.00
                """);

        assertEquals(1, requests.size());
        assertEquals(new BigDecimal("3.125"), requests.getFirst().multiplier());
        assertEquals(new BigDecimal("500.00"), requests.getFirst().totalStake());
    }

    @Test
    void parse_shouldReadImplicitStatusesInsideBetSlipParser() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP a1504141171 2.500 win active 1000.00
                """);

        assertEquals(1, requests.size());
        assertEquals("WON", requests.getFirst().status());
        assertEquals("ACTIVE", requests.getFirst().createStatus());
    }

    @Test
    void parse_shouldUseStakeAsBetSlipTrigger() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP a1504141171 multiplier=2.500 stake=1000.00 multiplier=3.000 stake=2000.00
                """);

        assertEquals(2, requests.size());
        assertEquals(new BigDecimal("2.500"), requests.get(0).multiplier());
        assertEquals(new BigDecimal("1000.00"), requests.get(0).totalStake());
        assertEquals(new BigDecimal("3.000"), requests.get(1).multiplier());
        assertEquals(new BigDecimal("2000.00"), requests.get(1).totalStake());
    }

    @Test
    void parse_shouldRestoreStateAfterScope() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP
                a1504141171 XAF multiplier=2.500 payout=2500.00
                {
                    accountNumber=1626482501 EUR odds=3.125 totalPayout=1562.50 totalStake=500.00
                }
                stake=1000.00
                """);

        assertEquals(2, requests.size());
        assertEquals(1626482501, requests.get(0).accountNumber());
        assertEquals("EUR", requests.get(0).currency());
        assertEquals(new BigDecimal("3.125"), requests.get(0).multiplier());
        assertEquals(new BigDecimal("1562.50"), requests.get(0).totalPayout());
        assertEquals(1504141171, requests.get(1).accountId());
        assertEquals("XAF", requests.get(1).currency());
        assertEquals(new BigDecimal("2.500"), requests.get(1).multiplier());
        assertEquals(new BigDecimal("2500.00"), requests.get(1).totalPayout());
    }

    @Test
    void parse_shouldRestoreStateAfterNestedScopes() {
        List<BetSlipRequest> requests = parser.parse("""
                BETSLIP a1 XAF m2.000
                {
                    a2 m3.000 s10.00
                    {
                        a3 m4.000 s20.00
                    }
                    s30.00
                }
                s40.00
                """);

        assertEquals(4, requests.size());
        assertEquals(2, requests.get(0).accountId());
        assertEquals(new BigDecimal("3.000"), requests.get(0).multiplier());
        assertEquals(3, requests.get(1).accountId());
        assertEquals(new BigDecimal("4.000"), requests.get(1).multiplier());
        assertEquals(2, requests.get(2).accountId());
        assertEquals(new BigDecimal("3.000"), requests.get(2).multiplier());
        assertEquals(1, requests.get(3).accountId());
        assertEquals(new BigDecimal("2.000"), requests.get(3).multiplier());
    }

    @Test
    void parse_shouldRejectTransactionTriggerInBetSlipOnlyParser() {
        assertThrows(RequestParserException.class, () -> parser.parse("""
                BETSLIP a1504141171 m2.500 amount=100.00
                """));
    }

    @Test
    void parse_shouldHandleLongBetSlipInput() {
        String input = """
                BETSLIP
                a1504141171
                2026.04.26
                18:05
                XAF
                multiplier=2.500
                payout=2500.00
                stake=1000.00
                {
                    accountNumber=1626482501
                    EUR
                    odds=3.125
                    bonusStake=50.00
                    totalPayout=1562.50
                    totalStake=500.00
                    {
                        date=2026-04-27
                        odds=4.000
                        stake=250.00
                    }
                    stake=600.00
                }
                stake=1200.00
                """;

        List<BetSlipRequest> requests = parser.parse(input);

        assertEquals(5, requests.size());
        assertEquals(new BigDecimal("1000.00"), requests.get(0).totalStake());
        assertEquals(1626482501, requests.get(1).accountNumber());
        assertEquals(new BigDecimal("4.000"), requests.get(2).multiplier());
        assertEquals(LocalDate.of(2026, 4, 27), requests.get(2).recordedDate());
        assertEquals(new BigDecimal("3.125"), requests.get(3).multiplier());
        assertEquals(1504141171, requests.get(4).accountId());
        assertEquals(new BigDecimal("2.500"), requests.get(4).multiplier());
    }
}
