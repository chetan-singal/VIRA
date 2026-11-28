package com.vira.bill;

import java.math.BigDecimal;
import java.util.List;

public record BillPreviewResponse(
        List<BillLineResponse> lines,
        BillTotals totals,
        BigDecimal previousBalance,
        BigDecimal totalDue) {
}
