package com.vira.bill;

import com.vira.common.BusinessRuleException;
import com.vira.common.FieldValidationException;
import com.vira.item.ItemRequest;
import com.vira.item.ItemResponse;
import com.vira.item.ItemService;
import com.vira.item.ItemType;
import com.vira.ledger.CashInHandRepository;
import com.vira.party.PartyRequest;
import com.vira.party.PartyResponse;
import com.vira.party.PartyService;
import com.vira.voucher.PaymentMode;
import com.vira.voucher.PaymentVoucherRequest;
import com.vira.voucher.PaymentVoucherService;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class BillKeepLineTest {

    @Autowired private BillService billService;
    @Autowired private ItemService itemService;
    @Autowired private PartyService partyService;
    @Autowired private PaymentVoucherService voucherService;
    @Autowired private CashInHandRepository cashInHandRepository;
    @Autowired private EntityManager entityManager;

    private ItemResponse mrpItem(String name) {
        return itemService.create(new ItemRequest(name, "Pcs", null, null,
                ItemType.MRP, new BigDecimal("500.00"), new BigDecimal("10.00"), null));
    }

    private PartyResponse party(String name, String openingBalance) {
        return partyService.create(new PartyRequest(name, null, null, null, null, null,
                openingBalance == null ? null : new BigDecimal(openingBalance)));
    }

    /** A line that names an Item. */
    private BillLineRequest itemLine(Long itemId, int qty) {
        return new BillLineRequest(itemId, qty, new BigDecimal("500.00"), new BigDecimal("10.00"), null);
    }

    /** A line that keeps saved line lineNo of the bill being edited. */
    private BillLineRequest keepLine(int lineNo, int qty) {
        return new BillLineRequest(null, qty, new BigDecimal("500.00"), new BigDecimal("10.00"), null, lineNo);
    }

    private BillRequest cashRequest(BillLineRequest... lines) {
        return new BillRequest(BillType.CASH, null, LocalDate.now(), List.of(lines), null);
    }

    private BillResponse cashBill(BillLineRequest... lines) {
        return billService.create(cashRequest(lines));
    }

    private BigDecimal cash() {
        return cashInHandRepository.lockForUpdate().getBalance();
    }

    private void assertFieldError(Runnable call, String field, String message) {
        assertThatThrownBy(call::run)
                .isInstanceOf(FieldValidationException.class)
                .satisfies(e -> {
                    var error = ((FieldValidationException) e).getErrors().get(0);
                    assertThat(error.field()).isEqualTo(field);
                    assertThat(error.message()).isEqualTo(message);
                });
    }

    private void assertRuleError(Runnable call, String code) {
        assertThatThrownBy(call::run)
                .isInstanceOf(BusinessRuleException.class)
                .satisfies(e -> assertThat(((BusinessRuleException) e).getCode()).isEqualTo(code));
    }

    @Test
    void aLineIsKeptAfterItsItemIsDeleted() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 2));

        // the database sets the saved line's item id to null, so read it again from the database
        itemService.delete(item.id());
        entityManager.flush();
        entityManager.clear();

        BillLineResponse saved = billService.get(bill.id()).lines().get(0);
        assertThat(saved.itemId()).isNull();
        assertThat(saved.itemName()).isEqualTo("Brake Pad");

        BillPreviewResponse preview = billService.preview(new BillPreviewRequest(bill.id(), BillType.CASH, null,
                List.of(keepLine(1, 3)), null));
        assertThat(preview.lines().get(0).itemId()).isNull();
        assertThat(preview.lines().get(0).itemName()).isEqualTo("Brake Pad");
        assertThat(preview.totals().grandTotal()).isEqualByComparingTo("1350.00");

        BillResponse edited = billService.edit(bill.id(), cashRequest(keepLine(1, 3)));
        BillLineResponse line = edited.lines().get(0);
        assertThat(line.itemId()).isNull();
        assertThat(line.itemName()).isEqualTo("Brake Pad");
        assertThat(line.unit()).isEqualTo("Pcs");
        assertThat(line.itemType()).isEqualTo(ItemType.MRP);
        assertThat(line.qty()).isEqualTo(3);
        assertThat(line.rate()).isEqualByComparingTo("450.00");
        assertThat(edited.grandTotal()).isEqualByComparingTo("1350.00");

        // naming the deleted Item is still refused
        assertFieldError(() -> billService.edit(bill.id(), cashRequest(itemLine(item.id(), 3))),
                "lines[0].itemId", "Item not found");
    }

    @Test
    void aLineIsKeptAfterItsItemChangedType() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 2));

        itemService.update(item.id(), new ItemRequest("Brake Pad", "Pcs", null, null,
                ItemType.NET_RATE, null, null, new BigDecimal("450.00")));

        BillResponse edited = billService.edit(bill.id(), cashRequest(keepLine(1, 2)));

        BillLineResponse line = edited.lines().get(0);
        assertThat(line.itemId()).isEqualTo(item.id());
        assertThat(line.itemType()).isEqualTo(ItemType.MRP);
        assertThat(line.mrp()).isEqualByComparingTo("500.00");
        assertThat(line.discountPercent()).isEqualByComparingTo("10.00");
        assertThat(line.rate()).isEqualByComparingTo("450.00");
        assertThat(edited.grandTotal()).isEqualByComparingTo("900.00");
    }

    @Test
    void aKeptLineWithANewQtyMovesCashByTheDifferenceOnly() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 2));   // 900.00
        BigDecimal cashAfterSave = cash();

        billService.edit(bill.id(), cashRequest(keepLine(1, 3))); // 1350.00

        assertThat(cash().subtract(cashAfterSave)).isEqualByComparingTo("450.00");
    }

    @Test
    void aKeptLineAndANewLineAreNumberedInTheOrderSent() {
        ItemResponse first = mrpItem("Brake Pad");
        ItemResponse second = mrpItem("Clutch Plate");
        BillResponse bill = cashBill(itemLine(first.id(), 1));

        BillResponse edited = billService.edit(bill.id(), cashRequest(keepLine(1, 1), itemLine(second.id(), 2)));
        assertThat(edited.lines()).hasSize(2);
        assertThat(edited.lines().get(0).lineNo()).isEqualTo(1);
        assertThat(edited.lines().get(0).itemName()).isEqualTo("Brake Pad");
        assertThat(edited.lines().get(1).lineNo()).isEqualTo(2);
        assertThat(edited.lines().get(1).itemName()).isEqualTo("Clutch Plate");
        assertThat(edited.grandTotal()).isEqualByComparingTo("1350.00");

        // sent the other way round, the new line becomes 1 and the kept line 2
        BillResponse swapped = billService.edit(bill.id(), cashRequest(itemLine(second.id(), 2), keepLine(1, 1)));
        assertThat(swapped.lines().get(0).lineNo()).isEqualTo(1);
        assertThat(swapped.lines().get(0).itemName()).isEqualTo("Clutch Plate");
        assertThat(swapped.lines().get(1).lineNo()).isEqualTo(2);
        assertThat(swapped.lines().get(1).itemName()).isEqualTo("Brake Pad");
    }

    @Test
    void aLineWithBothFieldsIsRefused() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 1));
        BillLineRequest both = new BillLineRequest(item.id(), 1, new BigDecimal("500.00"),
                new BigDecimal("10.00"), null, 1);

        assertFieldError(() -> billService.edit(bill.id(), cashRequest(both)),
                "lines[0].itemId", "Send either itemId or keepLineNo");
    }

    @Test
    void aLineWithNeitherFieldIsRefused() {
        BillLineRequest neither = new BillLineRequest(null, 1, new BigDecimal("500.00"),
                new BigDecimal("10.00"), null);

        assertFieldError(() -> billService.create(cashRequest(neither)),
                "lines[0].itemId", "Send either itemId or keepLineNo");
    }

    @Test
    void keepLineNoOnANewBillIsRefused() {
        assertFieldError(() -> billService.create(cashRequest(keepLine(1, 1))),
                "lines[0].keepLineNo", "Only a saved bill has saved lines");
        assertFieldError(() -> billService.preview(new BillPreviewRequest(BillType.CASH, null,
                        List.of(keepLine(1, 1)), null)),
                "lines[0].keepLineNo", "Only a saved bill has saved lines");
    }

    @Test
    void anUnknownKeepLineNoIsRefused() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 1));

        assertFieldError(() -> billService.edit(bill.id(), cashRequest(keepLine(2, 1))),
                "lines[0].keepLineNo", "Saved line not found");
    }

    @Test
    void aRepeatedKeepLineNoIsRefused() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 1));

        assertFieldError(() -> billService.edit(bill.id(), cashRequest(keepLine(1, 1), keepLine(1, 1))),
                "lines[1].keepLineNo", "Saved line used twice");
    }

    @Test
    void aPartyPreviewWithABillIdLeavesTheBillsOwnEffectOutOfPreviousBalance() {
        ItemResponse item = mrpItem("Brake Pad");
        PartyResponse party = party("Preview Party", "200.00");
        PartyResponse other = party("Other Party", "50.00");
        BillResponse bill = billService.create(new BillRequest(BillType.PARTY, party.id(), LocalDate.now(),
                List.of(itemLine(item.id(), 1)), null));      // 450.00: the balance goes from 200.00 to 650.00
        assertThat(partyService.get(party.id()).currentBalance()).isEqualByComparingTo("650.00");

        // the same Party: the bill's own 450.00 is taken back out
        BillPreviewResponse same = billService.preview(new BillPreviewRequest(bill.id(), BillType.PARTY,
                party.id(), List.of(keepLine(1, 2)), null));
        assertThat(same.previousBalance()).isEqualByComparingTo("200.00");
        assertThat(same.totals().grandTotal()).isEqualByComparingTo("900.00");
        assertThat(same.totalDue()).isEqualByComparingTo("1100.00");

        // another Party: that Party's balance as it stands
        BillPreviewResponse moved = billService.preview(new BillPreviewRequest(bill.id(), BillType.PARTY,
                other.id(), List.of(keepLine(1, 2)), null));
        assertThat(moved.previousBalance()).isEqualByComparingTo("50.00");
        assertThat(moved.totalDue()).isEqualByComparingTo("950.00");

        // and Save stores what the first preview showed
        BillResponse edited = billService.edit(bill.id(), new BillRequest(BillType.PARTY, party.id(),
                LocalDate.now(), List.of(keepLine(1, 2)), null));
        assertThat(edited.previousBalance()).isEqualByComparingTo(same.previousBalance());
        assertThat(edited.totalDue()).isEqualByComparingTo(same.totalDue());
    }

    @Test
    void aPreviewForADeletedBillIsRefusedWithBillDeleted() {
        ItemResponse item = mrpItem("Brake Pad");
        BillResponse bill = cashBill(itemLine(item.id(), 1));
        billService.delete(bill.id());

        assertRuleError(() -> billService.preview(new BillPreviewRequest(bill.id(), BillType.CASH, null,
                List.of(keepLine(1, 1)), null)), "BILL_DELETED");
    }

    @Test
    void aPreviewForABillWhoseSavedPartyIsDeletedIsRefusedWithPartyInactive() {
        ItemResponse item = mrpItem("Brake Pad");
        PartyResponse party = party("Lock Party", null);
        BillResponse bill = billService.create(new BillRequest(BillType.PARTY, party.id(), LocalDate.now(),
                List.of(itemLine(item.id(), 1)), null));
        voucherService.create(new PaymentVoucherRequest(
                party.id(), LocalDate.now(), new BigDecimal("450.00"), PaymentMode.CASH, null, null));
        partyService.delete(party.id());

        assertRuleError(() -> billService.preview(new BillPreviewRequest(bill.id(), BillType.PARTY, party.id(),
                List.of(keepLine(1, 1)), null)), "PARTY_INACTIVE");
    }
}
