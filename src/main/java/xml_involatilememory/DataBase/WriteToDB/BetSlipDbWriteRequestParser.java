package xml_involatilememory.DataBase.WriteToDB;

import java.util.List;
import java.util.Objects;

/**
 * Dedicated parser facade for betslip-only database write input.
 */
public final class BetSlipDbWriteRequestParser {

    private final StatefulDbWriteRequestParser delegate;

    public BetSlipDbWriteRequestParser() {
        this(new StatefulDbWriteRequestParser());
    }

    public BetSlipDbWriteRequestParser(StatefulDbWriteRequestParser delegate) {
        this.delegate = Objects.requireNonNull(delegate, "delegate");
    }

    public List<BetSlipRequest> parse(String text) {
        return delegate.parseBetSlips(text);
    }

    public String toText(List<BetSlipRequest> requests) {
        return delegate.toBetSlipText(requests);
    }

    public String insertNeutralScope(String text, int characterIndex) {
        return delegate.insertNeutralScope(text, characterIndex);
    }
}
