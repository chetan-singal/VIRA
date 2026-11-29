package com.vira.bill;

import com.vira.common.FieldValidationException;
import com.vira.common.Money;
import com.vira.item.Item;
import com.vira.item.ItemRepository;
import com.vira.item.ItemType;
import com.vira.pricing.LinePrice;
import com.vira.pricing.PricingCalculator;

import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Prices the lines of a bill, totals them and picks the round-off. Save and Preview both
 * call this class, so the figures on screen are the figures that get saved. It reads Items
 * and writes nothing.
 */
@Component
public class BillCalculator {

    static final BigDecimal MAX_ROUND_OFF = new BigDecimal("9999.99");

    // Texts of Money.MAX_PRICE and Money.MAX_AMOUNT, written out so they do not depend on the locale.
    private static final String MAX_PRICE_TEXT = "99,999,999.99";
    private static final String MAX_AMOUNT_TEXT = "9,999,999,999.99";

    private static final String ITEM_OR_SAVED_LINE = "Send either itemId or keepLineNo";

    private final ItemRepository items;

    public BillCalculator(ItemRepository items) {
        this.items = items;
    }

    /** A bill whose lines all name an Item, such as a new bill. */
    public BillCalculation calculate(List<BillLineRequest> lines, BigDecimal manualRoundOff) {
        return calculate(List.of(), lines, manualRoundOff);
    }

    /**
     * savedLines are the lines the bill holds now (empty for a new bill). A line that sends
     * keepLineNo keeps the saved line with that number: it takes that line's item id, name, type and
     * unit, is priced with that type from the values sent, and the Item master is not read for it.
     * Any other line is priced from the Item master. Lines are numbered 1 to n in the order sent.
     */
    public BillCalculation calculate(List<SavedLine> savedLines, List<BillLineRequest> lines,
                                     BigDecimal manualRoundOff) {
        Map<Long, Item> itemsById = loadItems(lines);
        Map<Integer, SavedLine> savedByLineNo = new HashMap<>();
        for (SavedLine saved : savedLines) {
            savedByLineNo.put(saved.lineNo(), saved);
        }
        Set<Integer> keptLineNos = new HashSet<>();

        List<PricedLine> priced = new ArrayList<>();
        long totalQty = 0;
        BigDecimal totalMrp = BigDecimal.ZERO;
        BigDecimal totalDiscount = BigDecimal.ZERO;
        BigDecimal netAmount = BigDecimal.ZERO;

        for (int i = 0; i < lines.size(); i++) {
            BillLineRequest lineReq = lines.get(i);
            String at = "lines[" + i + "]";

            Long itemId;
            String itemName;
            String unit;
            ItemType type;
            if (lineReq.keepLineNo() != null) {
                SavedLine saved = keptLine(lineReq, savedLines.isEmpty(), savedByLineNo, keptLineNos, at);
                itemId = saved.itemId();
                itemName = saved.itemName();
                unit = saved.unit();
                type = saved.itemType();
            } else {
                if (lineReq.itemId() == null) {
                    throw new FieldValidationException(at + ".itemId", ITEM_OR_SAVED_LINE);
                }
                Item item = itemsById.get(lineReq.itemId());
                if (item == null) {
                    throw new FieldValidationException(at + ".itemId", "Item not found");
                }
                itemId = item.getId();
                itemName = item.getName();
                unit = item.getUnit();
                type = item.getItemType();
            }

            LinePrice price;
            try {
                price = PricingCalculator.priceLine(type, lineReq.mrp(), lineReq.discountPercent(), lineReq.netRate());
            } catch (FieldValidationException e) {
                var first = e.getErrors().get(0);
                throw new FieldValidationException(at + "." + first.field(), first.message());
            }
            checkPriceRange(type, lineReq, at);

            int qty = lineReq.qty();
            BigDecimal quantity = BigDecimal.valueOf(qty);
            BigDecimal amount = Money.round(price.rate().multiply(quantity));
            if (amount.compareTo(Money.MAX_AMOUNT) > 0) {
                throw new FieldValidationException(at + ".qty",
                        "The amount of this line may not exceed " + MAX_AMOUNT_TEXT);
            }

            if (type == ItemType.MRP) {
                totalMrp = totalMrp.add(price.mrp().multiply(quantity));
                totalDiscount = totalDiscount.add(price.mrp().subtract(price.rate()).multiply(quantity));
            }
            totalQty += qty;
            netAmount = netAmount.add(amount);

            priced.add(new PricedLine(itemId, itemName, unit, type,
                    price.mrp(), price.discountPercent(), price.rate(), qty, amount, i + 1));
        }

        netAmount = Money.round(netAmount);
        if (netAmount.compareTo(Money.MAX_AMOUNT) > 0) {
            throw new FieldValidationException("lines", "The Net Amount may not exceed " + MAX_AMOUNT_TEXT);
        }

        BigDecimal autoRoundOff = nearestRupeeRoundOff(netAmount);
        BigDecimal roundOff = manualRoundOff == null ? autoRoundOff : checkedManualRoundOff(manualRoundOff);
        BigDecimal grandTotal = Money.round(netAmount.add(roundOff));
        if (grandTotal.compareTo(Money.MAX_AMOUNT) > 0) {
            throw new FieldValidationException("lines", "The Grand Total may not exceed " + MAX_AMOUNT_TEXT);
        }

        BillTotals totals = new BillTotals(lines.size(), totalQty, Money.round(totalMrp),
                Money.round(totalDiscount), netAmount, autoRoundOff, roundOff, grandTotal);
        return new BillCalculation(priced, totals);
    }

