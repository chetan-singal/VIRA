package com.vira.common;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class Money {

    public static final int SCALE = 2;
    public static final RoundingMode ROUNDING = RoundingMode.HALF_UP;
    public static final BigDecimal HUNDRED = new BigDecimal("100");

    /** Largest price (MRP, Net Rate, rate): the DECIMAL(10,2) columns. */
    public static final BigDecimal MAX_PRICE = new BigDecimal("99999999.99");
    /** Largest amount (line amount, Net Amount, Grand Total): the DECIMAL(12,2) columns. */
    public static final BigDecimal MAX_AMOUNT = new BigDecimal("9999999999.99");

    private Money() {}

    public static BigDecimal round(BigDecimal v) {
        return v.setScale(SCALE, ROUNDING);
    }
}
