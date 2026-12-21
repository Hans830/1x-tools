package com.hans.bet.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hans.bet.api.HansAuthClient.Reply;
import com.hans.bet.storage.UserAccountEntity;
import com.hans.bet.storage.UserAccountRepository;
import com.hans.bet.storage.UserSessionRepository;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Bet Tools account mapping backed by the shared Hans Auth authority. */
@Service
public class AuthService {
    public static final String ACCOUNT_ATTRIBUTE = "bet.account";
    public static final String ERROR_HEADER = "X-Bet-Error";
    public static final String EXPECTED_ACCOUNT_HEADER = "X-Bet-Account";
    private static final String LEGACY_PASSWORD_SENTINEL = "!hans-auth-managed!";

    private final UserAccountRepository users;
    private final UserSessionRepository legacySessions;
    private final HansAuthClient hansAuth;
    private final ObjectMapper mapper;

    public AuthService(UserAccountRepository users, UserSessionRepository legacySessions,
                       HansAuthClient hansAuth, ObjectMapper mapper) {
        this.users = users;
        this.legacySessions = legacySessions;
        this.hansAuth = hansAuth;
        this.mapper = mapper;
    }

    public UserAccountEntity register(String username, String password, String bootstrapKey, HttpServletRequest request, HttpServletResponse response) {
        String normalized = normalizeUsername(username);
        validatePassword(password);
        Map<String, String> registrationData = new java.util.HashMap<>();
        registrationData.put("username", normalized); registrationData.put("password", password);
        if (bootstrapKey != null && !bootstrapKey.isBlank()) registrationData.put("bootstrap_key", bootstrapKey);
        Reply registration = hansAuth.post("/auth/register", json(registrationData), null);
        if (registration.status() != 201) throw upstreamError(registration);
        // Hans Auth deliberately separates account creation from sign-in.
        return authenticate(normalized, password, request, response);
    }

    public UserAccountEntity bootstrap(HttpServletRequest request, HttpServletResponse response) {
        Reply created = hansAuth.post("/auth/bootstrap", "{}", null);
        if (created.status() != 201) throw upstreamError(created);
        return authenticate("admin", "admin", request, response);
    }