    /** The saved line a keepLineNo points to, after the checks that decide whether it may be kept. */
    private static SavedLine keptLine(BillLineRequest lineReq, boolean noSavedLines,
                                      Map<Integer, SavedLine> savedByLineNo, Set<Integer> keptLineNos, String at) {
        if (lineReq.itemId() != null) {
            throw new FieldValidationException(at + ".itemId", ITEM_OR_SAVED_LINE);
        }
        if (noSavedLines) {
            throw new FieldValidationException(at + ".keepLineNo", "Only a saved bill has saved lines");
        }
        SavedLine saved = savedByLineNo.get(lineReq.keepLineNo());
        if (saved == null) {
            throw new FieldValidationException(at + ".keepLineNo", "Saved line not found");
        }
        if (!keptLineNos.add(saved.lineNo())) {
            throw new FieldValidationException(at + ".keepLineNo", "Saved line used twice");
        }
        return saved;
    }

    /** One query for every Item the bill names. */
    private Map<Long, Item> loadItems(List<BillLineRequest> lines) {
        List<Long> ids = lines.stream().map(BillLineRequest::itemId).filter(id -> id != null).distinct().toList();
        Map<Long, Item> byId = new HashMap<>();
        if (!ids.isEmpty()) {
            for (Item item : items.findAllById(ids)) {
                byId.put(item.getId(), item);
            }
        }
        return byId;
    }

    private static void checkPriceRange(ItemType type, BillLineRequest line, String at) {
        if (type == ItemType.MRP) {
            if (line.mrp().compareTo(Money.MAX_PRICE) > 0) {
                throw new FieldValidationException(at + ".mrp", "Must be at most " + MAX_PRICE_TEXT);
            }
        } else if (line.netRate().compareTo(Money.MAX_PRICE) > 0) {
            throw new FieldValidationException(at + ".netRate", "Must be at most " + MAX_PRICE_TEXT);
        }
    }

    private static BigDecimal checkedManualRoundOff(BigDecimal manual) {
        if (manual.stripTrailingZeros().scale() > Money.SCALE) {
            throw new FieldValidationException("roundOff", "At most 2 decimal places");
        }
        if (manual.abs().compareTo(MAX_ROUND_OFF) > 0) {
            throw new FieldValidationException("roundOff", "Must be between -9,999.99 and 9,999.99");
        }
        return Money.round(manual);
    }

    private static BigDecimal nearestRupeeRoundOff(BigDecimal netAmount) {
        BigDecimal nearestWhole = netAmount.setScale(0, Money.ROUNDING);
        return nearestWhole.subtract(netAmount).setScale(Money.SCALE, Money.ROUNDING);
    }
}
