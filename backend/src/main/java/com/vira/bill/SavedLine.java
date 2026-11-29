package com.vira.bill;

import com.vira.item.ItemType;

/**
 * The part of a saved bill line that a kept line reuses: its number, the Item it still points to
 * (null once the Item was deleted) and the name, type and unit it was saved with.
 */
public record SavedLine(int lineNo, Long itemId, String itemName, ItemType itemType, String unit) {
}
