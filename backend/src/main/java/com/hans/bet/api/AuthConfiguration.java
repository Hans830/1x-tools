package com.hans.bet.api;

import com.hans.bet.storage.UserAccountRepository;
import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class AuthConfiguration implements WebMvcConfigurer {
    private final AuthService auth;
    public AuthConfiguration(AuthService auth) { this.auth = auth; }

    @Bean
    public org.springframework.boot.ApplicationRunner ensureAdmin(UserAccountRepository users, PasswordEncoder passwords,
            @Value("${app.admin-email:}") String adminEmail, @Value("${app.admin-password:}") String adminPassword) {
        return args -> {
            if (adminEmail.isBlank() || adminPassword.isBlank()) throw new IllegalStateException("Set ADMIN_EMAIL and ADMIN_PASSWORD before starting the public app.");
            UserAccountEntityHolder.ensure(users, passwords, adminEmail, adminPassword);
        };
    }

    @Override public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(apiAuth()).addPathPatterns("/api/**")
                .excludePathPatterns("/api/view/**");
    }

    @Bean
    public HandlerInterceptor apiAuth() {
        return new HandlerInterceptor() {
            @Override
            public boolean preHandle(jakarta.servlet.http.HttpServletRequest request,
                                     jakarta.servlet.http.HttpServletResponse response,
                                     Object handler) {
                String method = request.getMethod();
                boolean mutation = !method.equals("GET") && !method.equals("HEAD") && !method.equals("OPTIONS");
                if (mutation) verifySameOrigin(request);
                if (request.getRequestURI().startsWith("/api/auth/")) return true;
                var user = auth.requireAccount(request);
                request.setAttribute(AuthService.ACCOUNT_ATTRIBUTE, user);
                return true;
            }
        };
    }

    private static void verifySameOrigin(jakarta.servlet.http.HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        if (origin != null && !origin.isBlank()) {
            String forwardedHost = request.getHeader("X-Forwarded-Host");
            String expectedHost = forwardedHost == null || forwardedHost.isBlank() ? request.getHeader("Host") : forwardedHost;
            String originHost;
            try { originHost = URI.create(origin).getRawAuthority(); }
            catch (RuntimeException exception) { throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid request origin."); }
            if (expectedHost == null || !expectedHost.equalsIgnoreCase(originHost)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cross-origin write rejected.");
            }
        }
    }

    private static final class UserAccountEntityHolder {
        static void ensure(UserAccountRepository users, PasswordEncoder passwords, String email, String rawPassword) {
            String normalized = email.trim().toLowerCase(java.util.Locale.ROOT);
            if (rawPassword.length() < 12 || rawPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
                throw new IllegalStateException("ADMIN_PASSWORD must be at least 12 characters and no more than 72 UTF-8 bytes.");
            }
            var existing = users.findByEmailIgnoreCase(normalized);
            if (existing.isPresent()) {
                existing.get().setRole("ADMIN");
                users.save(existing.get());
            } else {
                users.save(new com.hans.bet.storage.UserAccountEntity(java.util.UUID.randomUUID().toString(), normalized,
                        passwords.encode(rawPassword), "ADMIN", java.time.Instant.now()));
            }
        }
    }
}
