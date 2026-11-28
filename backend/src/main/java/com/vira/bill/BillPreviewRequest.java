package com.vira.bill;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.util.List;

public record BillPreviewRequest(
        @NotNull BillType billType,
        Long partyId,
        @NotNull @Valid List<BillLineRequest> lines,
        BigDecimal roundOff) {
}
