package xml_involatilememory.DataBase.WriteToDB;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.*;

class StatefulDbWriteRequestParserMixedTest {

    private final StatefulDbWriteRequestParser parser = new StatefulDbWriteRequestParser();

    @Test
    void parseAll_shouldParseTransactionAndBetSlipSections() {
        ParsedDbWriteRequests result = parser.parseAll("""
                TRANSACTION a1504141171 deposit 10.00XAF
                BETSLIP a1504141171 m2.500 s1000.00
                TRANSACTION withdrawal amount=5.00
                """);

        assertEquals(2, result.transactions().size());
        assertEquals(1, result.betSlips().size());
        assertEquals(TransactionType.DEPOSIT, result.transactions().get(0).transactionType());
        assertEquals(new BigDecimal("1000.00"), result.betSlips().getFirst().totalStake());
        assertEquals(TransactionType.WITHDRAWAL, result.transactions().get(1).transactionType());
    }

    @Test
    void insertNeutralScope_shouldNotChangeParsingMeaning() {
        String original = "TRANSACTION a1504141171 deposit 10.00XAF";
        String modified = parser.insertNeutralScope(original, original.indexOf("deposit"));

        ParsedDbWriteRequests before = parser.parseAll(original);
        ParsedDbWriteRequests after = parser.parseAll(modified);

        assertEquals(before.transactions().size(), after.transactions().size());
        assertEquals(before.transactions().getFirst().accountId(), after.transactions().getFirst().accountId());
        assertEquals(before.transactions().getFirst().transactionType(), after.transactions().getFirst().transactionType());
        assertEquals(before.transactions().getFirst().amount(), after.transactions().getFirst().amount());
        assertEquals(before.betSlips().size(), after.betSlips().size());
    }

    @Test
    void toText_shouldRoundTripTransactionRequests() {
        ParsedDbWriteRequests original = parser.parseAll("TRANSACTION a1504141171 deposit +237689895306 10.00XAF");

        String text = parser.toTransactionText(original.transactions());
        ParsedDbWriteRequests reparsed = parser.parseAll(text);

        assertEquals(1, reparsed.transactions().size());
        assertEquals(original.transactions().getFirst().accountId(), reparsed.transactions().getFirst().accountId());
        assertEquals(original.transactions().getFirst().transactionType(), reparsed.transactions().getFirst().transactionType());
        assertEquals(original.transactions().getFirst().amount(), reparsed.transactions().getFirst().amount());
    }

    @Test
    void toText_shouldRoundTripBetSlipRequests() {
        ParsedDbWriteRequests original = parser.parseAll("BETSLIP a1504141171 m2.500 totalPayout=2500.00 s1000.00");

        String text = parser.toBetSlipText(original.betSlips());
        ParsedDbWriteRequests reparsed = parser.parseAll(text);

        assertEquals(1, reparsed.betSlips().size());
        assertEquals(original.betSlips().getFirst().accountId(), reparsed.betSlips().getFirst().accountId());
        assertEquals(original.betSlips().getFirst().multiplier(), reparsed.betSlips().getFirst().multiplier());
        assertEquals(original.betSlips().getFirst().totalStake(), reparsed.betSlips().getFirst().totalStake());
    }
}
