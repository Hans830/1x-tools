package xml_involatilememory.classes.fileUtilities;

import java.util.Scanner;

public class MakeFilesReadOnly {

    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);

        System.out.println("Enter file paths to make read-only.");
        System.out.println("Type 'exit' to quit.");

        while (true) {
            System.out.print("> ");
            String input = scanner.nextLine().trim();

            if (input.equalsIgnoreCase("exit")) {
                System.out.println("Exiting...");
                break;
            }

            FilePermissionHelper.makeReadOnly(input);
        }

        scanner.close();
    }
}