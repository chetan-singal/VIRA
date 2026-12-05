import { bikeApi, categoryApi } from '../../api/endpoints';
import { useApi } from '../../hooks/useApi';
import ItemForm from '../items/ItemForm';
import { ErrorPanel, LoadingRow } from '../ui/Feedback';
import Modal from '../ui/Modal';

/**
 * Add New Item without leaving the bill (P9-17): the Items screen's form in a dialog. onSaved receives the
 * saved item, which the bill then quotes and adds as a line; Cancel and Esc close the dialog and add nothing.
 */
export default function AddItemDialog({ onSaved, onClose }) {
  const categories = useApi((signal) => categoryApi.list({ signal }), []);
  const bikes = useApi((signal) => bikeApi.list({ signal }), []);
  const error = categories.error || bikes.error;
  const ready = categories.data !== null && bikes.data !== null;

  return (
    <Modal open size="lg" title="Add New Item" onClose={onClose}>
      {error ? (
        <ErrorPanel error={error} onRetry={() => { categories.reload(); bikes.reload(); }} />
      ) : !ready ? (
        <LoadingRow label="Loading categories and bikes…" />
      ) : (
        <ItemForm
          item={null}
          categories={categories.data}
          bikes={bikes.data}
          onCategoryCreated={categories.reload}
          onBikeCreated={bikes.reload}
          onSaved={onSaved}
          onCancel={onClose}
        />
      )}
    </Modal>
  );
}
