package xml_involatilememory.classes.BetAccessories;

import xml_involatilememory.classes.MultiplierStakeHandler;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.AbstractMap;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static xml_involatilememory.classes.BetAccessories.SlipCreate.NUMBER_OF_ACCOUNTS;
import static xml_involatilememory.classes.BetAccessories.SlipCreate.summarizeSlips;


public class StakeCalculator {
   // private static final int NUMBER_OF_ACCOUNTS = 6;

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

                line = line.replaceAll("[^0-9.]","");

                try {
                    payout = Double.parseDouble(line);
                    if(payout<=0){
                        System.out.println("The payout must be a positive value");
                        continue;
                    }
                } catch (IllegalArgumentException e) {
                    System.out.println(e.getMessage());
                    continue;
                }

                List<Double> multiplesOfPayout= Stream.iterate(payout, (a)-> a+payout)
                        .limit(SlipCreate.NUMBER_OF_ACCOUNTS)
                        .toList();
                System.out.println("Multiples of Payout: "+multiplesOfPayout.stream().map(a ->
                                new AbstractMap.SimpleEntry<String,String>(" "+(int)Math.ceil(a.intValue()/payout)+" ",
                                        " "+a+" "))
                        .toList());

                while(true) {
                    double multiplier;
                    System.out.print("Multiplier: ");
                    line = reader.readLine();

                    if (line == null
                            || line.replaceAll("\\s+", "").equalsIgnoreCase("done!")
                            || line.replaceAll("\\s+", "").equalsIgnoreCase("exit!")) {
                        break;
                    }

                    line = line.replaceAll("[^0-9.]","");

                    try {
                        multiplier = Double.parseDouble(line);
                        if(multiplier<0){
                            System.out.println("Negative values are not allowed for the multiplier");
                        }
                    } catch (IllegalArgumentException e) {
                        System.out.println(e.getMessage());
                        continue;
                    }
                    System.out.println("Stake: "+ multiplesOfPayout.stream()
                            .map(mOP->
                                    new AbstractMap.SimpleEntry<String,String>(" "+(int)Math.ceil(mOP.intValue()/payout)+" ",
                                            " "+Math.ceil((mOP*100.0)/multiplier)/100.0+" "))
                            .toList());
                }
            }


        } catch (IOException e) {
            throw new RuntimeException("Error reading from console", e);
        }
    }
}
