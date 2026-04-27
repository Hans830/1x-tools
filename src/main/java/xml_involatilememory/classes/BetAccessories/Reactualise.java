package xml_involatilememory.classes.BetAccessories;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

public class Reactualise {
    private static Double payout;
    private static Double payoutTemp;
    private static Path filePath;

    public static void main(String[] args) throws IOException {
        if (payout != null) {
            copyFile(filePath, filePath.resolve("_block"));
            payout = payoutTemp;
        }
        SlipCreate.main(new String[]{String.valueOf(payout)});
    }
    /**
     * Copies a file from source to target.
     * If the target exists, it will be replaced.
     */
    public static void copyFile(Path source, Path target) throws IOException {
        Files.copy(source, target, StandardCopyOption.REPLACE_EXISTING);
    }

    public static void setFilePath(Path filePath) {
        Reactualise.filePath = filePath;
    }

    public static void setPayoutTemp(Double payoutTemp) {
        Reactualise.payoutTemp = payoutTemp;
    }
}
