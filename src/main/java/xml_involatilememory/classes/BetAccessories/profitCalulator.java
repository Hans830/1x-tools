package xml_involatilememory.classes.BetAccessories;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static xml_involatilememory.classes.ArbitrageMixer.calculateGain;

public class profitCalulator {

    public static void main(String[] args) {
        try (BufferedReader reader =
                     new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {

            System.out.println("Enter odds line by line. Type 'exit' to quit.");

            List<Double> multipliers;

            String line;
            int matchIndex = 0;
            while (true) {

                multipliers = new ArrayList<>();

                System.out.print("> ");
                line = reader.readLine();

                if (line == null || line.replaceAll("\\s+", "").equalsIgnoreCase("done!")) {
                    break;
                }

                try {
                    multipliers = parseOddsLine(line);
                } catch (IllegalArgumentException e) {
                    System.out.println(e.getMessage());
                    continue;
                }
                if (!multipliers.isEmpty()) {
                    System.out.println("Gain: " + calculateGain(multipliers));
                } else {
                    System.out.println("No multipliers given");
                }
            }


        } catch (IOException e) {
            throw new RuntimeException("Error reading from console", e);
        }
    }

    public static List<Double> parseOddsLine(String line) {
        if (line == null) {
            throw new NullPointerException("line must not be null");
        }

        int commentIndex = line.indexOf("#");
        if (commentIndex != -1) {
            line = line.substring(0, commentIndex);
        }

        line = line.trim();
        if (line.isEmpty()) {
            return List.of();
        }

        String[] rawParts = line.split("[^0-9,.]+");
        List<Double> odds = new ArrayList<>();

        for (String part : rawParts) {
            if (part.isEmpty()) {
                continue;
            }

            String normalized = part.replace(',', '.');

            try {
                odds.add(Double.parseDouble(normalized));
            } catch (NumberFormatException e) {
                throw new IllegalArgumentException("Invalid number: " + part, e);
            }
        }

        return odds;
    }
}