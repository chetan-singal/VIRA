import SearchSelect from '../form/SearchSelect';
import { lookupParties } from '../records/recordTypes';

/** Type-ahead for the Party of a Party Bill. Deleted parties are not listed. value is { id, label } or null. */
export default function PartyPicker({ value, onChange, disabled = false, invalid = false, id = 'bill-party' }) {
  return (
    <SearchSelect
      id={id}
      value={value}
      search={lookupParties}
      onChange={onChange}
      disabled={disabled}
      invalid={invalid}
      placeholder="Search a party by name"
    />
  );
}
