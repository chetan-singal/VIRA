package com.vira.bill;

import com.vira.common.BusinessRuleException;
import com.vira.common.FieldValidationException;
import com.vira.item.ItemRequest;
import com.vira.item.ItemResponse;
import com.vira.item.ItemService;
import com.vira.item.ItemType;
import com.vira.ledger.CashInHandRepository;
import com.vira.ledger.NumberSequenceRepository;
import com.vira.ledger.NumberSequenceService;
import com.vira.party.PartyRequest;
import com.vira.party.PartyResponse;
import com.vira.party.PartyService;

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
class BillPreviewServiceTest {

    @Autowired private BillService billService;
    @Autowired private ItemService itemService;
    @Autowired private PartyService partyService;
    @Autowired private CashInHandRepository cashInHandRepository;
    @Autowired private BillRepository billRepository;
    @Autowired private NumberSequenceRepository numberSequenceRepository;

    private ItemResponse mrpItem() {
        return itemService.create(new ItemRequest("Brake Pad", "Pcs", null, null,
                ItemType.MRP, new BigDecimal("500.00"), new BigDecimal("10.00"), null));
    }

    private ItemResponse netRateItem() {
        return itemService.create(new ItemRequest("Chain Set", "Pcs", null, null,
                ItemType.NET_RATE, null, null, new BigDecimal("923.40")));
    }

    private PartyResponse party(String name, String openingBalance) {
        return partyService.create(new PartyRequest(name, null, null, null, null, null,
                openingBalance == null ? null : new BigDecimal(openingBalance)));
    }

    private BillLineRequest mrpLine(Long itemId, int qty) {
        return new BillLineRequest(itemId, qty, new BigDecimal("500.00"), new BigDecimal("10.00"), null);
    }

    private BillLineRequest netLine(Long itemId, int qty) {
        return new BillLineRequest(itemId, qty, null, null, new BigDecimal("923.40"));
    }

    private BigDecimal cash() {
        return cashInHandRepository.lockForUpdate().getBalance();
    }

    private int billCounter() {
        return numberSequenceRepository.findById(NumberSequenceService.BILL).orElseThrow().getNextValue();
    }

    private void assertSameNumber(BigDecimal saved, BigDecimal previewed) {
        if (saved == null) {
            assertThat(previewed).isNull();
        } else {
            assertThat(saved).isEqualByComparingTo(previewed);
        }
    }

    private void assertSameLine(BillLineResponse saved, BillLineResponse previewed) {
        assertThat(saved.itemId()).isEqualTo(previewed.itemId());
        assertThat(saved.itemName()).isEqualTo(previewed.itemName());
        assertThat(saved.unit()).isEqualTo(previewed.unit());
        assertThat(saved.itemType()).isEqualTo(previewed.itemType());
        assertSameNumber(saved.mrp(), previewed.mrp());
        assertSameNumber(saved.discountPercent(), previewed.discountPercent());
        assertSameNumber(saved.rate(), previewed.rate());
        assertThat(saved.qty()).isEqualTo(previewed.qty());
        assertSameNumber(saved.amount(), previewed.amount());
        assertThat(saved.lineNo()).isEqualTo(previewed.lineNo());
    }

    @Test
    void aCashPreviewPricesBothItemTypesAndCarriesNoBalances() {
        ItemResponse mrp = mrpItem();
        ItemResponse net = netRateItem();

        BillPreviewResponse preview = billService.preview(new BillPreviewRequest(BillType.CASH, null,
                List.of(mrpLine(mrp.id(), 2), netLine(net.id(), 1)), null));

        assertThat(preview.lines()).hasSize(2);
        assertThat(preview.lines().get(0).rate()).isEqualByComparingTo("450.00");
        assertThat(preview.lines().get(0).amount()).isEqualByComparingTo("900.00");
        assertThat(preview.lines().get(1).rate()).isEqualByComparingTo("923.40");
        assertThat(preview.totals().totalMrp()).isEqualByComparingTo("1000.00");
        assertThat(preview.totals().totalDiscount()).isEqualByComparingTo("100.00");
        assertThat(preview.totals().netAmount()).isEqualByComparingTo("1823.40");
        assertThat(preview.totals().autoRoundOff()).isEqualByComparingTo("-0.40");
        assertThat(preview.totals().roundOff()).isEqualByComparingTo("-0.40");
        assertThat(preview.totals().grandTotal()).isEqualByComparingTo("1823.00");
        assertThat(preview.previousBalance()).isNull();
        assertThat(preview.totalDue()).isNull();
    }

