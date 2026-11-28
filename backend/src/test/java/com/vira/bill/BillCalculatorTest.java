package com.vira.bill;

import com.vira.common.FieldValidationException;
import com.vira.item.ItemRequest;
import com.vira.item.ItemResponse;
import com.vira.item.ItemService;
import com.vira.item.ItemType;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class BillCalculatorTest {

    @Autowired private BillCalculator calculator;
    @Autowired private ItemService itemService;

    private ItemResponse mrpItem() {
        return itemService.create(new ItemRequest("Brake Pad", "Pcs", null, null,
                ItemType.MRP, new BigDecimal("500.00"), new BigDecimal("10.00"), null));
    }

    private ItemResponse netRateItem() {
        return itemService.create(new ItemRequest("Chain Set", "Pcs", null, null,
                ItemType.NET_RATE, null, null, new BigDecimal("923.40")));
    }

    private BillLineRequest mrpLine(Long itemId, int qty, String mrp, String discount) {
        return new BillLineRequest(itemId, qty, new BigDecimal(mrp), new BigDecimal(discount), null);
    }

    private BillLineRequest netLine(Long itemId, int qty, String netRate) {
        return new BillLineRequest(itemId, qty, null, null, new BigDecimal(netRate));
    }

    private void assertFieldError(Runnable call, String field) {
        assertThatThrownBy(call::run)
                .isInstanceOf(FieldValidationException.class)
                .satisfies(e -> assertThat(((FieldValidationException) e).getErrors().get(0).field())
                        .isEqualTo(field));
    }

    @Test
    void roundOffIsTheNearestRupeeHalfUp() {
        ItemResponse item = netRateItem();

        assertThat(calculator.calculate(List.of(netLine(item.id(), 1, "923.40")), null)
                .totals().autoRoundOff()).isEqualByComparingTo("-0.40");
        assertThat(calculator.calculate(List.of(netLine(item.id(), 1, "405.50")), null)
                .totals().autoRoundOff()).isEqualByComparingTo("0.50");
        assertThat(calculator.calculate(List.of(netLine(item.id(), 1, "405.00")), null)
                .totals().autoRoundOff()).isEqualByComparingTo("0.00");
    }

    @Test
    void anMrpLineAndANetRateLineTogetherCountOnlyTheMrpLineInTheMrpTotals() {
        ItemResponse mrp = mrpItem();
        ItemResponse net = netRateItem();

        BillCalculation result = calculator.calculate(List.of(
                mrpLine(mrp.id(), 2, "500.00", "10.00"),
                netLine(net.id(), 1, "923.40")), null);

        assertThat(result.lines()).hasSize(2);
        assertThat(result.lines().get(0).rate()).isEqualByComparingTo("450.00");
        assertThat(result.lines().get(0).amount()).isEqualByComparingTo("900.00");
        assertThat(result.lines().get(0).lineNo()).isEqualTo(1);
        assertThat(result.lines().get(1).mrp()).isNull();
        assertThat(result.lines().get(1).discountPercent()).isNull();
        assertThat(result.lines().get(1).rate()).isEqualByComparingTo("923.40");
        assertThat(result.lines().get(1).lineNo()).isEqualTo(2);

        BillTotals totals = result.totals();
        assertThat(totals.lineCount()).isEqualTo(2);
        assertThat(totals.totalQty()).isEqualTo(3L);
        assertThat(totals.totalMrp()).isEqualByComparingTo("1000.00");
        assertThat(totals.totalDiscount()).isEqualByComparingTo("100.00");
        assertThat(totals.netAmount()).isEqualByComparingTo("1823.40");
        assertThat(totals.autoRoundOff()).isEqualByComparingTo("-0.40");
        assertThat(totals.roundOff()).isEqualByComparingTo("-0.40");
        assertThat(totals.grandTotal()).isEqualByComparingTo("1823.00");
    }

    @Test
    void aManualRoundOffReplacesTheAutomaticOneButTheAutomaticOneIsStillReported() {
        ItemResponse mrp = mrpItem();
        ItemResponse net = netRateItem();

        BillTotals totals = calculator.calculate(List.of(
                mrpLine(mrp.id(), 2, "500.00", "10.00"),
                netLine(net.id(), 1, "923.40")), new BigDecimal("1.60")).totals();

        assertThat(totals.autoRoundOff()).isEqualByComparingTo("-0.40");
        assertThat(totals.roundOff()).isEqualByComparingTo("1.60");
        assertThat(totals.grandTotal()).isEqualByComparingTo("1825.00");
    }

    @Test
    void theRangeChecksNameTheRightField() {
        ItemResponse mrp = mrpItem();
        ItemResponse net = netRateItem();

        assertFieldError(() -> calculator.calculate(
                List.of(mrpLine(mrp.id(), 1, "100000000.00", "10.00")), null), "lines[0].mrp");
        assertFieldError(() -> calculator.calculate(
                List.of(netLine(net.id(), 1, "100000000.00")), null), "lines[0].netRate");
        // 99,999,999.99 x 200 is more than the largest amount: the line is named through its qty
        assertFieldError(() -> calculator.calculate(
                List.of(netLine(net.id(), 200, "99999999.99")), null), "lines[0].qty");
        // each line fits, the Net Amount does not: the bill is named through "lines"
        assertFieldError(() -> calculator.calculate(List.of(
                netLine(net.id(), 100, "99999999.99"), netLine(net.id(), 100, "99999999.99")), null), "lines");
        // the Net Amount fits, the Grand Total does not
        assertFieldError(() -> calculator.calculate(
                List.of(netLine(net.id(), 100, "99999999.99")), new BigDecimal("9999.99")), "lines");
        // manual Round Off: too many decimals, then out of range on both sides
        assertFieldError(() -> calculator.calculate(
                List.of(netLine(net.id(), 1, "100.00")), new BigDecimal("0.001")), "roundOff");
        assertFieldError(() -> calculator.calculate(
                List.of(netLine(net.id(), 1, "100.00")), new BigDecimal("10000.00")), "roundOff");
        assertFieldError(() -> calculator.calculate(
                List.of(netLine(net.id(), 1, "100.00")), new BigDecimal("-10000.00")), "roundOff");

        // the limits themselves are allowed
        assertThat(calculator.calculate(List.of(netLine(net.id(), 1, "99999999.99")), null)
                .totals().netAmount()).isEqualByComparingTo("99999999.99");
        assertThat(calculator.calculate(List.of(netLine(net.id(), 1, "100.00")), new BigDecimal("9999.99"))
                .totals().roundOff()).isEqualByComparingTo("9999.99");
        assertThat(calculator.calculate(List.of(netLine(net.id(), 2, "10000.00")), new BigDecimal("-9999.99"))
                .totals().roundOff()).isEqualByComparingTo("-9999.99");
    }
}
