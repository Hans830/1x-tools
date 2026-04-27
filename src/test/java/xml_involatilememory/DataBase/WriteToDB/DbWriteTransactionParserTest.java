package xml_involatilememory.DataBase.WriteToDB;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class DbWriteTransactionParserTest {

    private final TransactionDbWriteRequestParser parser = new TransactionDbWriteRequestParser();

    @Test
    void parse_shouldReadExplicitTransactionTokens() {
        List<TransactionRequest> requests = parser.parse("""
                TRANSACTION
                accountId=1504141171
                date=2026-04-24
                time=12:30:56
                currency=EUR
                type=deposit
                sim=237689895306
                amount=5000.00
                """);

        assertEquals(1, requests.size());
        TransactionRequest request = requests.getFirst();
        assertEquals(1504141171, request.accountId());
        assertEquals(TransactionType.DEPOSIT, request.transactionType());
        assertEquals("237689895306", request.simNumber());
        assertEquals("EUR", request.currency());
        assertEquals(LocalDate.of(2026, 4, 24), request.recordedDate());
        assertEquals(LocalTime.of(12, 30, 56), request.recordedTime());
        assertEquals(new BigDecimal("5000.00"), request.amount());
    }

    @Test
    void parse_shouldReadImplicitTransactionTokens() {
        List<TransactionRequest> requests = parser.parse("""
                TRANSACTION a1504141171 2026/04/24 12:30 deposit +237689895306 5000.00XAF
                """);

        assertEquals(1, requests.size());
        TransactionRequest request = requests.getFirst();
        assertEquals(1504141171, request.accountId());
        assertEquals(1504141171, request.accountNumber());
        assertEquals(TransactionType.DEPOSIT, request.transactionType());
        assertEquals("237689895306", request.simNumber());
        assertEquals("XAF", request.currency());
        assertEquals(LocalDate.of(2026, 4, 24), request.recordedDate());
        assertEquals(LocalTime.of(12, 30), request.recordedTime());
        assertEquals(new BigDecimal("5000.00"), request.amount());
    }

    @Test
    void parse_shouldKeepQuotedTextAsOneToken() {
        List<TransactionRequest> requests = parser.parse("""
                TRANSACTION account=1504141171 type=withdrawal sim="237 689 895 306" amount=75.50XAF
                """);

        assertEquals(1, requests.size());
        assertEquals("237 689 895 306", requests.getFirst().simNumber());
    }

    @Test
    void parse_shouldUseAmountAsTransactionTrigger() {
        List<TransactionRequest> requests = parser.parse("""
                TRANSACTION a1504141171 deposit 10.00XAF withdrawal 20.00XAF
                """);

        assertEquals(2, requests.size());
        assertEquals(TransactionType.DEPOSIT, requests.get(0).transactionType());
        assertEquals(new BigDecimal("10.00"), requests.get(0).amount());
        assertEquals(TransactionType.WITHDRAWAL, requests.get(1).transactionType());
        assertEquals(new BigDecimal("20.00"), requests.get(1).amount());
    }

    @Test
    void parse_shouldRestoreStateAfterScope() {
        List<TransactionRequest> requests = parser.parse("""
                TRANSACTION
                a1504141171 XAF deposit
                {
                    account=1626482501 EUR withdrawal amount=10.00
                }
                amount=20.00
                """);

        assertEquals(2, requests.size());
        assertEquals(1626482501, requests.get(0).accountId());
        assertEquals("EUR", requests.get(0).currency());
        assertEquals(TransactionType.WITHDRAWAL, requests.get(0).transactionType());
        assertEquals(1504141171, requests.get(1).accountId());
        assertEquals("XAF", requests.get(1).currency());
        assertEquals(TransactionType.DEPOSIT, requests.get(1).transactionType());
    }

    @Test
    void parse_shouldRestoreStateAfterNestedScopes() {
        List<TransactionRequest> requests = parser.parse("""
                TRANSACTION a1 XAF deposit
                {
                    a2 withdrawal amount=10.00
                    {
                        a3 win amount=20.00
                    }
                    amount=30.00
                }
                amount=40.00
                """);

        assertEquals(4, requests.size());
        assertEquals(2, requests.get(0).accountId());
        assertEquals(TransactionType.WITHDRAWAL, requests.get(0).transactionType());
        assertEquals(3, requests.get(1).accountId());
        assertEquals(TransactionType.WIN, requests.get(1).transactionType());
        assertEquals(2, requests.get(2).accountId());
        assertEquals(TransactionType.WITHDRAWAL, requests.get(2).transactionType());
        assertEquals(1, requests.get(3).accountId());
        assertEquals(TransactionType.DEPOSIT, requests.get(3).transactionType());
    }

    @Test
    void parse_shouldRejectBetSlipTriggerInTransactionOnlyParser() {
        assertThrows(RequestParserException.class, () -> parser.parse("""
                TRANSACTION a1504141171 deposit stake=1000.00
                """));
    }

    @Test
    void parse_shouldHandleLongTransactionInput() {
        String input = """
                ## ignored block comment
                anything here
                ##
                TRANSACTION
                a1504141171
                2026.04.24
                12:30:56
                XAF
                deposit
                +237689895306
                5000.00XAF
                {
                    withdrawal
                    currency=EUR
                    amount=100.25
                    {
                        type=win
                        betSlipId=7
                        amount=250.00
                    }
                    amount=33.33
                }
                amount=44.44
                """;

        List<TransactionRequest> requests = parser.parse(input);

        assertEquals(5, requests.size());
        assertEquals(new BigDecimal("5000.00"), requests.get(0).amount());
        assertEquals(TransactionType.WITHDRAWAL, requests.get(1).transactionType());
        assertEquals(TransactionType.WIN, requests.get(2).transactionType());
        assertEquals(7, requests.get(2).betSlipId());
        assertEquals(TransactionType.WITHDRAWAL, requests.get(3).transactionType());
        assertEquals(TransactionType.DEPOSIT, requests.get(4).transactionType());
        assertEquals("XAF", requests.get(4).currency());
    }
}
