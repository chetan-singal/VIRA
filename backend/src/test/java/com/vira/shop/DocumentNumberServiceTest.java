package com.vira.shop;

import com.vira.bill.BillLineRequest;
import com.vira.bill.BillRequest;
import com.vira.bill.BillResponse;
import com.vira.bill.BillService;
import com.vira.bill.BillType;
import com.vira.item.ItemRequest;
import com.vira.item.ItemService;
import com.vira.item.ItemType;
import com.vira.party.PartyRequest;
import com.vira.party.PartyService;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class DocumentNumberServiceTest {

    @Autowired private DocumentNumberService documentNumbers;
    @Autowired private ShopProfileService shopProfileService;
    @Autowired private BillService billService;
    @Autowired private ItemService itemService;
    @Autowired private PartyService partyService;

    private Long itemId;

    /** Cash prefix C-, Party prefix P-, and 1001 as the first bill number. */
    @BeforeEach
    void setUpShopAndItem() {
        shopProfileService.setup(new ShopProfileRequest("Chirag Auto Parts", null, null, null, null, null, null,
                null, null, "C-", "P-", "PV-", "SP-", 1001, new BigDecimal("0.00"), LocalDate.of(2026, 4, 1),
                true, true, true, true, true, true, null, null));
        itemId = itemService.create(new ItemRequest("Number Pad", "Pcs", null, null, ItemType.MRP,
                new BigDecimal("500.00"), new BigDecimal("10.00"), null)).id();
    }

    private List<BillLineRequest> oneLine() {
        return List.of(new BillLineRequest(itemId, 1, new BigDecimal("500.00"), new BigDecimal("10.00"), null));
    }

    private BillResponse cashBill() {
        return billService.create(new BillRequest(BillType.CASH, null, LocalDate.now(), oneLine(), null));
    }

    private BillResponse partyBill() {
        Long partyId = partyService.create(
                new PartyRequest("Number Party", null, null, null, null, null, null)).id();
        return billService.create(new BillRequest(BillType.PARTY, partyId, LocalDate.now(), oneLine(), null));
    }

    @Test
    void theCashAndPartyReadsUseTheirOwnPrefixAndShareOneCounter() {
        assertThat(documentNumbers.peekCashBillNo()).isEqualTo("C-1001");
        assertThat(documentNumbers.peekPartyBillNo()).isEqualTo("P-1001");

        cashBill();

        assertThat(documentNumbers.peekCashBillNo()).isEqualTo("C-1002");
        assertThat(documentNumbers.peekPartyBillNo()).isEqualTo("P-1002");
    }

    @Test
    void theNumberReadIsTheNumberTheNextSavedBillGets() {
        String cashRead = documentNumbers.peekCashBillNo();
        assertThat(documentNumbers.peekCashBillNo()).isEqualTo(cashRead);
        assertThat(cashBill().billNo()).isEqualTo(cashRead);

        String partyRead = documentNumbers.peekPartyBillNo();
        assertThat(partyBill().billNo()).isEqualTo(partyRead);
    }

    @Test
    void afterABillIsDeletedTheNextReadDoesNotGoBack() {
        BillResponse bill = cashBill();
        assertThat(bill.billNo()).isEqualTo("C-1001");
        assertThat(documentNumbers.peekCashBillNo()).isEqualTo("C-1002");

        billService.delete(bill.id());

        assertThat(documentNumbers.peekCashBillNo()).isEqualTo("C-1002");
        assertThat(cashBill().billNo()).isEqualTo("C-1002");
    }
}