    public void createUser(String username, String password, String role, HttpServletRequest request, HttpServletResponse response) {
        String normalized = normalizeUsername(username); validatePassword(password);
        if (!"admin".equals(role) && !"viewer".equals(role) && !"editor".equals(role)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid account role.");
        String payload = json(Map.of("username", normalized, "password", password, "role", role));
        Reply created = hansAuth.postAuthorized("/auth/users", payload, bearer(request));
        if (created.status() != 204) throw upstreamError(created);
    }

    public void changePassword(String currentPassword, String newPassword, HttpServletRequest request, HttpServletResponse response) {
        if (currentPassword == null || currentPassword.isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter your current password.");
        validatePassword(newPassword);
        String payload = json(Map.of("current_password", currentPassword, "new_password", newPassword));
        Reply changed = hansAuth.putAuthorized("/auth/password", payload, bearer(request));
        if (changed.status() != 204) throw upstreamError(changed);
    }

    public UserAccountEntity authenticate(String username, String password, HttpServletRequest request, HttpServletResponse response) {
        String normalized = normalizeUsername(username);
        if (password == null || password.isBlank() || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Username or password is incorrect.");
        }
        String userAgent = request == null ? "" : request.getHeader("User-Agent");
        String forwardedFor = request == null ? "" : request.getHeader("X-Forwarded-For");
        String remoteAddress = request == null || request.getRemoteAddr() == null ? "" : request.getRemoteAddr();
        String clientIp = forwardedFor == null || forwardedFor.isBlank() ? remoteAddress : forwardedFor.split(",")[0].trim();
        String deviceName = userAgent == null || userAgent.isBlank() ? "Unknown device" : userAgent.substring(0, Math.min(120, userAgent.length()));
        Reply login = hansAuth.post("/auth/login", json(Map.of("username", normalized, "password", password, "device_name", deviceName, "user_agent", userAgent == null ? "" : userAgent, "ip_address", clientIp)), null);
        if (login.status() != 200) throw upstreamError(login);
        forwardCookies(login, response);
        JsonNode payload = body(login);
        String token = payload.path("access_token").asText("");
        if (token.isBlank()) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Hans Auth returned no access token.");
        Reply identity = hansAuth.get("/internal/verify", token);
        if (identity.status() != 204) throw upstreamError(identity);
        return localAccount(identity);
    }

    public UserAccountEntity refresh(HttpServletRequest request, HttpServletResponse response) {
        String refreshToken = cookie(request, "hans_auth_refresh");
        if (refreshToken.isBlank()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "No refresh session.");
        Reply refreshed = hansAuth.post("/auth/refresh", json(Map.of("refresh_token", refreshToken)), "hans_auth_refresh=" + refreshToken);
        if (refreshed.status() != 200) {
            // A stale concurrent response must not erase cookies from a successful refresh.
            throw upstreamError(refreshed);
        }
        // Preserve the newly rotated cookie even if the follow-up verification is temporarily unavailable.
        forwardCookies(refreshed, response);
        String accessToken = body(refreshed).path("access_token").asText("");
        if (accessToken.isBlank()) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Hans Auth returned no access token.");
        Reply identity = hansAuth.get("/internal/verify", accessToken);
        if (identity.status() != 204) throw upstreamError(identity);
        UserAccountEntity account = localAccount(identity);
        ensureExpectedAccount(request, response, account);
        return account;
    }

    /** The browser serializes calls to this route across requests and tabs.
     * Verify first: another request may already have renewed the cookie.
     */
    public UserAccountEntity currentAccount(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        UserAccountEntity account = accountFor(request, response);
        if (account == null) return refresh(request, response);
        ensureExpectedAccount(request, response, account);
        return account;
    }

    private static void ensureExpectedAccount(HttpServletRequest request, HttpServletResponse response, UserAccountEntity account) {
        String expected = request.getHeader(EXPECTED_ACCOUNT_HEADER);
        if (expected != null && !expected.isBlank() && !expected.equals(account.getId())) {
            if (response != null) response.setHeader(ERROR_HEADER, "SESSION_CHANGED");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account changed. Sign in again.");
        }
    }

    public JsonNode sessions(HttpServletRequest request, HttpServletResponse response) {
        String accessToken = bearer(request);
        Reply result = hansAuth.get("/auth/sessions", accessToken);
        if (result.status() != 200) throw upstreamError(result);
        return body(result);
    }

    public void revokeSession(String sessionId, HttpServletRequest request, HttpServletResponse response) {
        String accessToken = bearer(request);
        Reply result = hansAuth.delete("/auth/sessions/" + java.net.URLEncoder.encode(sessionId, java.nio.charset.StandardCharsets.UTF_8), accessToken);
        if (result.status() != 204) throw upstreamError(result);
    }

    public void logout(HttpServletRequest request, HttpServletResponse response) {
        Reply result = hansAuth.post("/auth/logout", "{}", authCookies(request));
        if (result.status() != 204) throw upstreamError(result);
        if (result.setCookies().isEmpty()) clearCookies(response);
        else forwardCookies(result, response);
    }

    public UserAccountEntity accountFor(HttpServletRequest request, HttpServletResponse response) {
        String accessToken = bearer(request);
        if (accessToken.isBlank()) return null;
        Reply identity = hansAuth.get("/internal/verify", accessToken);
        if (identity.status() == 204) return localAccount(identity);
        if (identity.status() == 401) return null;
        throw upstreamError(identity);
    }

    public UserAccountEntity requireAccount(HttpServletRequest request, HttpServletResponse response) {
        UserAccountEntity account = accountFor(request, response);
        if (account == null) {
            if (response != null) {
                // No controller action or mutation has run yet: safe for one retry.
                response.setHeader(ERROR_HEADER, "SESSION_RENEW_REQUIRED");
                response.setHeader("Cache-Control", "no-store");
            }
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Session verification required.");
        }
        ensureExpectedAccount(request, response, account);
        request.setAttribute(ACCOUNT_ATTRIBUTE, account);
        return account;
    }

    /** Reuses the account already verified by AuthConfiguration for this request. */
    public UserAccountEntity requireAccount(HttpServletRequest request) {
        Object existing = request.getAttribute(ACCOUNT_ATTRIBUTE);
        if (existing instanceof UserAccountEntity account) return account;
        return requireAccount(request, null);
    }

    private UserAccountEntity localAccount(Reply identity) {
        String subject = identity.userId();
        String username = normalizeUsername(identity.username());
        if (subject.isBlank() || identity.role().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Hans Auth returned incomplete identity data.");
        }
        UserAccountEntity account = users.findByAuthSubject(subject).orElseGet(() ->
                users.findByUsernameIgnoreCase(username).orElse(null));
        boolean changed = false;
        if (account == null) {
            account = new UserAccountEntity(UUID.randomUUID().toString(), username, LEGACY_PASSWORD_SENTINEL,
                    appRole(identity.role()), java.time.Instant.now());
            account.setAuthSubject(subject);
            changed = true;
        } else {
            if (account.getAuthSubject() != null && !account.getAuthSubject().equals(subject)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This Bet Tools account is linked to a different Hans Auth identity.");
            }
            if (!subject.equals(account.getAuthSubject())) { account.setAuthSubject(subject); changed = true; }
            if (!username.equals(account.getUsername())) { account.setUsername(username); changed = true; }
            if (!appRole(identity.role()).equals(account.getRole())) { account.setRole(appRole(identity.role())); changed = true; }
            if (!LEGACY_PASSWORD_SENTINEL.equals(account.getPasswordHash())) {
                account.replacePassword(LEGACY_PASSWORD_SENTINEL);
                changed = true;
            }
        }
        UserAccountEntity saved = changed ? users.save(account) : account;
        saved.setMustChangePassword(identity.mustChangePassword());
        if (changed) legacySessions.deleteAllByUserId(saved.getId());
        return saved;
    }

    private static String appRole(String centralRole) {
        return "admin".equalsIgnoreCase(centralRole) ? "ADMIN" : "USER";
    }

    private String json(Object value) {
        try { return mapper.writeValueAsString(value); }
        catch (IOException exception) { throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not prepare authentication request."); }
    }

    private JsonNode body(Reply reply) {
        try { return mapper.readTree(reply.body()); }
        catch (IOException | RuntimeException exception) { throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Hans Auth returned an invalid response."); }
    }

    private ResponseStatusException upstreamError(Reply reply) {
        HttpStatus status = switch (reply.status()) {
            case 400 -> HttpStatus.BAD_REQUEST;
            case 401 -> HttpStatus.UNAUTHORIZED;
            case 403 -> HttpStatus.FORBIDDEN;
            case 404 -> HttpStatus.NOT_FOUND;
            case 409 -> HttpStatus.CONFLICT;
            case 429 -> HttpStatus.TOO_MANY_REQUESTS;
            case 502, 503, 504 -> HttpStatus.SERVICE_UNAVAILABLE;
            default -> reply.status() >= 500 ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.BAD_GATEWAY;
        };
        String message = "Hans Auth request failed.";
        try {
            JsonNode parsed = mapper.readTree(reply.body());
            if (parsed.path("error").isTextual()) message = parsed.path("error").asText();
        } catch (IOException | RuntimeException ignored) { /* Keep the generic message for non-JSON responses. */ }
        return new ResponseStatusException(status, message);
    }

    private static void forwardCookies(Reply reply, HttpServletResponse response) {
        if (response == null) return;
        for (String cookie : reply.setCookies()) {
            // Both the verification and renewal routes need access to the refresh cookie.
            String rewritten = cookie.replaceAll("(?i)(;\\s*Path=)/auth(?=;|$)", "$1/");
            response.addHeader("Set-Cookie", rewritten);
        }
    }

    private static void clearCookies(HttpServletResponse response) {
        if (response == null) return;
        response.addHeader("Set-Cookie", "hans_auth_access=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure");
        response.addHeader("Set-Cookie", "hans_auth_refresh=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure");
    }

    private static String authCookies(HttpServletRequest request) {
        List<String> values = new ArrayList<>();
        Cookie[] cookies = request.getCookies();
        if (cookies != null) for (Cookie cookie : cookies) {
            if (cookie.getName().equals("hans_auth_access") || cookie.getName().equals("hans_auth_refresh")) {
                values.add(cookie.getName() + "=" + cookie.getValue());
            }
        }
        return String.join("; ", values);
    }

    private static String bearer(HttpServletRequest request) {
        String authorization = request.getHeader("Authorization");
        if (authorization != null && authorization.startsWith("Bearer ")) return authorization.substring(7);
        return cookie(request, "hans_auth_access");
    }

    private static String cookie(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies != null) for (Cookie cookie : cookies) if (name.equals(cookie.getName())) return cookie.getValue();
        return "";
    }

    private static String normalizeUsername(String username) {
        if (username == null || username.length() > 100 || !username.matches("^[A-Za-z0-9_.-]{1,100}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a username with letters, numbers, dots, dashes or underscores.");
        }
        return username.trim().toLowerCase(Locale.ROOT);
    }

    private static void validatePassword(String password) {
        if (password == null || password.length() < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a password of at least 12 characters and no more than 72 UTF-8 bytes.");
        }
    }

    public static AccountView view(UserAccountEntity user) {
        return new AccountView(user.getId(), user.getUsername(), user.getRole(), "ADMIN".equals(user.getRole()), user.isMustChangePassword());
    }
}
