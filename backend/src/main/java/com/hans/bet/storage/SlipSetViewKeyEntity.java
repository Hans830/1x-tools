package com.hans.bet.storage;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Index;

@Entity
@Table(name = "bet_slip_view_keys", indexes = @Index(name = "idx_bet_slip_view_keys_slip_set_id", columnList = "slip_set_id"))
public class SlipSetViewKeyEntity {
    @Id @Column(name = "view_key", length = 64) private String viewKey;
    @Column(name = "slip_set_id", nullable = false, length = 36) private String slipSetId;
    protected SlipSetViewKeyEntity() {}
    public SlipSetViewKeyEntity(String viewKey, String slipSetId) { this.viewKey = viewKey; this.slipSetId = slipSetId; }
    public String getViewKey() { return viewKey; }
    public String getSlipSetId() { return slipSetId; }
}
