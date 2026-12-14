import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import ConfirmDialog from '../components/ui/ConfirmDialog';

const LeaveGuardContext = createContext(null);

/**
 * A light warning before leaving a screen that has unsaved work (OD-6). A screen says it has some with
 * useLeaveGuard(dirty); the places that leave (the sidebar, Exit, Cancel) ask requestLeave(proceed), which calls
 * proceed at once when nothing is unsaved and otherwise asks first. The browser's Back button, F5 and closing the
 * window are not covered: HashRouter cannot block them.
 */
export function LeaveGuardProvider({ children }) {
  const dirty = useRef(false);
  const [waiting, setWaiting] = useState(null); // { proceed } while the question is open

  const setDirty = useCallback((value) => { dirty.current = value; }, []);
  const requestLeave = useCallback((proceed) => {
    if (!dirty.current) {
      proceed();
      return;
    }
    setWaiting({ proceed });
  }, []);
  const value = useMemo(() => ({ setDirty, requestLeave }), [setDirty, requestLeave]);

  return (
    <LeaveGuardContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={waiting !== null}
        title="Leave this bill?"
        tone="danger"
        confirmLabel="Leave"
        cancelLabel="Stay"
        onCancel={() => setWaiting(null)}
        onConfirm={() => {
          const { proceed } = waiting;
          setWaiting(null);
          proceed();
        }}
      >
        <p>The items you entered are not saved.</p>
      </ConfirmDialog>
    </LeaveGuardContext.Provider>
  );
}

/** A screen calls this with true while it holds unsaved work. It clears itself when the screen goes away. */
export function useLeaveGuard(dirty) {
  const guard = useContext(LeaveGuardContext);
  useEffect(() => {
    if (!guard) return undefined;
    guard.setDirty(dirty);
    return () => guard.setDirty(false);
  }, [guard, dirty]);
}

/** Returns requestLeave(proceed). Without a LeaveGuardProvider it proceeds at once. */
export function useLeaveRequest() {
  const guard = useContext(LeaveGuardContext);
  return useCallback((proceed) => {
    if (guard) guard.requestLeave(proceed);
    else proceed();
  }, [guard]);
}
