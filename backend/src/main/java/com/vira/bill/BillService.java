package com.vira.bill;

import com.vira.common.BusinessRuleException;
import com.vira.common.FieldValidationException;
import com.vira.common.Money;
import com.vira.common.NotFoundException;
import com.vira.common.RecordActions;
import com.vira.ledger.LedgerService;
import com.vira.ledger.NumberSequenceService;
import com.vira.shop.DocumentNumberService;
import com.vira.party.Party;
import com.vira.party.PartyService;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Service
public class BillService {

    private final BillRepository bills;
    private final BillCalculator calculator;
    private final PartyService partyService;
    private final LedgerService ledger;
    private final DocumentNumberService documentNumbers;

    public BillService(BillRepository bills, BillCalculator calculator, PartyService partyService,
                        LedgerService ledger, DocumentNumberService documentNumbers) {
        this.bills = bills;
        this.calculator = calculator;
        this.partyService = partyService;
        this.ledger = ledger;
        this.documentNumbers = documentNumbers;
    }

    @Transactional(readOnly = true)
    public BillResponse get(Long id) {
        Bill bill = find(id);
        return toResponse(bill, partyDeleted(bill));
    }

    @Transactional
    public BillResponse create(BillRequest r) {
        if (r.billType() == BillType.PARTY && r.partyId() == null) {
            throw new FieldValidationException("partyId", "Required for a Party Bill");
        }
        Party party = r.billType() == BillType.PARTY ? partyService.loadActive(r.partyId()) : null;

        Bill bill = new Bill();
        bill.setBillType(r.billType());
        bill.setBillDate(r.billDate());
        bill.setPartyId(party == null ? null : party.getId());
        bill.setPartyNameSnapshot(party == null ? null : party.getName());

        BillCalculation calculation = calculator.calculate(r.lines(), r.roundOff());
        applyLines(bill, calculation);
        BigDecimal grandTotal = calculation.totals().grandTotal();

        bill.setNetAmount(calculation.totals().netAmount());
        bill.setRoundOff(calculation.totals().roundOff());
        bill.setGrandTotal(grandTotal);

        bill.setBillNo(r.billType() == BillType.CASH
                ? documentNumbers.nextCashBillNo() : documentNumbers.nextPartyBillNo());
        Bill saved = bills.save(bill);

        if (r.billType() == BillType.CASH) {
            ledger.adjustCash(grandTotal);
            saved.setPreviousBalance(null);
        } else {
            BigDecimal updated = ledger.adjustPartyBalance(party.getId(), grandTotal);
            saved.setPreviousBalance(updated.subtract(grandTotal));
        }

        return toResponse(saved, false);
    }

    /**
     * What Save would store and show, without writing anything: no bill, number, ledger or pricing change.
     * With a billId it previews an edit of that bill and follows the edit rules (a deleted bill or an
     * inactive Party is refused); its saved lines can be kept and its own effect on the Party is left out
     * of the previous balance.
     */
    @Transactional(readOnly = true)
    public BillPreviewResponse preview(BillPreviewRequest r) {
        Bill existing = r.billId() == null ? null : loadEditable(r.billId());
        if (r.billType() == BillType.PARTY && r.partyId() == null) {
            throw new FieldValidationException("partyId", "Required for a Party Bill");
        }
        Party party = r.billType() == BillType.PARTY ? partyService.loadActive(r.partyId()) : null;

        BillCalculation calculation = calculator.calculate(savedLinesOf(existing), r.lines(), r.roundOff());
        List<BillLineResponse> lines = calculation.lines().stream().map(BillService::toLineResponse).toList();

        BigDecimal previous = party == null ? null : balanceBeforeThisBill(party, existing);
        BigDecimal totalDue = previous == null ? null : Money.round(previous.add(calculation.totals().grandTotal()));
        return new BillPreviewResponse(lines, calculation.totals(), previous, totalDue);
    }

