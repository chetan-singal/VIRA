package com.vira.bill;

/** The number the next bill will get (GET /api/bills/next-number). Reading it issues nothing. */
public record BillNumberPreview(String billNo) {
}
