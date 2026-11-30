package com.vira.ledger;

import com.vira.common.NotFoundException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NumberSequenceService {

    public static final String BILL = "BILL";
    public static final String VOUCHER = "VOUCHER";
    public static final String SUPPLIER_PAYMENT = "SUPPLIER_PAYMENT";

    private final NumberSequenceRepository repo;

    public NumberSequenceService(NumberSequenceRepository repo) {
        this.repo = repo;
    }

    @Transactional
    public int nextValue(String sequenceName) {
        NumberSequence seq = repo.lockForUpdate(sequenceName)
                .orElseThrow(() -> new NotFoundException("Unknown sequence: " + sequenceName));
        int issued = seq.getNextValue();
        seq.setNextValue(issued + 1);
        return issued; // D3 — issue, then increment
    }

    /**
     * The number nextValue will issue next, read with no lock and no increment. Reading is not a
     * reservation: another save may take the number first.
     */
    @Transactional(readOnly = true)
    public int peekValue(String sequenceName) {
        return repo.findById(sequenceName)
                .orElseThrow(() -> new NotFoundException("Unknown sequence: " + sequenceName))
                .getNextValue();
    }

    /** First-run setup only: sets the next number to issue (D8). */
    @Transactional
    public void seed(String sequenceName, int nextValue) {
        NumberSequence seq = repo.lockForUpdate(sequenceName)
                .orElseThrow(() -> new NotFoundException("Unknown sequence: " + sequenceName));
        seq.setNextValue(nextValue);
    }
}