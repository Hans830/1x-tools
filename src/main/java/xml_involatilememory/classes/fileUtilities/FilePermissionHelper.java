package xml_involatilememory.classes.fileUtilities;

import java.io.File;

public class FilePermissionHelper {

    public static void makeReadOnly(String path) {
        File file = new File(path);

        if (!file.exists()) {
            System.out.println("File not found: " + path);
            return;
        }

        if (!file.isFile()) {
            System.out.println("Not a file: " + path);
            return;
        }

        if (!file.canWrite()) {
            System.out.println("File is already read-only: " + path);
            return;
        }

        boolean success = file.setReadOnly();

        if (success) {
            System.out.println("File set to read-only: " + path);
        } else {
            System.out.println("Failed to set file to read-only: " + path);
        }
    }

    public static void makeWritable(String path) {
        File file = new File(path);

        if (!file.exists()) {
            System.out.println("File not found: " + path);
            return;
        }

        if (!file.isFile()) {
            System.out.println("Not a file: " + path);
            return;
        }

        if (file.canWrite()) {
            System.out.println("File is already writable: " + path);
            return;
        }

        boolean success = file.setWritable(true);

        if (success && file.canWrite()) {
            System.out.println("File set to writable: " + path);
        } else {
            System.out.println("Failed to set file to writable: " + path);
        }
    }
}