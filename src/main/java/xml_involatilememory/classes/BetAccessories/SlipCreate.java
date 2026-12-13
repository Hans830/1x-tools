package xml_involatilememory.classes.BetAccessories;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static xml_involatilememory.classes.BetAccessories.SlipCreateServer.CreationPackage;
import static xml_involatilememory.classes.BetAccessories.SlipCreateServer.Method;

/** CLI client: parses arguments and submits one creation request to SlipCreateServer. */
public final class SlipCreate {
    private static final String DEFAULT_SERVER_URL = "http://127.0.0.1:8765/create";

    private SlipCreate() {}

    public static void main(String[] args) {
        try {
            CreationPackage requestData = parseArguments(args);
            String serverUrl = System.getenv().getOrDefault("SLIP_CREATE_SERVER_URL", DEFAULT_SERVER_URL);
            String response = sendToServer(requestData, URI.create(serverUrl));
            System.out.println(response);
        } catch (HelpRequestedException e) {
            System.out.println(usage());
        } catch (IllegalArgumentException e) {
            System.err.println("Error: " + e.getMessage());
            System.err.println(usage());
            System.exit(2);
        } catch (IOException e) {
            System.err.println("Could not contact the slip creation server: " + e.getMessage());
            System.err.println("Start SlipCreateServer first. Default endpoint: " + DEFAULT_SERVER_URL);
            System.exit(1);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            System.err.println("Request interrupted.");
            System.exit(1);
        }
    }

    static CreationPackage parseArguments(String[] args) {
        if (args.length == 0) {
            throw new IllegalArgumentException("No arguments supplied.");
        }

        boolean summarize = true;
        Method method = null;
        Double amount = null;
        float minimumMultiplier = 1.0f;
        int eventsPerSlip = 1;
        String inputPath = null;

        for (int i = 0; i < args.length; i++) {
            String token = args[i];
            switch (token) {
                case "--help", "-h" -> throw new HelpRequestedException();
                case "--summarise" -> summarize = true;
                case "--no-summarise" -> summarize = false;
                case "--expected-payout", "--total-amount", "--bonus" -> {
                    if (amount != null) {
                        throw new IllegalArgumentException("Choose exactly one amount option.");
                    }
                    if (++i >= args.length) {
                        throw new IllegalArgumentException(token + " requires an amount.");
                    }
                    amount = parseFiniteDouble(args[i], token);
                    method = switch (token) {
                        case "--expected-payout" -> Method.payout;
                        case "--total-amount" -> Method.Total;
                        default -> Method.Bonus;
                    };
                }
                case "--events-per-slip" -> {
                    if (++i >= args.length) {
                        throw new IllegalArgumentException("--events-per-slip requires a value from 0 to 255.");
                    }
                    try {
                        eventsPerSlip = Integer.parseInt(args[i]);
                    } catch (NumberFormatException e) {
                        throw new IllegalArgumentException("Event count must be an integer from 0 to 255.");
                    }
                    if (eventsPerSlip < 0 || eventsPerSlip > 255) {
                        throw new IllegalArgumentException("Event count must be from 0 to 255.");
                    }
                }
                case "--minimum-multiplier" -> {
                    if (++i >= args.length) {
                        throw new IllegalArgumentException("--minimum-multiplier requires a number.");
                    }
                    try {
                        minimumMultiplier = Float.parseFloat(args[i]);
                    } catch (NumberFormatException e) {
                        throw new IllegalArgumentException("Minimum multiplier must be a number.");
                    }
                    if (!Float.isFinite(minimumMultiplier)) {
                        throw new IllegalArgumentException("Minimum multiplier must be finite.");
                    }
                }
                default -> {
                    if (token.startsWith("--")) {
                        throw new IllegalArgumentException("Unknown option: " + token);
                    }
                    if (inputPath != null) {
                        throw new IllegalArgumentException("Supply exactly one input file path.");
                    }
                    inputPath = token;
                }
            }
        }

        if (method == null || amount == null) {
            throw new IllegalArgumentException(
                    "Supply one of --expected-payout, --total-amount, or --bonus with an amount.");
        }
        if (inputPath == null || inputPath.isBlank()) {
            throw new IllegalArgumentException("Supply one input file path as a positional argument.");
        }

        String resolvedPath = Path.of(inputPath).toAbsolutePath().normalize().toString();
        return new CreationPackage(
                summarize,
                method,
                amount,
                minimumMultiplier,
                resolvedPath,
                (byte) eventsPerSlip
        );
    }
    private static String usage() {
        return """
            Slip creation client

            Usage:
              create-slips.sh [OPTIONS] INPUT_FILE
              create-slips.sh INPUT_FILE [OPTIONS]

            The input path may appear anywhere among the options. Relative paths
            are resolved from the directory where you run the command. Quote paths
            that contain spaces.

            Required: choose exactly one amount option:
              --expected-payout AMOUNT   Set a target payout.
              --total-amount AMOUNT      Set the total stake.
              --bonus AMOUNT             Set the bonus amount.

            Optional:
              --summarise                Enable summary processing (default).
              --no-summarise             Disable summary processing.
              --events-per-slip N        Events per slip, from 0 to 255 (default: 1).
              --minimum-multiplier N     Minimum multiplier (default: 1.0).
              -h, --help                 Show this help.

            AMOUNT accepts an integer or a decimal using a period, for example 4567.8.

            The SlipCreateServer must be running on this computer before you submit
            a request. By default, the client contacts:
              http://127.0.0.1:8765/create

            The result is saved in a separate report file beside INPUT_FILE.

            Examples:
              create-slips.sh --bonus 10000 --events-per-slip 2 ./bets.txt
              create-slips.sh ./data/bets.txt --total-amount 50000 --events-per-slip 3
              create-slips.sh --expected-payout 75000 --minimum-multiplier 1.8 \\"/home/hans/December bets.txt\\"
            """;
    }

    private static double parseFiniteDouble(String value, String option) {
        try {
            double parsed = Double.parseDouble(value);
            if (!Double.isFinite(parsed)) {
                throw new IllegalArgumentException(option + " amount must be finite.");
            }
            return parsed;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(option + " requires a numeric amount.");
        }
    }

    private static String sendToServer(CreationPackage data, URI endpoint)
            throws IOException, InterruptedException {
        List<String> fields = new ArrayList<>();
        add(fields, "summarize", Boolean.toString(data.summarize()));
        add(fields, "method", data.method().name());
        add(fields, "amount", Double.toString(data.amount()));
        add(fields, "minimumMultiplier", Float.toString(data.minimumMultiplier()));
        add(fields, "filePath", data.filePath());
        add(fields, "numberOfEventPerSlip", Integer.toString(Byte.toUnsignedInt(data.numberOfEventPerSlip())));

        HttpRequest request = HttpRequest.newBuilder(endpoint)
                .timeout(Duration.ofMinutes(10))
                .header("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
                .POST(HttpRequest.BodyPublishers.ofString(String.join("&", fields)))
                .build();
        HttpResponse<String> response = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build()
                .send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));

        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new IOException("Server returned HTTP " + response.statusCode() + ": " + response.body());
        }
        return response.body();
    }

    private static void add(List<String> fields, String key, String value) {
        fields.add(encode(key) + "=" + encode(value));
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }


    private static final class HelpRequestedException extends IllegalArgumentException {
        private HelpRequestedException() {
            super(usage());
        }
    }
}
