package com.hans.bet.storage;

import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TicketRepository extends JpaRepository<LinkedTicket,UUID>{
    List<LinkedTicket> findAllByOwnerIdOrderByPlacedDayDesc(String ownerId);
    @org.springframework.data.jpa.repository.Query("select distinct t.ownerId from LinkedTicket t")
    List<String> owners();
}
