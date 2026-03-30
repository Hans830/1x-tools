package xml_involatilememory.parser;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

public class Main {
    public static void main(String[] args) throws IOException {

        try (InputStream is = Files.newInputStream(Path.of("C:\\Users\\lando\\IdeaProjects\\Betting\\src\\main\\resources\\xml_involatilememory\\betting\\BetInput"))) {
            BetInputParser parser = new BetInputParser();
            ParseResult result = parser.parse(is);

            System.out.println(result.getEvents());
            System.out.println(result.getMatches());
        }
    }
}
