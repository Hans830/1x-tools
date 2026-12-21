package com.hans.bet.api;

import com.hans.bet.storage.UserAccountRepository;
import com.hans.bet.storage.UserSessionRepository;
import java.net.URI;
import java.util.Set;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class AuthConfiguration implements WebMvcConfigurer {
    private final AuthService auth;
    public AuthConfiguration(AuthService auth) { this.auth = auth; }

    @Bean
    public ApplicationRunner retireLocalCredentials(UserAccountRepository users, UserSessionRepository sessions) {
        return args -> {
            users.retireLocalPasswordHashes("!hans-auth-managed!");
            sessions.deleteAllInBatch();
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
                if (Set.of("/api/auth/login", "/api/auth/register", "/api/auth/bootstrap",
                        "/api/auth/refresh", "/api/auth/logout", "/api/auth/me").contains(request.getRequestURI())) return true;
                auth.requireAccount(request, response);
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
}
