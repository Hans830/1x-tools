package com.hans.bet.storage;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name="followed_fixtures",indexes={@Index(columnList="ownerId"),@Index(columnList="nextCheck")})
public class FollowedFixture {
    @Id public String id;
    public String ownerId;
    public String sport;
    public long providerId;
    public Instant kickoff;
    public Instant nextCheck;
    @Column(columnDefinition="text") public String resultKey;
    @Column(columnDefinition="text") public String snapshot;
}
