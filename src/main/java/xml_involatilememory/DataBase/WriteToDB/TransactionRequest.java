package xml_involatilememory.DataBase.WriteToDB;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Objects;

/**
 * Input object for creating a transaction.
 *
 * Required:
 * - accountId or accountNumber
 * - amount
 * - transactionType
 *
 * Optional:
 * - date: defaults to LocalDate.now()
 * - time: defaults to LocalTime.now().withNano(0)
 * - currency: defaults to XAF
 * - simNumber: only for DEPOSIT/WITHDRAWAL relationship records
 * - betSlipId: only for BET/WIN relationship records
 */
public final class TransactionRequest {

    private final Integer accountId;
    private final Integer accountNumber;
    private final String simNumber;
    private final Integer betSlipId;
    private final LocalDate recordedDate;
    private final LocalTime recordedTime;
    private final BigDecimal amount;
    private final String currency;
    private final TransactionType transactionType;

    private TransactionRequest(Builder builder) {
        this.accountId = builder.accountId;
        this.accountNumber = builder.accountNumber;
        this.simNumber = normalizeBlankToNull(builder.simNumber);
        this.betSlipId = builder.betSlipId;
        this.recordedDate = builder.recordedDate == null ? LocalDate.now() : builder.recordedDate;
        this.recordedTime = builder.recordedTime == null ? LocalTime.now().withNano(0) : builder.recordedTime.withNano(0);
        this.amount = Objects.requireNonNull(builder.amount, "amount must be given");
        this.currency = normalizeBlankToNull(builder.currency) == null ? "XAF" : builder.currency.trim().toUpperCase();
        this.transactionType = Objects.requireNonNull(builder.transactionType, "transactionType must be given");

        if (this.accountId == null && this.accountNumber == null) {
            throw new IllegalArgumentException("accountId or accountNumber must be given");
        }
        if (this.amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("amount must be greater than 0");
        }
    }

    public static Builder builder() {
        return new Builder();
    }

    public Integer accountId() { return accountId; }
    public Integer accountNumber() { return accountNumber; }
    public String simNumber() { return simNumber; }
    public Integer betSlipId() { return betSlipId; }
    public LocalDate recordedDate() { return recordedDate; }
    public LocalTime recordedTime() { return recordedTime; }
    public BigDecimal amount() { return amount; }
    public String currency() { return currency; }
    public TransactionType transactionType() { return transactionType; }

    private static String normalizeBlankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    public static final class Builder {
        private Integer accountId;
        private Integer accountNumber;
        private String simNumber;
        private Integer betSlipId;
        private LocalDate recordedDate;
        private LocalTime recordedTime;
        private BigDecimal amount;
        private String currency;
        private TransactionType transactionType;

        public Builder accountId(Integer accountId) {
            this.accountId = accountId;
            return this;
        }

        public Builder accountNumber(Integer accountNumber) {
            this.accountNumber = accountNumber;
            return this;
        }

        public Builder simNumber(String simNumber) {
            this.simNumber = simNumber;
            return this;
        }

        public Builder betSlipId(Integer betSlipId) {
            this.betSlipId = betSlipId;
            return this;
        }

        public Builder recordedDate(LocalDate recordedDate) {
            this.recordedDate = recordedDate;
            return this;
        }

        public Builder recordedTime(LocalTime recordedTime) {
            this.recordedTime = recordedTime;
            return this;
        }

        public Builder amount(BigDecimal amount) {
            this.amount = amount;
            return this;
        }

        public Builder currency(String currency) {
            this.currency = currency;
            return this;
        }

        public Builder transactionType(TransactionType transactionType) {
            this.transactionType = transactionType;
            return this;
        }

        public TransactionRequest build() {
            return new TransactionRequest(this);
        }
    }
}
