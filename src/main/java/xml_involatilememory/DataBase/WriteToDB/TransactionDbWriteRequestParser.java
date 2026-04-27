package xml_involatilememory.DataBase.WriteToDB;

import java.util.List;
import java.util.Objects;

/**
 * Dedicated parser facade for transaction-only database write input.
 */
public final class TransactionDbWriteRequestParser {

    private final StatefulDbWriteRequestParser delegate;

    public TransactionDbWriteRequestParser() {
        this(new StatefulDbWriteRequestParser());
    }

    public TransactionDbWriteRequestParser(StatefulDbWriteRequestParser delegate) {
        this.delegate = Objects.requireNonNull(delegate, "delegate");
    }

    public List<TransactionRequest> parse(String text) {
        return delegate.parseTransactions(text);
    }

    public String toText(List<TransactionRequest> requests) {
        return delegate.toTransactionText(requests);
    }

    public String insertNeutralScope(String text, int characterIndex) {
        return delegate.insertNeutralScope(text, characterIndex);
    }
}
