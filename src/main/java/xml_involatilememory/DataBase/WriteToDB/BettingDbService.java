package xml_involatilememory.DataBase.WriteToDB;

import java.math.BigDecimal;
import java.sql.*;
import java.util.Objects;

/**
 * Small JDBC service for the given betting_db MariaDB schema.
 *
 * The two main methods are:
 * 1. createTransaction(TransactionRequest request)
 * 2. createBetSlip(BetSlipRequest request)
 */
public final class BettingDbService {

    private final Connection connection;

    public BettingDbService(Connection connection) {
        this.connection = Objects.requireNonNull(connection, "connection may not be null");
    }

    /**
     * Creates a transaction using accounttransactionsequence, then optionally links it to:
     * - simcardtransactiondetail when simNumber is given
     * - betsliptransactiondetail when betSlipId is given
     *
     * This method manages its own SQL transaction. If anything fails, all inserts are rolled back.
     */
    public CreatedTransaction createTransaction(TransactionRequest request) throws SQLException {
        Objects.requireNonNull(request, "request may not be null");

        boolean oldAutoCommit = connection.getAutoCommit();
        connection.setAutoCommit(false);

        try {
            int accountId = resolveAccountId(request.accountId(), request.accountNumber());
            int transactionId = nextTransactionId(accountId);

            insertTransaction(accountId, transactionId, request);

            if (request.simNumber() != null) {
                insertSimCardTransactionDetail(accountId, transactionId, request.transactionType(), request.simNumber());
            }

            if (request.betSlipId() != null) {
                insertBetSlipTransactionDetail(accountId, request.betSlipId(), transactionId, request.transactionType());
            }

            connection.commit();
            return new CreatedTransaction(accountId, transactionId);
        } catch (SQLException | RuntimeException ex) {
            connection.rollback();
            throw ex;
        } finally {
            connection.setAutoCommit(oldAutoCommit);
        }
    }

    /**
     * Creates only one row in betslip.
     * The betSlip_id is read/created/advanced in accountbetslipsequence.
     */
    public CreatedBetSlip createBetSlip(BetSlipRequest request) throws SQLException {
        Objects.requireNonNull(request, "request may not be null");

        boolean oldAutoCommit = connection.getAutoCommit();
        connection.setAutoCommit(false);

        try {
            int accountId = resolveAccountId(request.accountId(), request.accountNumber());
            int betSlipId = nextBetSlipId(accountId);

            insertBetSlip(accountId, betSlipId, request);

            connection.commit();
            return new CreatedBetSlip(accountId, betSlipId);
        } catch (SQLException | RuntimeException ex) {
            connection.rollback();
            throw ex;
        } finally {
            connection.setAutoCommit(oldAutoCommit);
        }
    }

