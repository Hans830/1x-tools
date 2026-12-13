package xml_involatilememory.DataBase.WriteToDB;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Objects;

/**
 * Input object for creating only a row in betslip.
 * The betSlip_id is generated from accountbetslipsequence.
 */
public final class BetSlipRequest {

    private final Integer accountId;
    private final Integer accountNumber;
    private final LocalDate recordedDate;
    private final LocalTime recordedTime;
    private final BigDecimal totalStake;
    private final BigDecimal bonusStake;
    private final String currency;
    private final BigDecimal multiplier;
    private final BigDecimal totalPayout;
    private final String status;
    private final String createStatus;

    private BetSlipRequest(BetSlipRequestBuilder betSlipRequestBuilder) {
        this.accountId = betSlipRequestBuilder.accountId;
        this.accountNumber = betSlipRequestBuilder.accountNumber;
        this.recordedDate = betSlipRequestBuilder.recordedDate == null ? LocalDate.now() : betSlipRequestBuilder.recordedDate;
        this.recordedTime = betSlipRequestBuilder.recordedTime == null ? LocalTime.now().withNano(0) : betSlipRequestBuilder.recordedTime.withNano(0);
        this.totalStake = Objects.requireNonNull(betSlipRequestBuilder.totalStake, "totalStake must be given");
        this.bonusStake = betSlipRequestBuilder.bonusStake == null ? BigDecimal.ZERO : betSlipRequestBuilder.bonusStake;
        this.currency = betSlipRequestBuilder.currency == null || betSlipRequestBuilder.currency.isBlank() ? "XAF" : betSlipRequestBuilder.currency.trim().toUpperCase();
        this.multiplier = Objects.requireNonNull(betSlipRequestBuilder.multiplier, "multiplier must be given");
        this.totalPayout = betSlipRequestBuilder.totalPayout;
        this.status = betSlipRequestBuilder.status == null || betSlipRequestBuilder.status.isBlank() ? "PENDING" : betSlipRequestBuilder.status.trim().toUpperCase();
        this.createStatus = betSlipRequestBuilder.createStatus == null || betSlipRequestBuilder.createStatus.isBlank() ? "DRAFT" : betSlipRequestBuilder.createStatus.trim().toUpperCase();

        if (this.accountId == null && this.accountNumber == null) {
            throw new IllegalArgumentException("accountId or accountNumber must be given");
        }
        if (this.totalStake.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("totalStake must be greater than 0");
        }
        if (this.bonusStake.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("bonusStake may not be negative");
        }
        if (this.multiplier.compareTo(BigDecimal.ONE) <= 0) {
            throw new IllegalArgumentException("multiplier must be greater than 1");
        }
    }

    public static BetSlipRequestBuilder builder() {
        return new BetSlipRequestBuilder();
    }

    public Integer accountId() { return accountId; }
    public Integer accountNumber() { return accountNumber; }
    public LocalDate recordedDate() { return recordedDate; }
    public LocalTime recordedTime() { return recordedTime; }
    public BigDecimal totalStake() { return totalStake; }
    public BigDecimal bonusStake() { return bonusStake; }
    public String currency() { return currency; }
    public BigDecimal multiplier() { return multiplier; }
    public BigDecimal totalPayout() { return totalPayout; }
    public String status() { return status; }
    public String createStatus() { return createStatus; }

    public static final class BetSlipRequestBuilder {
        private Integer accountId;
        private Integer accountNumber;
        private LocalDate recordedDate;
        private LocalTime recordedTime;
        private BigDecimal totalStake;
        private BigDecimal bonusStake;
        private String currency;
        private BigDecimal multiplier;
        private BigDecimal totalPayout;
        private String status;
        private String createStatus;

        public BetSlipRequestBuilder accountId(Integer accountId) {
            this.accountId = accountId;
            return this;
        }

        public BetSlipRequestBuilder accountNumber(Integer accountNumber) {
            this.accountNumber = accountNumber;
            return this;
        }

        public BetSlipRequestBuilder recordedDate(LocalDate recordedDate) {
            this.recordedDate = recordedDate;
            return this;
        }

        public BetSlipRequestBuilder recordedTime(LocalTime recordedTime) {
            this.recordedTime = recordedTime;
            return this;
        }

        public BetSlipRequestBuilder totalStake(BigDecimal totalStake) {
            this.totalStake = totalStake;
            return this;
        }

        public BetSlipRequestBuilder bonusStake(BigDecimal bonusStake) {
            this.bonusStake = bonusStake;
            return this;
        }

        public BetSlipRequestBuilder currency(String currency) {
            this.currency = currency;
            return this;
        }

        public BetSlipRequestBuilder multiplier(BigDecimal multiplier) {
            this.multiplier = multiplier;
            return this;
        }

        public BetSlipRequestBuilder totalPayout(BigDecimal totalPayout) {
            this.totalPayout = totalPayout;
            return this;
        }

        public BetSlipRequestBuilder status(String status) {
            this.status = status;
            return this;
        }

        public BetSlipRequestBuilder createStatus(String createStatus) {
            this.createStatus = createStatus;
            return this;
        }

        public BetSlipRequest build() {
            return new BetSlipRequest(this);
        }
    }
}
