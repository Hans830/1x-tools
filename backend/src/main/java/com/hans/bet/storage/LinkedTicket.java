package com.hans.bet.storage;

import jakarta.persistence.*;
import java.time.*;
import java.util.UUID;

@Entity
@Table(name="linked_tickets",indexes=@Index(columnList="ownerId"))
public class LinkedTicket {
    @Id public UUID id;
    @Version public Long version;
    public String ownerId;
    public String subject;
    public UUID accountId;
    public Long placedOrder;
    public Integer flowNumber;
    public Integer correction;
    public Boolean adjusting;
    @Column(columnDefinition="text") public String rate;
    public String setId;
    public int slipNumber;
    public LocalDate placedDay;
    public LocalDate wonDay;
    public boolean debited;
    public boolean credited;
    public String state;
    @Column(columnDefinition="text") public String details;
}
