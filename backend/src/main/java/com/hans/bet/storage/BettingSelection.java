package com.hans.bet.storage;

import jakarta.persistence.*;

@Entity
@Table(name="betting_selections")
public class BettingSelection {
    @Id public String owner;
    @Column(columnDefinition="text") public String accounts;
}
