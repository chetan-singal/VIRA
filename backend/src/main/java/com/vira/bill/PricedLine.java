package com.vira.bill;

import com.vira.item.ItemType;

import java.math.BigDecimal;

/** One line of a bill after pricing: what Save stores and what Preview shows. */
public record PricedLine(
        Long itemId,
        String itemName,
        String unit,
        ItemType itemType,
        BigDecimal mrp,
        BigDecimal discountPercent,
        BigDecimal rate,
        int qty,
        BigDecimal amount,
        int lineNo) {
}
