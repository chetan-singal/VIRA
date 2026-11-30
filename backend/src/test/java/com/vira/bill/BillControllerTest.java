package com.vira.bill;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BillLineRequest and BillPreviewRequest each have two constructors. These tests send raw JSON
 * and check what reaches the service, which proves Jackson uses the full constructor. The
 * next-number tests check the answer and the error shape of GET /api/bills/next-number.
 */
@WebMvcTest(BillController.class)
class BillControllerTest {

    @Autowired private MockMvc mockMvc;
    @MockitoBean private BillService billService;

    @Test
    void aJsonLineWithOnlyAnItemIdReachesTheServiceAsSent() throws Exception {
        mockMvc.perform(post("/api/bills")
                        .contentType("application/json")
                        .content("""
                                { "billType": "CASH", "billDate": "2026-11-28", "roundOff": null,
                                  "lines": [ { "itemId": 5, "qty": 2, "mrp": 500.00, "discountPercent": 10.00 } ] }
                                """))
                .andExpect(status().isCreated());

        ArgumentCaptor<BillRequest> sent = ArgumentCaptor.forClass(BillRequest.class);
        verify(billService).create(sent.capture());
        BillLineRequest line = sent.getValue().lines().get(0);
        assertThat(line.itemId()).isEqualTo(5L);
        assertThat(line.keepLineNo()).isNull();
        assertThat(line.qty()).isEqualTo(2);
        assertThat(line.mrp()).isEqualByComparingTo("500.00");
    }

    @Test
    void aJsonLineWithOnlyAKeepLineNoReachesTheServiceAsSent() throws Exception {
        mockMvc.perform(put("/api/bills/7")
                        .contentType("application/json")
                        .content("""
                                { "billType": "CASH", "billDate": "2026-11-28",
                                  "lines": [ { "keepLineNo": 1, "qty": 3, "mrp": 500.00, "discountPercent": 10.00 } ] }
                                """))
                .andExpect(status().isOk());

        ArgumentCaptor<BillRequest> sent = ArgumentCaptor.forClass(BillRequest.class);
        verify(billService).edit(eq(7L), sent.capture());
        BillLineRequest line = sent.getValue().lines().get(0);
        assertThat(line.itemId()).isNull();
        assertThat(line.keepLineNo()).isEqualTo(1);
        assertThat(line.qty()).isEqualTo(3);
    }

    @Test
    void aJsonPreviewWithABillIdReachesTheServiceAsSent() throws Exception {
        mockMvc.perform(post("/api/bills/preview")
                        .contentType("application/json")
                        .content("""
                                { "billId": 7, "billType": "PARTY", "partyId": 3, "roundOff": 0.60,
                                  "lines": [ { "keepLineNo": 1, "qty": 2, "mrp": 500.00, "discountPercent": 10.00 } ] }
                                """))
                .andExpect(status().isOk());

        ArgumentCaptor<BillPreviewRequest> sent = ArgumentCaptor.forClass(BillPreviewRequest.class);
        verify(billService).preview(sent.capture());
        BillPreviewRequest request = sent.getValue();
        assertThat(request.billId()).isEqualTo(7L);
        assertThat(request.billType()).isEqualTo(BillType.PARTY);
        assertThat(request.partyId()).isEqualTo(3L);
        assertThat(request.roundOff()).isEqualByComparingTo("0.60");
        assertThat(request.lines().get(0).keepLineNo()).isEqualTo(1);
    }

    @Test
    void nextNumberAnswersWithTheBillNo() throws Exception {
        when(billService.nextNumber(BillType.CASH)).thenReturn(new BillNumberPreview("C-1001"));

        mockMvc.perform(get("/api/bills/next-number").param("billType", "CASH"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.billNo").value("C-1001"));

        verify(billService).nextNumber(BillType.CASH);
    }

    @Test
    void aMissingBillTypeAnswersMalformedRequest() throws Exception {
        mockMvc.perform(get("/api/bills/next-number"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));

        verifyNoInteractions(billService);
    }

    @Test
    void anUnknownBillTypeAnswersMalformedRequest() throws Exception {
        mockMvc.perform(get("/api/bills/next-number").param("billType", "XYZ"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));

        verifyNoInteractions(billService);
    }
}
