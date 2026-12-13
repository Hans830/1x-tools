package xml_involatilememory.DataBase.WriteToDB;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;

/**
 * Small usage example.
 * Change URL, USER, and PASSWORD before running.
 */
public final class ExampleMain {

    private static final String URL = "jdbc:mariadb://localhost:3306/betting_db";
    private static final String USER = "root";
    private static final String PASSWORD = "";

    public static void main(String[] args) throws Exception {
        try (Connection connection = DriverManager.getConnection(URL, USER, PASSWORD)) {
            BettingDbService service = new BettingDbService(connection);

            CreatedBetSlip betSlip = service.createBetSlip(
                    BetSlipRequest.builder()
                            .accountId(1504141171)
                            .totalStake(new BigDecimal("1000.00"))
                            .multiplier(new BigDecimal("2.500"))
                            .totalPayout(new BigDecimal("2500.00"))
                            .build()
            );

            System.out.println("Created betslip: " + betSlip);

            CreatedTransaction deposit = service.createTransaction(
                    TransactionRequest.builder()
                            .accountId(1504141171)
                            .simNumber("237689895306")
                            .amount(new BigDecimal("5000.00"))
                            .transactionType(TransactionType.DEPOSIT)
                            .build()
            );

            System.out.println("Created transaction: " + deposit);
        }
    }
}
