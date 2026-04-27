package xml_involatilememory.classes.BetAccessories;


import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.AbstractMap;
import java.util.List;
import java.util.stream.Stream;



public class StakeCalculator {
    // private static final int NUMBER_OF_ACCOUNTS = 6;
    private static final BufferedReader reader =
            new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));

    public static void main(String[] args) {


        System.out.println("""
                Firstly set the payout you want, then type in the multipliers 1 at a time.
                For each multiplier you type in you will get the stake you should place for that multiplier.
                Type done! when you want to reset the payout, and exit if you want to stop the program.
                """);

        double multiplier;
        double stake;
        double totalStake;
        Outer_Loop:
        while (true) {
            double payout;
            System.out.print("Set the value of your desired payout.\nPayout :");


            payout = readDouble();
            if (payout <= 0) {
                System.out.println("The payout must be a positive value");
                continue;
            }

            List<Double> multiplesOfPayout = Stream.iterate(payout, (a) -> a + payout)
                    .limit(SlipCreate.NUMBER_OF_ACCOUNTS)
                    .toList();
            System.out.println("Multiples of Payout: " + multiplesOfPayout.stream().map(a ->
                            new AbstractMap.SimpleEntry<>(" " + (int) Math.ceil(a.intValue() / payout) + " ",
                                    " " + a + " "))
                    .toList());

            while (true) {
                System.out.print("Multiplier: ");
                try {
                    multiplier = readDouble();
                } catch (RuntimeException e) {
                    continue;
                }
                if (multiplier < 0) {
                    System.out.println("Negative values are not allowed for the multiplier");
                }
                totalStake=(int) Math.ceil(payout / multiplier);
                double finalMultiplier = multiplier;
                System.out.println("Final total Stake: " + multiplesOfPayout.stream()
                        .map(mOP ->
                                new AbstractMap.SimpleEntry<>(" " + (int) Math.ceil(mOP.intValue() / payout) + " ",
                                        " " + Math.ceil((mOP * 100.0) / finalMultiplier) / 100.0 + " "))
                        .toList());
                System.out.println("Type in the Stakes you have placed in so far for this multiplier, one at a time");
                int i = 0;

                while(totalStake>0) {
                    i++;
                    System.out.print("Stake" + i + ": ");
                    try {
                        stake = readDouble();
                    }catch (RuntimeException e){
                        break Outer_Loop;
                    }

                    System.out.println(totalStake+" - "+stake+ " = " + (totalStake-=stake));
                }
            }
        }
        try(reader){
            System.out.println("closing buffered reader");
        } catch (IOException e) {
            throw new RuntimeException(e);
        }

    }

    public static Double readDouble() {
        String line;
        double output;
        try {
            line = reader.readLine();
            line = line.replaceAll("[^0-9.]", "");
            output = Double.parseDouble(line);
            output = (double)(int)(output*100.0) /100.0;
        } catch (IOException e) {
            throw new RuntimeException("Error reading from console", e);

        } catch (NumberFormatException e) {
            throw new RuntimeException("line");
        }
        return output;
    }
}
