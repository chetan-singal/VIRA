package com.vira.bill;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;

/**
 * One line of a bill. A line names either an Item (itemId) or, when a saved bill is edited or
 * previewed, one of that bill's saved lines to keep (keepLineNo). Exactly one of the two is
 * sent; BillCalculator checks it.
 */
public record BillLineRequest(
        Long itemId,
        @NotNull @Min(1) Integer qty,
        BigDecimal mrp,
        BigDecimal discountPercent,
        BigDecimal netRate,
        Integer keepLineNo) {

    /** A line that names an Item. */
    public BillLineRequest(Long itemId, Integer qty, BigDecimal mrp, BigDecimal discountPercent, BigDecimal netRate) {
        this(itemId, qty, mrp, discountPercent, netRate, null);
    }
}
