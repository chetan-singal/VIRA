import { useCallback, useRef } from 'react';
import { itemApi } from '../../api/endpoints';
import SearchSelect from '../form/SearchSelect';

/**
 * The item search box of the New Bill screen. It lists items by name with the unit beside each (P9-8) and
 * reports a pick as { id, name, unit, itemType }. The box shows no value, so it empties itself after every pick.
 */
export default function ItemSearch({ onPick, disabled = false }) {
  const found = useRef(new Map()); // the last results, so a pick can return the whole item

  const search = useCallback(async (q) => {
    const page = await itemApi.list({ q, size: 8, sort: 'name,asc' });
    found.current = new Map(page.content.map((item) => [item.id, item]));
    return page.content.map((item) => ({ id: item.id, label: item.name, detail: item.unit }));
  }, []);

  function choose(choice) {
    const item = found.current.get(choice.id);
    if (item) onPick({ id: item.id, name: item.name, unit: item.unit, itemType: item.itemType });
  }

  return (
    <SearchSelect
      id="bill-item-search"
      value={null}
      search={search}
      onChange={choose}
      disabled={disabled}
      placeholder="Search an item by name"
    />
  );
}
