package xml_involatilememory.classes.BettingAccounts;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Currency;
import java.util.Map;

public final class Money {

    private static final int SCALE = 2;
    private static final RoundingMode ROUNDING = RoundingMode.HALF_EVEN;
    public static final Currency DEFAULT_CURRENCY = Currency.getInstance("EUR");

    private final BigDecimal amount;
    private final Currency currency;

    // --- Exchange rates relative to EUR (base)
    private static final Map<String, BigDecimal> RATES = Map.of(
            "EUR", BigDecimal.ONE,
            "USD", new BigDecimal("1.10"),
            "GBP", new BigDecimal("0.85")
    );

    // --- Constructors

    public Money(BigDecimal amount) {
        this(amount, DEFAULT_CURRENCY);
    }

    public Money(BigDecimal amount, Currency currency) {
        if (amount == null || currency == null) {
            throw new IllegalArgumentException("Amount and currency must not be null");
        }

        this.amount = amount.setScale(SCALE, ROUNDING);
        this.currency = currency;
    }

    // --- Getters

    public BigDecimal getAmount() {
        return amount;
    }

    public Currency getCurrency() {
        return currency;
    }

    // --- Conversion method

    public Money convertTo(Currency targetCurrency) {
        if (targetCurrency == null) {
            throw new IllegalArgumentException("Target currency must not be null");
        }

        if (currency.equals(targetCurrency)) {
            return this;
        }

        BigDecimal rateFrom = getRate(currency);
        BigDecimal rateTo = getRate(targetCurrency);

        // Convert to EUR first, then to target
        BigDecimal amountInEur = amount.divide(rateFrom, SCALE, ROUNDING);
        BigDecimal converted = amountInEur.multiply(rateTo);

        return new Money(converted, targetCurrency);
    }

    private static BigDecimal getRate(Currency currency) {
        BigDecimal rate = RATES.get(currency.getCurrencyCode());
        if (rate == null) {
            throw new IllegalArgumentException("No rate for currency: " + currency);
        }
        return rate;
    }

    // --- Utility methods

    @Override
    public String toString() {
        return amount + " " + currency.getCurrencyCode();
    }
}