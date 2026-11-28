package com.vira.bill;

import java.util.List;

/** The priced lines of a bill and its totals. */
public record BillCalculation(List<PricedLine> lines, BillTotals totals) {
}
