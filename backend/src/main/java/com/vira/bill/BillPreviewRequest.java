package com.vira.bill;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.util.List;

/**
 * billId is the saved bill being edited, or null for a new bill. It is used to find the saved
 * lines that a keepLineNo refers to and the bill's own effect on the Party's balance.
 */
public record BillPreviewRequest(
        Long billId,
        @NotNull BillType billType,
        Long partyId,
        @NotNull @Valid List<BillLineRequest> lines,
        BigDecimal roundOff) {

    /** A preview for a new bill. */
    public BillPreviewRequest(BillType billType, Long partyId, List<BillLineRequest> lines, BigDecimal roundOff) {
        this(null, billType, partyId, lines, roundOff);
    }
}
