package com.hans.bet.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hans.bet.api.HansAuthClient.Reply;
import com.hans.bet.storage.UserAccountEntity;
import com.hans.bet.storage.UserAccountRepository;
import com.hans.bet.storage.UserSessionRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AuthServiceTest {
    private HansAuthClient upstream;
    private AuthService auth;
    private UserAccountEntity account;
    private MockHttpServletRequest request;
    private MockHttpServletResponse response;

    @BeforeEach void setup() {
        upstream = mock(HansAuthClient.class);
        UserAccountRepository users = mock(UserAccountRepository.class);
        account = new UserAccountEntity("account", "alice", "!hans-auth-managed!", "USER", Instant.now());
        account.setAuthSubject("subject");
        when(users.findByAuthSubject("subject")).thenReturn(Optional.of(account));
        auth = new AuthService(users, mock(UserSessionRepository.class), upstream, new ObjectMapper());
        request = new MockHttpServletRequest();
        request.setCookies(new Cookie("hans_auth_access", "old"), new Cookie("hans_auth_refresh", "refresh"));
        request.addHeader(AuthService.EXPECTED_ACCOUNT_HEADER, "account");
        response = new MockHttpServletResponse();
    }
    private static Reply invalid(int status) { return new Reply(status, "{}", List.of(), "", "", "", false); }
    private static Reply identity() { return new Reply(204, "", List.of(), "subject", "viewer", "alice", false); }
    private static Reply refreshed() {
        return new Reply(200, "{\"access_token\":\"new\"}",
            List.of("hans_auth_access=new; Path=/; HttpOnly; Secure", "hans_auth_refresh=rotated; Path=/auth; HttpOnly; Secure"),
            "", "", "", false);
    }

    @Test void accessValidDoesNotRotateRefreshCookie() {
        when(upstream.get("/internal/verify", "old")).thenReturn(identity());
        assertSame(account, auth.currentAccount(request,response));
        verify(upstream,never()).post(anyString(),anyString(),any());
        assertEquals("no-store", response.getHeader("Cache-Control"));
    }

    @Test void expiredAccessRequiresSafeRetryBeforeController() {
        when(upstream.get("/internal/verify","old")).thenReturn(invalid(401));
        assertEquals(401, assertThrows(ResponseStatusException.class, () -> auth.requireAccount(request,response)).getStatusCode().value());
        assertEquals("SESSION_RENEW_REQUIRED", response.getHeader(AuthService.ERROR_HEADER));
        verify(upstream,never()).post(anyString(),anyString(),any());
    }

    @Test void meSilentlyRenewsExpiredAccessAndForwardsRotatedCookies() {
        when(upstream.get("/internal/verify","old")).thenReturn(invalid(401));
        when(upstream.post(eq("/auth/refresh"),anyString(),eq("hans_auth_refresh=refresh"))).thenReturn(refreshed());
        when(upstream.get("/internal/verify","new")).thenReturn(identity());
        assertSame(account,auth.currentAccount(request,response));
        assertTrue(response.getHeaders("Set-Cookie").stream().anyMatch(c -> c.startsWith("hans_auth_refresh=rotated; Path=/;")));
        assertTrue(response.getHeaders("Set-Cookie").stream().anyMatch(c -> c.startsWith("hans_auth_access=new")));
    }

    @Test void authOutageDoesNotTriggerRefreshOrLogout() {
        when(upstream.get("/internal/verify","old")).thenReturn(invalid(503));
        assertEquals(503,assertThrows(ResponseStatusException.class,()->auth.requireAccount(request,response)).getStatusCode().value());
        assertNull(response.getHeader(AuthService.ERROR_HEADER));
        verify(upstream,never()).post(anyString(),anyString(),any());
    }

    @Test void identityChangeCannotAuthorizeARequest() {
        request = new MockHttpServletRequest();
        request.setCookies(new Cookie("hans_auth_access","old"));
        request.addHeader(AuthService.EXPECTED_ACCOUNT_HEADER,"other-account");
        when(upstream.get("/internal/verify","old")).thenReturn(identity());
        assertEquals(401,assertThrows(ResponseStatusException.class,()->auth.requireAccount(request,response)).getStatusCode().value());
        assertEquals("SESSION_CHANGED",response.getHeader(AuthService.ERROR_HEADER));
        assertNull(request.getAttribute(AuthService.ACCOUNT_ATTRIBUTE));
    }

    @Test void invalidRefreshDoesNotClearCookiesFromOtherRequests() {
        when(upstream.get("/internal/verify","old")).thenReturn(invalid(401));
        when(upstream.post(eq("/auth/refresh"),anyString(),anyString())).thenReturn(invalid(401));
        assertEquals(401,assertThrows(ResponseStatusException.class,()->auth.currentAccount(request,response)).getStatusCode().value());
        assertTrue(response.getHeaders("Set-Cookie").isEmpty());
    }
}
