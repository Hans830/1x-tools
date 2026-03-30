package xml_involatilememory.classes.BetAccessories;

import xml_involatilememory.classes.MultiplierStakeHandler;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;


public class StakeCalculator {
    public static void main(String[] args) {
        try (BufferedReader reader =
                     new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {

            System.out.println("""
                                Firstly set the payout you want, then type in the multipliers 1 at a time.
                                For each multiplier you type in you will get the stake you should place for that multiplier.
                                Type done! when you want to reset the payout, and exit if you want to stop the program.
                                """);

            String line;
            while (true) {
                double payout;
                System.out.print("Set the value of your desired payout.\nPayout :");
                line = reader.readLine();


                if (line == null || line.replaceAll("\\s+", "").equalsIgnoreCase("exit!")) {
                    break;
                }

                line = line.chars()
                        .filter(Character::isDigit)
                        .toString();

                try {
                    payout = Integer.parseInt(line);
                    if(payout<=0){
                        System.out.println("The payout must be a positive value");
                        continue;
                    }
                } catch (IllegalArgumentException e) {
                    System.out.println(e.getMessage());
                    continue;
                }
                while(true) {
                    double multiplier;
                    System.out.print("Multiplier: ");
                    line = reader.readLine();

                    if (line == null
                            || line.replaceAll("\\s+", "").equalsIgnoreCase("done!")
                            || line.replaceAll("\\s+", "").equalsIgnoreCase("exit!")) {
                        break;
                    }

                    line = line.chars()
                            .filter(Character::isDigit)
                            .toString();

                    try {
                        multiplier = Integer.parseInt(line);
                        if(multiplier<0){
                            System.out.println("Negative values are not allowed for the multiplier");
                        }
                    } catch (IllegalArgumentException e) {
                        System.out.println(e.getMessage());
                        continue;
                    }
                    System.out.println("Stake: "+ MultiplierStakeHandler.round(payout/multiplier,2));
                }
            }


        } catch (IOException e) {
            throw new RuntimeException("Error reading from console", e);
        }
    }
}
