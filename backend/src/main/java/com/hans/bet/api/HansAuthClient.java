package com.hans.bet.api;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Server-to-server client for the shared Hans Auth container. */
@Component
public class HansAuthClient {
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
    private final URI baseUri;
    private final String appId;

    public HansAuthClient(@Value("${app.hans-auth-base-url:http://hans-auth:8090}") String baseUrl,
                         @Value("${app.hans-auth-app-id:1x-tools}") String appId) {
        String normalized = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
        this.baseUri = URI.create(normalized);
        this.appId = appId;
    }

    public Reply post(String path, String json, String cookies) {
        HttpRequest.Builder request = HttpRequest.newBuilder(resolve(path))
                .timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json")
                .header("Content-Type", "application/json")
                // The app backend validates the browser Origin before forwarding writes.
                .header("X-Hans-CSRF", "1")
                .header("X-Auth-App", appId)
                .POST(HttpRequest.BodyPublishers.ofString(json));
        if (cookies != null && !cookies.isBlank()) request.header("Cookie", cookies);
        return send(request.build());
    }

    public Reply get(String path, String accessToken) {
        HttpRequest request = HttpRequest.newBuilder(resolve(path))
                .timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json")
                .header("Authorization", "Bearer " + accessToken)
                .header("X-Auth-App", appId)
                .GET().build();
        return send(request);
    }

    public Reply putAuthorized(String path, String json, String accessToken) {
        HttpRequest request = HttpRequest.newBuilder(resolve(path)).timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json").header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + accessToken).header("X-Auth-App", appId)
                .header("X-Hans-CSRF", "1").PUT(HttpRequest.BodyPublishers.ofString(json)).build();
        return send(request);
    }

    public Reply postAuthorized(String path, String json, String accessToken) {
        HttpRequest request = HttpRequest.newBuilder(resolve(path)).timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json").header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + accessToken).header("X-Auth-App", appId)
                .header("X-Hans-CSRF", "1").POST(HttpRequest.BodyPublishers.ofString(json)).build();
        return send(request);
    }

    public Reply delete(String path, String accessToken) {
        HttpRequest request = HttpRequest.newBuilder(resolve(path))
                .timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json")
                .header("Authorization", "Bearer " + accessToken)
                .header("X-Auth-App", appId)
                .header("X-Hans-CSRF", "1")
                .DELETE().build();
        return send(request);
    }

    private URI resolve(String path) {
        return baseUri.resolve(path.startsWith("/") ? path.substring(1) : path);
    }

    private Reply send(HttpRequest request) {
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            return new Reply(response.statusCode(), response.body(),
                    response.headers().allValues("Set-Cookie"),
                    response.headers().firstValue("X-Auth-User-Id").orElse(""),
                    response.headers().firstValue("X-Auth-Role").orElse(""),
                    response.headers().firstValue("X-Auth-Username").orElse(""),
                    response.headers().firstValue("X-Auth-Must-Change-Password").map(Boolean::parseBoolean).orElse(false));
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Hans Auth at " + baseUri + " did not respond before the request was interrupted.", exception);
        } catch (IOException | IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Cannot reach Hans Auth at " + baseUri + ": " + exception.getMessage()
                            + ". Check that both containers are attached to hans-auth-internal and that Hans Auth is listening on port 8090.", exception);
        }
    }

    public record Reply(int status, String body, List<String> setCookies, String userId, String role, String username, boolean mustChangePassword) {}
}