    /** The number the next bill of this type will get. Read only: nothing is issued or reserved. */
    @Transactional(readOnly = true)
    public BillNumberPreview nextNumber(BillType billType) {
        return new BillNumberPreview(billType == BillType.CASH
                ? documentNumbers.peekCashBillNo() : documentNumbers.peekPartyBillNo());
    }

    private void applyLines(Bill bill, BillCalculation calculation) {
        bill.getItems().clear(); // no-op on create (already empty); on edit, orphanRemoval drops the old lines
        for (PricedLine priced : calculation.lines()) {
            BillItem line = new BillItem();
            line.setItemId(priced.itemId());
            line.setItemNameSnapshot(priced.itemName());
            line.setItemTypeSnapshot(priced.itemType());
            line.setUnitSnapshot(priced.unit());
            line.setMrpSnapshot(priced.mrp());
            line.setDiscountPercentSnapshot(priced.discountPercent());
            line.setRateSnapshot(priced.rate());
            line.setQty(priced.qty());
            line.setAmount(priced.amount());
            line.setLineNo(priced.lineNo());
            bill.addItem(line);
        }
    }

    @Transactional
    public BillResponse edit(Long id, BillRequest r) {
        Bill bill = loadEditable(id);
        if (r.billType() == BillType.PARTY && r.partyId() == null) {
            throw new FieldValidationException("partyId", "Required for a Party Bill");
        }

        BigDecimal oldGrandTotal = bill.getGrandTotal();
        if (bill.getBillType() == BillType.CASH) {
            ledger.adjustCash(oldGrandTotal.negate());
        } else {
            ledger.adjustPartyBalance(bill.getPartyId(), oldGrandTotal.negate());
        }

        Party newParty = r.billType() == BillType.PARTY ? partyService.loadActive(r.partyId()) : null;
        bill.setBillType(r.billType());
        bill.setBillDate(r.billDate());
        bill.setPartyId(newParty == null ? null : newParty.getId());
        bill.setPartyNameSnapshot(newParty == null ? null : newParty.getName());

        // the saved lines are read before applyLines replaces them
        BillCalculation calculation = calculator.calculate(savedLinesOf(bill), r.lines(), r.roundOff());
        applyLines(bill, calculation);
        BigDecimal grandTotal = calculation.totals().grandTotal();

        bill.setNetAmount(calculation.totals().netAmount());
        bill.setRoundOff(calculation.totals().roundOff());
        bill.setGrandTotal(grandTotal);
        bill.setEdited(true);
        bill.setLastEditedAt(LocalDateTime.now());

        Bill saved = bills.save(bill);

        if (r.billType() == BillType.CASH) {
            ledger.adjustCash(grandTotal);
            saved.setPreviousBalance(null);
        } else {
            BigDecimal updated = ledger.adjustPartyBalance(newParty.getId(), grandTotal);
            saved.setPreviousBalance(updated.subtract(grandTotal));
        }

        return toResponse(saved, false);
    }

    @Transactional
    public void delete(Long id) {
        Bill bill = find(id);
        if (bill.isDeleted()) {
            throw new BusinessRuleException("BILL_ALREADY_DELETED", "This bill is already deleted.");
        }
        if (bill.getBillType() == BillType.PARTY) {
            partyService.loadActive(bill.getPartyId());
        }
        if (bill.getBillType() == BillType.CASH) {
            ledger.adjustCash(bill.getGrandTotal().negate());
        } else {
            ledger.adjustPartyBalance(bill.getPartyId(), bill.getGrandTotal().negate());
        }
        bill.setDeleted(true);
        bill.setDeletedAt(LocalDateTime.now());
    }

