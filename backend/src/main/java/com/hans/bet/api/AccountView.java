package com.hans.bet.api;

public record AccountView(
        String id,
        String username,
        String role,
        boolean admin,
        boolean mustChangePassword
) {}
