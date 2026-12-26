package com.hans.bet;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
@org.springframework.scheduling.annotation.EnableScheduling
public class BetBackendApplication {
    public static void main(String[] args) { SpringApplication.run(BetBackendApplication.class, args); }
}