    private int resolveAccountId(Integer accountId, Integer accountNumber) throws SQLException {
        if (accountId != null) {
            return accountId;
        }

        String sql = "SELECT account_id FROM account WHERE account_number = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountNumber);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) {
                    throw new SQLException("No account found for account_number " + accountNumber);
                }
                return rs.getInt("account_id");
            }
        }
    }

    private int nextTransactionId(int accountId) throws SQLException {
        String selectSql = "SELECT next_transaction_id FROM accounttransactionsequence WHERE account_id = ? FOR UPDATE";
        try (PreparedStatement ps = connection.prepareStatement(selectSql)) {
            ps.setInt(1, accountId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    int id = rs.getInt("next_transaction_id");
                    updateNextTransactionId(accountId, id + 1);
                    return id;
                }
            }
        }

        int firstId = findFirstFreeTransactionId(accountId);
        insertTransactionSequence(accountId, firstId + 1);
        return firstId;
    }

    private int findFirstFreeTransactionId(int accountId) throws SQLException {
        String sql = "SELECT COALESCE(MAX(transaction_id), 0) + 1 AS next_id FROM transactiontable WHERE account_id = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getInt("next_id");
            }
        }
    }

    private void updateNextTransactionId(int accountId, int nextId) throws SQLException {
        String sql = "UPDATE accounttransactionsequence SET next_transaction_id = ? WHERE account_id = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, nextId);
            ps.setInt(2, accountId);
            ps.executeUpdate();
        }
    }

    private void insertTransactionSequence(int accountId, int nextId) throws SQLException {
        String sql = "INSERT INTO accounttransactionsequence(account_id, next_transaction_id) VALUES (?, ?)";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            ps.setInt(2, nextId);
            ps.executeUpdate();
        }
    }

    private int nextBetSlipId(int accountId) throws SQLException {
        String selectSql = "SELECT next_betSlip_id FROM accountbetslipsequence WHERE account_id = ? FOR UPDATE";
        try (PreparedStatement ps = connection.prepareStatement(selectSql)) {
            ps.setInt(1, accountId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    int id = rs.getInt("next_betSlip_id");
                    updateNextBetSlipId(accountId, id + 1);
                    return id;
                }
            }
        }

        int firstId = findFirstFreeBetSlipId(accountId);
        insertBetSlipSequence(accountId, firstId + 1);
        return firstId;
    }

    private int findFirstFreeBetSlipId(int accountId) throws SQLException {
        String sql = "SELECT COALESCE(MAX(betSlip_id), 0) + 1 AS next_id FROM betslip WHERE account_id = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getInt("next_id");
            }
        }
    }

    private void updateNextBetSlipId(int accountId, int nextId) throws SQLException {
        String sql = "UPDATE accountbetslipsequence SET next_betSlip_id = ? WHERE account_id = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, nextId);
            ps.setInt(2, accountId);
            ps.executeUpdate();
        }
    }

    private void insertBetSlipSequence(int accountId, int nextId) throws SQLException {
        String sql = "INSERT INTO accountbetslipsequence(account_id, next_betSlip_id) VALUES (?, ?)";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            ps.setInt(2, nextId);
            ps.executeUpdate();
        }
    }

    private void insertTransaction(int accountId, int transactionId, TransactionRequest request) throws SQLException {
        String sql = """
                INSERT INTO transactiontable
                    (account_id, transaction_id, recorded_created_on, recorded_created_at, amount, currency, transaction_type)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """;

        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            ps.setInt(2, transactionId);
            ps.setDate(3, Date.valueOf(request.recordedDate()));
            ps.setTime(4, Time.valueOf(request.recordedTime()));
            ps.setBigDecimal(5, request.amount());
            ps.setString(6, request.currency());
            ps.setString(7, request.transactionType().name());
            ps.executeUpdate();
        }
    }

    private void insertSimCardTransactionDetail(
            int accountId,
            int transactionId,
            TransactionType transactionType,
            String simNumber
    ) throws SQLException {
        if (transactionType != TransactionType.DEPOSIT && transactionType != TransactionType.WITHDRAWAL) {
            throw new IllegalArgumentException("simNumber is only allowed for DEPOSIT or WITHDRAWAL transactions");
        }

        String sql = """
                INSERT INTO simcardtransactiondetail
                    (account_id, transaction_id, transaction_type, sim_number)
                VALUES (?, ?, ?, ?)
                """;

        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            ps.setInt(2, transactionId);
            ps.setString(3, transactionType.name());
            ps.setString(4, simNumber);
            ps.executeUpdate();
        }
    }

    private void insertBetSlipTransactionDetail(
            int accountId,
            int betSlipId,
            int transactionId,
            TransactionType transactionType
    ) throws SQLException {
        if (transactionType != TransactionType.BET && transactionType != TransactionType.WIN) {
            throw new IllegalArgumentException("betSlipId is only allowed for BET or WIN transactions");
        }

        String sql = """
                INSERT INTO betsliptransactiondetail
                    (account_id, betSlip_id, transaction_id, transaction_type)
                VALUES (?, ?, ?, ?)
                """;

        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            ps.setInt(2, betSlipId);
            ps.setInt(3, transactionId);
            ps.setString(4, transactionType.name());
            ps.executeUpdate();
        }
    }

    private void insertBetSlip(int accountId, int betSlipId, BetSlipRequest request) throws SQLException {
        String sql = """
                INSERT INTO betslip
                    (account_id, betSlip_id, recorded_created_on, recorded_created_at,
                     total_stake, bonus_stake, currency, multiplier, total_payout, status, create_status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """;

        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setInt(1, accountId);
            ps.setInt(2, betSlipId);
            ps.setDate(3, Date.valueOf(request.recordedDate()));
            ps.setTime(4, Time.valueOf(request.recordedTime()));
            ps.setBigDecimal(5, request.totalStake());
            ps.setBigDecimal(6, request.bonusStake());
            ps.setString(7, request.currency());
            ps.setBigDecimal(8, request.multiplier());
            setNullableBigDecimal(ps, 9, request.totalPayout());
            ps.setString(10, request.status());
            ps.setString(11, request.createStatus());
            ps.executeUpdate();
        }
    }

    private void setNullableBigDecimal(PreparedStatement ps, int index, BigDecimal value) throws SQLException {
        if (value == null) {
            ps.setNull(index, Types.DECIMAL);
        } else {
            ps.setBigDecimal(index, value);
        }
    }
}