    @Test
    void aManualRoundOffIsUsedAndTheAutomaticOneIsStillReported() {
        ItemResponse mrp = mrpItem();
        ItemResponse net = netRateItem();

        BillPreviewResponse preview = billService.preview(new BillPreviewRequest(BillType.CASH, null,
                List.of(mrpLine(mrp.id(), 2), netLine(net.id(), 1)), new BigDecimal("1.60")));

        assertThat(preview.totals().autoRoundOff()).isEqualByComparingTo("-0.40");
        assertThat(preview.totals().roundOff()).isEqualByComparingTo("1.60");
        assertThat(preview.totals().grandTotal()).isEqualByComparingTo("1825.00");
    }

    @Test
    void anEmptyBillPreviewsToZeroTotals() {
        BillPreviewResponse preview = billService.preview(
                new BillPreviewRequest(BillType.CASH, null, List.of(), null));

        assertThat(preview.lines()).isEmpty();
        assertThat(preview.totals().lineCount()).isEqualTo(0);
        assertThat(preview.totals().totalQty()).isEqualTo(0L);
        assertThat(preview.totals().totalMrp()).isEqualByComparingTo("0.00");
        assertThat(preview.totals().totalDiscount()).isEqualByComparingTo("0.00");
        assertThat(preview.totals().netAmount()).isEqualByComparingTo("0.00");
        assertThat(preview.totals().autoRoundOff()).isEqualByComparingTo("0.00");
        assertThat(preview.totals().roundOff()).isEqualByComparingTo("0.00");
        assertThat(preview.totals().grandTotal()).isEqualByComparingTo("0.00");
    }

    @Test
    void aPartyPreviewReturnsPreviousBalanceAndTotalDueAndACashPreviewReturnsNeither() {
        ItemResponse mrp = mrpItem();
        PartyResponse party = party("Preview Party", "200.00");

        BillPreviewResponse partyPreview = billService.preview(new BillPreviewRequest(BillType.PARTY, party.id(),
                List.of(mrpLine(mrp.id(), 1)), null));
        assertThat(partyPreview.totals().grandTotal()).isEqualByComparingTo("450.00");
        assertThat(partyPreview.previousBalance()).isEqualByComparingTo("200.00");
        assertThat(partyPreview.totalDue()).isEqualByComparingTo("650.00");

        BillPreviewResponse cashPreview = billService.preview(new BillPreviewRequest(BillType.CASH, null,
                List.of(mrpLine(mrp.id(), 1)), null));
        assertThat(cashPreview.previousBalance()).isNull();
        assertThat(cashPreview.totalDue()).isNull();
    }

    @Test
    void aPreviewWritesNothing() {
        ItemResponse item = mrpItem();
        PartyResponse party = party("Quiet Party", "200.00");
        BigDecimal cashBefore = cash();
        long billsBefore = billRepository.count();
        int counterBefore = billCounter();

        billService.preview(new BillPreviewRequest(BillType.CASH, null, List.of(mrpLine(item.id(), 3)), null));
        billService.preview(new BillPreviewRequest(BillType.PARTY, party.id(), List.of(mrpLine(item.id(), 3)), null));

        assertThat(cash()).isEqualByComparingTo(cashBefore);
        assertThat(partyService.get(party.id()).currentBalance()).isEqualByComparingTo("200.00");
        assertThat(billRepository.count()).isEqualTo(billsBefore);
        assertThat(billCounter()).isEqualTo(counterBefore);
    }

