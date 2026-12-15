package com.hans.bet.api;

import com.hans.bet.storage.UserAccountEntity;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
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
    public AccountView register(@RequestBody Credentials credentials, HttpServletRequest request, HttpServletResponse response) {
        UserAccountEntity user = auth.register(credentials.username(), credentials.password(), credentials.bootstrapKey(), request, response);
        return AuthService.view(user);
    }

    @PostMapping("/bootstrap")
    public AccountView bootstrap(HttpServletRequest request, HttpServletResponse response) {
        return AuthService.view(auth.bootstrap(request, response));
    }

    @PostMapping("/users")
    public void createUser(@RequestBody CreateUser user, HttpServletRequest request, HttpServletResponse response) {
        auth.createUser(user.username(), user.password(), user.role(), request, response);
        response.setStatus(HttpStatus.NO_CONTENT.value());
    }

    @PostMapping("/password")
    public void changePassword(@RequestBody ChangePassword value, HttpServletRequest request, HttpServletResponse response) {
        auth.changePassword(value.currentPassword(), value.newPassword(), request, response);
        response.setStatus(HttpStatus.NO_CONTENT.value());
    }

    @PostMapping("/login")
    public AccountView login(@RequestBody Credentials credentials, HttpServletRequest request, HttpServletResponse response) {
        UserAccountEntity user = auth.authenticate(credentials.username(), credentials.password(), request, response);
        return AuthService.view(user);
    }

    @PostMapping("/refresh")
    public AccountView refresh(HttpServletRequest request, HttpServletResponse response) {
        return AuthService.view(auth.refresh(request, response));
    }

    @GetMapping("/sessions")
    public JsonNode sessions(HttpServletRequest request, HttpServletResponse response) {
        return auth.sessions(request, response);
    }

    @DeleteMapping("/sessions/{id}")
    public void revokeSession(@PathVariable String id, HttpServletRequest request, HttpServletResponse response) {
        auth.revokeSession(id, request, response);
        response.setStatus(HttpStatus.NO_CONTENT.value());
    }

    @PostMapping("/logout")
    public void logout(HttpServletRequest request, HttpServletResponse response) {
        auth.logout(request, response);
        response.setStatus(HttpStatus.NO_CONTENT.value());
    }

    @GetMapping("/me")
    public AccountView me(HttpServletRequest request, HttpServletResponse response) {
        UserAccountEntity user = auth.accountFor(request, response);
        if (user == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "No active account.");
        return AuthService.view(user);
    }

    public record Credentials(String username, String password, String bootstrapKey) {}
    public record CreateUser(String username, String password, String role) {}
    public record ChangePassword(String currentPassword, String newPassword) {}
}