    @Transactional
    public BillResponse restore(Long id) {
        Bill bill = find(id);
        if (!bill.isDeleted()) {
            throw new BusinessRuleException("BILL_NOT_DELETED", "This bill is not deleted.");
        }
        if (bill.getBillType() == BillType.PARTY && partyService.loadAny(bill.getPartyId()).isDeleted()) {
            throw new BusinessRuleException("RESTORE_BLOCKED_PARTY_DELETED",
                    "This bill's party is deleted. Restore the party first.");
        }

        BigDecimal grandTotal = bill.getGrandTotal();
        if (bill.getBillType() == BillType.CASH) {
            ledger.adjustCash(grandTotal);
        } else {
            BigDecimal updated = ledger.adjustPartyBalance(bill.getPartyId(), grandTotal);
            bill.setPreviousBalance(updated.subtract(grandTotal));
        }
        bill.setDeleted(false);
        bill.setDeletedAt(null);
        return toResponse(bill, false);
    }

    Bill find(Long id) {
        return bills.findById(id).orElseThrow(() -> new NotFoundException("Bill " + id + " not found"));
    }

    /** The bill an edit works on: it must exist, must not be deleted, and its Party (if any) must be active. */
    private Bill loadEditable(Long id) {
        Bill bill = find(id);
        if (bill.isDeleted()) {
            throw new BusinessRuleException("BILL_DELETED", "This bill is deleted. Restore it first.");
        }
        if (bill.getBillType() == BillType.PARTY) {
            partyService.loadActive(bill.getPartyId());
        }
        return bill;
    }

    /** The lines the bill holds now, as a kept line sees them. Empty for a new bill (null). */
    private static List<SavedLine> savedLinesOf(Bill bill) {
        if (bill == null) {
            return List.of();
        }
        return bill.getItems().stream()
                .map(i -> new SavedLine(i.getLineNo(), i.getItemId(), i.getItemNameSnapshot(),
                        i.getItemTypeSnapshot(), i.getUnitSnapshot()))
                .toList();
    }

    /**
     * The Party's balance as Save will see it. Save first takes the bill's old effect back out, so when
     * the same Party stays on a saved Party Bill that effect is left out here too.
     */
    private static BigDecimal balanceBeforeThisBill(Party party, Bill existing) {
        BigDecimal balance = party.getCurrentBalance();
        boolean sameParty = existing != null && existing.getBillType() == BillType.PARTY
                && party.getId().equals(existing.getPartyId());
        return sameParty ? Money.round(balance.subtract(existing.getGrandTotal())) : balance;
    }

    private boolean partyDeleted(Bill b) {
        return b.getBillType() == BillType.PARTY && b.getPartyId() != null
                && partyService.loadAny(b.getPartyId()).isDeleted();
    }

    private static BillLineResponse toLineResponse(PricedLine p) {
        return new BillLineResponse(p.itemId(), p.itemName(), p.unit(), p.itemType(), p.mrp(),
                p.discountPercent(), p.rate(), p.qty(), p.amount(), p.lineNo());
    }

    private BillResponse toResponse(Bill b, boolean partyDeleted) {
        List<BillLineResponse> lines = b.getItems().stream()
                .map(i -> new BillLineResponse(i.getItemId(), i.getItemNameSnapshot(), i.getUnitSnapshot(),
                        i.getItemTypeSnapshot(), i.getMrpSnapshot(), i.getDiscountPercentSnapshot(),
                        i.getRateSnapshot(), i.getQty(), i.getAmount(), i.getLineNo()))
                .toList();
        BigDecimal previous = b.getPreviousBalance();
        BigDecimal totalDue = previous == null ? null : Money.round(previous.add(b.getGrandTotal()));
        return new BillResponse(b.getId(), b.getBillNo(), b.getBillType(), b.getPartyId(),
                b.getPartyNameSnapshot(), b.getBillDate(), lines,
                b.getNetAmount(), b.getRoundOff(), b.getGrandTotal(), previous, totalDue,
                b.isEdited(), b.getLastEditedAt(), b.isDeleted(), b.getDeletedAt(),
                RecordActions.of(b.isDeleted(), partyDeleted, "party"));
    }
}