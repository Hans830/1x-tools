package com.hans.bet.api;

import com.hans.bet.storage.UserAccountEntity;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    public AuthController(AuthService auth) { this.auth = auth; }

    @PostMapping("/register")
    public AccountView register(@RequestBody Credentials credentials, HttpServletResponse response) {
        UserAccountEntity user = auth.register(credentials.email(), credentials.password());
        response.setHeader("Set-Cookie", auth.cookieHeader(auth.issueSession(user), false));
        return AuthService.view(user);
    }

    @PostMapping("/login")
    public AccountView login(@RequestBody Credentials credentials, HttpServletResponse response) {
        UserAccountEntity user = auth.authenticate(credentials.email(), credentials.password());
        response.setHeader("Set-Cookie", auth.cookieHeader(auth.issueSession(user), false));
        return AuthService.view(user);
    }

    @PostMapping("/logout")
    public void logout(HttpServletRequest request, HttpServletResponse response) {
        auth.revokeSession(request);
        response.setHeader("Set-Cookie", auth.cookieHeader("", true));
        response.setStatus(HttpStatus.NO_CONTENT.value());
    }

    @GetMapping("/me")
    public AccountView me(HttpServletRequest request) {
        UserAccountEntity user = auth.accountFor(request);
        if (user == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "No active account.");
        return AuthService.view(user);
    }

    public record Credentials(String email, String password) {}
}
