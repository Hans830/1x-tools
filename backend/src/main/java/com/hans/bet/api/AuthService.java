package com.hans.bet.api;

import com.hans.bet.storage.UserAccountEntity;
import com.hans.bet.storage.UserAccountRepository;
import com.hans.bet.storage.UserSessionEntity;
import com.hans.bet.storage.UserSessionRepository;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Locale;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {
    public static final String COOKIE_NAME = "BET_SESSION";
    public static final String ACCOUNT_ATTRIBUTE = "bet.account";
    private static final SecureRandom RANDOM = new SecureRandom();
    private final UserAccountRepository users;
    private final UserSessionRepository sessions;
    private final PasswordEncoder passwords;
    private final boolean secureCookie;

    public AuthService(UserAccountRepository users, UserSessionRepository sessions, PasswordEncoder passwords,
                       @Value("${app.cookie-secure:true}") boolean secureCookie) {
        this.users = users; this.sessions = sessions; this.passwords = passwords; this.secureCookie = secureCookie;
    }

    @Transactional
    public UserAccountEntity register(String email, String password) {
        String normalized = normalizeEmail(email);
        validatePassword(password);
        if (users.existsByEmailIgnoreCase(normalized)) throw new ResponseStatusException(HttpStatus.CONFLICT, "An account with that email already exists.");
        return users.save(new UserAccountEntity(UUID.randomUUID().toString(), normalized,
                passwords.encode(password), "USER", Instant.now()));
    }

    public UserAccountEntity authenticate(String email, String password) {
        String normalized = normalizeEmail(email);
        if (password == null || password.isBlank() || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Email or password is incorrect.");
        }
        UserAccountEntity user = users.findByEmailIgnoreCase(normalized)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Email or password is incorrect."));
        if (!passwords.matches(password, user.getPasswordHash())) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Email or password is incorrect.");
        return user;
    }

    @Transactional
    public String issueSession(UserAccountEntity user) {
        sessions.deleteAllByExpiresAtBefore(Instant.now());
        byte[] raw = new byte[32]; RANDOM.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        sessions.save(new UserSessionEntity(sha256(token), user.getId(), Instant.now().plus(30, ChronoUnit.DAYS)));
        return token;
    }

    @Transactional
    public UserAccountEntity accountFor(HttpServletRequest request) {
        String token = null;
        Cookie[] cookies = request.getCookies();
        if (cookies != null) for (Cookie cookie : cookies) if (COOKIE_NAME.equals(cookie.getName())) token = cookie.getValue();
        if (token == null || token.isBlank()) return null;
        return sessions.findByTokenHashAndExpiresAtAfter(sha256(token), Instant.now())
                .flatMap(session -> users.findById(session.getUserId())).orElse(null);
    }

    @Transactional
    public void revokeSession(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies != null) for (Cookie cookie : cookies) if (COOKIE_NAME.equals(cookie.getName())) sessions.deleteById(sha256(cookie.getValue()));
    }

    public UserAccountEntity requireAccount(HttpServletRequest request) {
        UserAccountEntity user = accountFor(request);
        if (user == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in to continue.");
        return user;
    }

    public String cookieHeader(String token, boolean clear) {
        String value = clear ? "" : token;
        String maxAge = clear ? "0" : "2592000";
        return COOKIE_NAME + "=" + value + "; Path=/; Max-Age=" + maxAge + "; HttpOnly; SameSite=Strict" + (secureCookie ? "; Secure" : "");
    }

    public static AccountView view(UserAccountEntity user) {
        return new AccountView(user.getId(), user.getEmail(), user.getRole(), "ADMIN".equals(user.getRole()));
    }

    private static String normalizeEmail(String email) {
        if (email == null || !email.matches("(?i)^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid email address.");
        return email.trim().toLowerCase(Locale.ROOT);
    }

    private static void validatePassword(String password) {
        if (password == null || password.length() < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a password of at least 12 characters and no more than 72 UTF-8 bytes.");
        }
    }

    private static String sha256(String value) {
        try { return Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception exception) { throw new IllegalStateException("SHA-256 is unavailable.", exception); }
    }
}
