package xml_involatilememory;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.List;

public final class FormattedHttpClient {

    private static final HttpClient HTTP_CLIENT =
            HttpClient.newBuilder()
                    .followRedirects(HttpClient.Redirect.NORMAL)
                    .build();

    private static final ObjectMapper OBJECT_MAPPER =
            new ObjectMapper();

    private static final Path COOKIE_FILE =
            Path.of("cookies.txt");

    private FormattedHttpClient() {
    }

    public static void login(
            String loginUrl,
            String username,
            String password
    ) {
        try {
            String requestBody = OBJECT_MAPPER
                    .createObjectNode()
                    .put("username", username)
                    .put("password", password)
                    .toString();

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(loginUrl))
                    .header(
                            "Content-Type",
                            "application/json; charset=UTF-8"
                    )
                    .header("Accept", "application/json")
                    .POST(
                            HttpRequest.BodyPublishers.ofString(
                                    requestBody,
                                    StandardCharsets.UTF_8
                            )
                    )
                    .build();

            HttpResponse<String> response = HTTP_CLIENT.send(
                    request,
                    HttpResponse.BodyHandlers.ofString(
                            StandardCharsets.UTF_8
                    )
            );

            System.out.println(
                    "Login HTTP status: " + response.statusCode()
            );

            if (response.statusCode() < 200 ||
                response.statusCode() >= 300) {

                System.err.println("Login failed.");
                printFormattedJson(response.body());
                return;
            }

            saveCookies(response);

            System.out.println(
                    "Login successful. Cookies saved to "
                    + COOKIE_FILE.toAbsolutePath()
            );

            printFormattedJson(response.body());
        } catch (Exception exception) {
            System.err.println(
                    "Login request failed: " + exception.getMessage()
            );

            exception.printStackTrace();
        }
    }

    public static void get(String url) {
        execute("GET", url, null);
    }

    public static void post(
            String url,
            String jsonBody
    ) {
        execute("POST", url, jsonBody);
    }

    public static void put(
            String url,
            String jsonBody
    ) {
        execute("PUT", url, jsonBody);
    }

    public static void delete(String url) {
        execute("DELETE", url, null);
    }

    public static void execute(
            String method,
            String url,
            String jsonBody
    ) {
        try {
            String cookies = loadCookies();

            HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("Accept", "application/json");

            if (!cookies.isBlank()) {
                requestBuilder.header("Cookie", cookies);
            }

            HttpRequest.BodyPublisher bodyPublisher;

            if (jsonBody == null) {
                bodyPublisher = HttpRequest.BodyPublishers.noBody();
            } else {
                requestBuilder.header(
                        "Content-Type",
                        "application/json; charset=UTF-8"
                );

                bodyPublisher = HttpRequest.BodyPublishers.ofString(
                        jsonBody,
                        StandardCharsets.UTF_8
                );
            }

            requestBuilder.method(method, bodyPublisher);

            HttpResponse<String> response = HTTP_CLIENT.send(
                    requestBuilder.build(),
                    HttpResponse.BodyHandlers.ofString(
                            StandardCharsets.UTF_8
                    )
            );

            System.out.println(
                    method + " " + url
            );

            System.out.println(
                    "HTTP status: " + response.statusCode()
            );

            printFormattedJson(response.body());
        } catch (Exception exception) {
            System.err.println(
                    "HTTP request failed: " + exception.getMessage()
            );

            exception.printStackTrace();
        }
    }

    private static void saveCookies(
            HttpResponse<?> response
    ) throws Exception {
        List<String> setCookieHeaders =
                response.headers().allValues("Set-Cookie");

        if (setCookieHeaders.isEmpty()) {
            System.out.println(
                    "The login response did not contain cookies."
            );

            return;
        }

        String cookieHeader = setCookieHeaders.stream()
                .map(FormattedHttpClient::extractCookie)
                .filter(cookie -> !cookie.isBlank())
                .reduce(
                        (first, second) -> first + "; " + second
                )
                .orElse("");

        Files.writeString(
                COOKIE_FILE,
                cookieHeader,
                StandardCharsets.UTF_8,
                StandardOpenOption.CREATE,
                StandardOpenOption.TRUNCATE_EXISTING
        );
    }

    private static String extractCookie(
            String setCookieHeader
    ) {
        int semicolonIndex = setCookieHeader.indexOf(';');

        if (semicolonIndex < 0) {
            return setCookieHeader.trim();
        }

        return setCookieHeader
                .substring(0, semicolonIndex)
                .trim();
    }

    private static String loadCookies() throws Exception {
        if (!Files.exists(COOKIE_FILE)) {
            throw new IllegalStateException(
                    "Cookie file does not exist. Log in first: "
                    + COOKIE_FILE.toAbsolutePath()
            );
        }

        return Files.readString(
                COOKIE_FILE,
                StandardCharsets.UTF_8
        ).trim();
    }

    private static void printFormattedJson(String responseBody) {
        if (responseBody == null || responseBody.isBlank()) {
            System.out.println("No response body.");
            return;
        }

        try {
            JsonNode json = OBJECT_MAPPER.readTree(responseBody);

            /*
             * Handles a response that was accidentally serialized twice,
             * for example:
             * "{\"tripId\":\"123\",\"routeName\":\"16\"}"
             */
            if (json.isTextual()) {
                String nestedJson = json.textValue().trim();

                if (nestedJson.startsWith("{") ||
                        nestedJson.startsWith("[")) {

                    json = OBJECT_MAPPER.readTree(nestedJson);
                }
            }

            String formattedJson = OBJECT_MAPPER
                    .writerWithDefaultPrettyPrinter()
                    .writeValueAsString(json);

            System.out.println(formattedJson);
        } catch (Exception exception) {
            System.out.println(
                    "The response is not valid JSON:"
            );

            System.out.println(responseBody);
        }
    }


}