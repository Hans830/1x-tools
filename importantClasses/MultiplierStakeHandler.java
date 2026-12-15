package xml_involatilememory.classes.importantClasses;

import java.util.ArrayList;
import java.util.List;

public class MultiplierStakeHandler
{
    /**
     * This method generates random multiplier such that, if any stake is divided amongst those odds, such that no matter
     * which multiplier is chosen multiplier * dividend will give an amount + a gain (or loss if gain is negative)
     * @param number number of multipliers to be generated
     * @param gain the percentage increase or drop of the initial sum of money (not dividend)
     * @param max the max value of a multiplier. Doesn't apply for the last multiplier
     * @return a list of the randomly made multipliers
     */
    public static List<Double> generateMultiplier(int number, double gain,double mini, double max){

        final int DECIMAL_PLACES=3;
        double inverseSum=1/(1+gain);
        double min = 1/inverseSum;
        double randomMultiplier;
        List<Double> multipliers=new ArrayList<>();
        for(;number>1;number--) {
            do {
                if(min>max){
                    randomMultiplier=round(min+Math.random(),DECIMAL_PLACES);
                }else {
                    randomMultiplier = round(((Math.random() * (max - min)) + min),DECIMAL_PLACES);
                }
            }while (randomMultiplier<=min);
            multipliers.add(randomMultiplier);
            inverseSum-=(1/randomMultiplier);
            min = 1/inverseSum;
        }
        if(number==1){
            multipliers.add(round( 1/inverseSum,DECIMAL_PLACES));
        }
        return multipliers;


    }

    public static double round(double value, int decimalPlaces){
        final double SHIFT= Math.pow(10,decimalPlaces);
        return Math.round(value*SHIFT)/SHIFT;
    }
}