    @Test
    void thePreviewAndTheSavedBillGiveIdenticalLinesAndTotals() {
        ItemResponse mrp = mrpItem();
        ItemResponse net = netRateItem();
        PartyResponse party = party("Same Figures Party", "200.00");
        List<BillLineRequest> lines = List.of(mrpLine(mrp.id(), 2), netLine(net.id(), 1));

        // a Cash Bill with the automatic round-off
        BillPreviewResponse cashPreview = billService.preview(
                new BillPreviewRequest(BillType.CASH, null, lines, null));
        BillResponse cashSaved = billService.create(
                new BillRequest(BillType.CASH, null, LocalDate.now(), lines, null));
        assertThat(cashSaved.lines()).hasSameSizeAs(cashPreview.lines());
        for (int i = 0; i < cashPreview.lines().size(); i++) {
            assertSameLine(cashSaved.lines().get(i), cashPreview.lines().get(i));
        }
        assertThat(cashSaved.netAmount()).isEqualByComparingTo(cashPreview.totals().netAmount());
        assertThat(cashSaved.roundOff()).isEqualByComparingTo(cashPreview.totals().roundOff());
        assertThat(cashSaved.grandTotal()).isEqualByComparingTo(cashPreview.totals().grandTotal());

        // a Party Bill with a manual round-off
        BigDecimal manual = new BigDecimal("0.60");
        BillPreviewResponse partyPreview = billService.preview(
                new BillPreviewRequest(BillType.PARTY, party.id(), lines, manual));
        BillResponse partySaved = billService.create(
                new BillRequest(BillType.PARTY, party.id(), LocalDate.now(), lines, manual));
        assertThat(partySaved.lines()).hasSameSizeAs(partyPreview.lines());
        for (int i = 0; i < partyPreview.lines().size(); i++) {
            assertSameLine(partySaved.lines().get(i), partyPreview.lines().get(i));
        }
        assertThat(partySaved.netAmount()).isEqualByComparingTo(partyPreview.totals().netAmount());
        assertThat(partySaved.roundOff()).isEqualByComparingTo(partyPreview.totals().roundOff());
        assertThat(partySaved.grandTotal()).isEqualByComparingTo(partyPreview.totals().grandTotal());
        assertThat(partySaved.previousBalance()).isEqualByComparingTo(partyPreview.previousBalance());
        assertThat(partySaved.totalDue()).isEqualByComparingTo(partyPreview.totalDue());
    }

    @Test
    void aDiscountOf101NamesTheLine() {
        ItemResponse item = mrpItem();

        assertThatThrownBy(() -> billService.preview(new BillPreviewRequest(BillType.CASH, null,
                List.of(new BillLineRequest(item.id(), 1, new BigDecimal("500.00"), new BigDecimal("101.00"), null)),
                null)))
                .isInstanceOf(FieldValidationException.class)
                .satisfies(e -> assertThat(((FieldValidationException) e).getErrors().get(0).field())
                        .isEqualTo("lines[0].discountPercent"));
    }

    @Test
    void anUnknownItemNamesItsLine() {
        ItemResponse item = mrpItem();

        assertThatThrownBy(() -> billService.preview(new BillPreviewRequest(BillType.CASH, null,
                List.of(mrpLine(item.id(), 1), mrpLine(999_999L, 1)), null)))
                .isInstanceOf(FieldValidationException.class)
                .satisfies(e -> assertThat(((FieldValidationException) e).getErrors().get(0).field())
                        .isEqualTo("lines[1].itemId"));
    }

    @Test
    void aDeletedPartyIsRefusedWithPartyInactive() {
        ItemResponse item = mrpItem();
        PartyResponse party = party("Gone Party", null);
        partyService.delete(party.id());

        assertThatThrownBy(() -> billService.preview(new BillPreviewRequest(BillType.PARTY, party.id(),
                List.of(mrpLine(item.id(), 1)), null)))
                .isInstanceOf(BusinessRuleException.class)
                .satisfies(e -> assertThat(((BusinessRuleException) e).getCode()).isEqualTo("PARTY_INACTIVE"));
    }

    @Test
    void aPartyBillWithoutAPartyNamesPartyId() {
        ItemResponse item = mrpItem();

        assertThatThrownBy(() -> billService.preview(new BillPreviewRequest(BillType.PARTY, null,
                List.of(mrpLine(item.id(), 1)), null)))
                .isInstanceOf(FieldValidationException.class)
                .satisfies(e -> assertThat(((FieldValidationException) e).getErrors().get(0).field())
                        .isEqualTo("partyId"));
    }
}
