package com.vira.bill;

import java.math.BigDecimal;

/**
 * The totals of a bill (SRS 10.8). totalMrp and totalDiscount count MRP-item lines only.
 * autoRoundOff is the nearest-rupee value; roundOff is the manual value when one was sent,
 * otherwise autoRoundOff.
 */
public record BillTotals(
        int lineCount,
        long totalQty,
        BigDecimal totalMrp,
        BigDecimal totalDiscount,
        BigDecimal netAmount,
        BigDecimal autoRoundOff,
        BigDecimal roundOff,
        BigDecimal grandTotal) {
}
