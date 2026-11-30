package com.vira.shop;

import com.vira.ledger.NumberSequenceService;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.function.Function;

/** Issues document numbers as prefix + number (D9). No profile or a blank prefix gives the bare number. */
@Service
public class DocumentNumberService {

    private final NumberSequenceService numbers;
    private final ShopProfileRepository profiles;

    public DocumentNumberService(NumberSequenceService numbers, ShopProfileRepository profiles) {
        this.numbers = numbers;
        this.profiles = profiles;
    }

    @Transactional
    public String nextCashBillNo() {
        return prefixed(ShopProfile::getCashBillPrefix, NumberSequenceService.BILL);
    }

    @Transactional
    public String nextPartyBillNo() {
        return prefixed(ShopProfile::getPartyBillPrefix, NumberSequenceService.BILL);
    }

    /** The number the next Cash Bill will get, without issuing it. Reading is not a reservation. */
    @Transactional(readOnly = true)
    public String peekCashBillNo() {
        return peeked(ShopProfile::getCashBillPrefix, NumberSequenceService.BILL);
    }

    /** The number the next Party Bill will get, without issuing it. Reading is not a reservation. */
    @Transactional(readOnly = true)
    public String peekPartyBillNo() {
        return peeked(ShopProfile::getPartyBillPrefix, NumberSequenceService.BILL);
    }

    @Transactional
    public String nextVoucherNo() {
        return prefixed(ShopProfile::getVoucherPrefix, NumberSequenceService.VOUCHER);
    }

    @Transactional
    public String nextSupplierPaymentNo() {
        return prefixed(ShopProfile::getSupplierPaymentPrefix, NumberSequenceService.SUPPLIER_PAYMENT);
    }

    private String prefixed(Function<ShopProfile, String> prefixOf, String sequence) {
        return prefix(prefixOf) + numbers.nextValue(sequence);
    }

    private String peeked(Function<ShopProfile, String> prefixOf, String sequence) {
        return prefix(prefixOf) + numbers.peekValue(sequence);
    }

    private String prefix(Function<ShopProfile, String> prefixOf) {
        return profiles.findById(1L).map(prefixOf).orElse("");
    }
}