package com.hans.bet.api;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import java.util.NoSuchElementException;

@RestControllerAdvice
public class ApiExceptionHandler {
    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<String> invalid(IllegalArgumentException error) { return ResponseEntity.badRequest().body(error.getMessage()); }
    @ExceptionHandler(IllegalStateException.class)
    ResponseEntity<String> invalidState(IllegalStateException error) { return ResponseEntity.badRequest().body(error.getMessage()); }
    @ExceptionHandler(NoSuchElementException.class)
    ResponseEntity<String> missing(NoSuchElementException error) { return ResponseEntity.status(HttpStatus.NOT_FOUND).body(error.getMessage()); }
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<String> status(ResponseStatusException error) { return ResponseEntity.status(error.getStatusCode()).body(error.getReason()); }
}
