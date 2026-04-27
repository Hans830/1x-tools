package xml_involatilememory.DataBase.WriteToDB;

import java.util.List;
import java.util.Objects;

/**
 * Combined parser output containing both transaction requests and betslip requests.
 */
public record ParsedDbWriteRequests(
        List<TransactionRequest> transactionRequests,
        List<BetSlipRequest> betSlipRequests
) {
    public ParsedDbWriteRequests {
        Objects.requireNonNull(transactionRequests, "transactionRequests");
        Objects.requireNonNull(betSlipRequests, "betSlipRequests");
        transactionRequests = List.copyOf(transactionRequests);
        betSlipRequests = List.copyOf(betSlipRequests);
    }
    public List<TransactionRequest> transactions() {
        return transactionRequests;
    }

    public List<BetSlipRequest> betSlips() {
        return betSlipRequests;
    }
}
