package xml_involatilememory.classes.BetAccessories;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;

public class FilePermissionUtil {

    /**
     * Makes the file at the given path read-only.
     *
     * @param pathString path to the file
     */
    public static void makeReadOnly(String pathString) {
        try {
            Path path = Path.of(pathString);

            // Check if file exists
            if (!Files.exists(path)) {
                System.out.println("File does not exist: " + pathString);
                return;
            }

            File file = path.toFile();

            // Check if already read-only
            if (!file.canWrite()) {
                System.out.println("File is already read-only: " + pathString);
                return;
            }

            // Set read-only
            boolean success = file.setWritable(false);

            if (success) {
                System.out.println("File is now read-only: " + pathString);
            } else {
                System.out.println("Failed to make file read-only: " + pathString);
            }

        } catch (Exception e) {
            System.out.println("Error setting file to read-only: " + e.getMessage());
        }
    }

    /**
     * Makes the file at the given path writable again.
     *
     * @param pathString path to the file
     */
    public static void makeWritable(String pathString) {
        try {
            Path path = Path.of(pathString);

            // Check if file exists
            if (!Files.exists(path)) {
                System.out.println("File does not exist: " + pathString);
                return;
            }

            File file = path.toFile();

            // Check if already writable
            if (file.canWrite()) {
                System.out.println("File is already writable: " + pathString);
                return;
            }

            // Set writable
            boolean success = file.setWritable(true);

            if (success) {
                System.out.println("File is now writable: " + pathString);
            } else {
                System.out.println("Failed to make file writable: " + pathString);
            }

        } catch (Exception e) {
            System.out.println("Error setting file to writable: " + e.getMessage());
        }
    }

    // Optional: simple test
    public static void main(String[] args) {
        String filePath = "C:\\test\\example.txt";

        makeReadOnly(filePath);
        makeWritable(filePath);
    }
}