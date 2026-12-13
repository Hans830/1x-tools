package xml_involatilememory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;

public class BettingSimulator {

    record BetResult(
            int cycle,
            double startingBalance,
            double stake,
            boolean success,
            double payout,
            double endingBalance
    ) {}

    public static void main(String[] args) throws Exception {

        Path file = Path.of(
                "C:\\Users\\lando\\softwareprojects\\IdeaProjects\\Betting\\src\\main\\java\\xml_involatilememory\\random_file"
        );
        int cycles = 10000;
        double stakePercent = 10;

        List<BetResult> results =
                runSimulation(file, cycles, stakePercent);

        System.out.println("Completed " + results.size() + " bets.");
    }

    public static List<BetResult> runSimulation(
            Path file,
            int cycles,
            double stakePercent
    ) throws Exception {

        if (cycles <= 0 || !Double.isFinite(stakePercent)
                || stakePercent <= 0 || stakePercent > 100) {
            throw new IllegalArgumentException(
                    "Cycles must be positive and stake percentage must be > 0 and <= 100."
            );
        }

        String content = Files.readString(file);
        Map<String, Double> parameters = readParameters(content);

        double probability = required(parameters, "Probability of success");
        double balance = required(parameters, "Total amount including stake");
        double multiplier = required(parameters, "multiplier");

        if (!Double.isFinite(probability)
                || probability < 0 || probability > 100
                || !Double.isFinite(balance) || balance < 0
                || !Double.isFinite(multiplier) || multiplier < 1) {
            throw new IllegalArgumentException("Invalid file parameters.");
        }

        List<BetResult> results = new ArrayList<>();
        double lastStake = 0;

        for (int cycle = 1; cycle <= cycles && balance > 0; cycle++) {
            double startingBalance = balance;

            // Calculate a new stake before each bet.
            lastStake = balance * (stakePercent / 100);

            if (lastStake == 0) {
                break;
            }

            boolean success =
                    ThreadLocalRandom.current().nextDouble()
                            < probability / 100;

            double payout = success ? lastStake * multiplier : 0;
            balance = balance - lastStake + payout;

            if (!Double.isFinite(balance)) {
                throw new IllegalStateException("Balance became too large.");
            }

            results.add(new BetResult(
                    cycle,
                    startingBalance,
                    lastStake,
                    success,
                    payout,
                    balance
            ));
        }

        content = updateParameter(
                content, "Total amount including stake", balance
        );
        content = updateParameter(content, "stake", lastStake);

        StringBuilder output = new StringBuilder(content.stripTrailing());
        output.append("\n\nSimulation: ")
                .append(cycles).append(" requested cycles, ")
                .append(stakePercent).append("% stake\n");

        output.append(
                "Cycle | Starting balance | Stake | Result | Payout | Ending balance\n"
        );

        for (BetResult result : results) {
            output.append(String.format(
                    Locale.ROOT,
                    "%d | %.2f | %.2f | %s | %.2f | %.2f%n",
                    result.cycle(),
                    result.startingBalance(),
                    result.stake(),
                    result.success() ? "WIN" : "LOSS",
                    result.payout(),
                    result.endingBalance()
            ));
        }

        // All results are written together after the simulation.
        Files.writeString(file, output.toString());

        return results;
    }

    private static Map<String, Double> readParameters(String content) {
        Map<String, Double> parameters = new HashMap<>();

        for (String line : content.lines().toList()) {
            String[] parts = line.split(":", 2);

            if (parts.length != 2) {
                continue;
            }

            String key = parts[0].trim();

            if (key.equals("Probability of success")
                    || key.equals("Total amount including stake")
                    || key.equals("stake")
                    || key.equals("multiplier")) {

                double value = Double.parseDouble(
                        parts[1].trim().replace("%", "")
                );

                if (parameters.put(key, value) != null) {
                    throw new IllegalArgumentException(
                            "Duplicate parameter: " + key
                    );
                }
            }
        }

        return parameters;
    }

    private static double required(Map<String, Double> parameters, String key) {
        Double value = parameters.get(key);

        if (value == null) {
            throw new IllegalArgumentException("Missing parameter: " + key);
        }

        return value;
    }

    private static String updateParameter(
            String content, String key, double value
    ) {
        return content.replaceFirst(
                "(?m)^\\h*" + java.util.regex.Pattern.quote(key)
                        + ":[^\\r\\n]*",
                java.util.regex.Matcher.quoteReplacement(key + ": " + value)
        );
    }
}