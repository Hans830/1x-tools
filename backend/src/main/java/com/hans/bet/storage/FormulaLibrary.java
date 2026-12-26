package com.hans.bet.storage;

import jakarta.persistence.*;

@Entity
@Table(name="formula_libraries")
public class FormulaLibrary {
    @Id public String ownerId;
    @Version public Long revision;
    @Column(columnDefinition="text") public String contents;
}
