package xml_involatilememory;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

public class execute {

    private static final String BASE_URL =
            "http://localhost:8090/api/commute";

    private static final String GET = "GET";
    private static final String POST = "POST";

    private static final String url=
            "http://localhost:8083/api/auth/login";

    /*
     * Change this number to select the request you want to execute.
     */
    private static final int urlKey = 7;

    public static void main(String[] args) {
        CustomUrl selectedUrl = getUrls().get(urlKey);

        FormattedHttpClient.login(url,"Hans","1234");


        if (selectedUrl == null) {
            throw new IllegalArgumentException(
                    "No URL configured for key: " + urlKey
            );
        }

        execute(selectedUrl);
    }

    public static void execute(CustomUrl customUrl) {
        FormattedHttpClient.execute(
                customUrl.method(),
                customUrl.url(),
                customUrl.body()
        );
    }


    private static Map<Integer, CustomUrl> getUrls() {
        Map<Integer, CustomUrl> urlMap = new LinkedHashMap<>();

        String query = URLEncoder.encode(
                "wittelsbach",
                StandardCharsets.UTF_8
        );
        // Search stops
        urlMap.put(
                1,
                new CustomUrl(
                        GET,
                        BASE_URL + "/stops/options?query="+query,
                        null
                )
        );

        // Search routes
        urlMap.put(
                2,
                new CustomUrl(
                        GET,
                        BASE_URL + "/routes/options?query=16",
                        null
                )
        );


        urlMap.put(
                3,
                new CustomUrl(
                        GET,
                        BASE_URL + "/stops/search/271987",
                        null
                )
        );
        // Get trips/routes connected to a stop
        urlMap.put(
                4,
                new CustomUrl(
                        GET,
                        BASE_URL + "/itenaries/12723",
                        null
                )
        );

        // Get the timetable from one stop to an end stop
        urlMap.put(
                5,
                new CustomUrl(
                        POST,
                        BASE_URL
                                + "/routes/12723/timetable"
                                + "?tripEndStopId=271987",
                        """
                        {
                          "stopId": "271987",
                          "stopName": "Würzburg Schellingstraße",
                          "sequence": 19
                        }
                        """
                )
        );

        // Get all details for one trip
        urlMap.put(
                6,
                new CustomUrl(
                        GET,
                        BASE_URL
                                + "/trips/details"
                                + "?tripId=753740"
                                + "&serviceDate=2026-08-04",
                        null
                )
        );

        // Start a new GTFS database import
        urlMap.put(
                7,
                new CustomUrl(
                        POST,
                        BASE_URL + "/database/refresh",
                        null
                )
        );

        return urlMap;
    }



    public record CustomUrl(
            String method,
            String url,
            String body
    ) {
    }
}