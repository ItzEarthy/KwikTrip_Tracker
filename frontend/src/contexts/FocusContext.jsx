import { createContext, useCallback, useContext, useMemo, useState } from "react";

// "Bring me to" requests: any page can ask the map to center on a store.
const FocusContext = createContext({ focus: null, requestFocus: () => {}, clearFocus: () => {} });

export function FocusProvider({ children }) {
  const [focus, setFocus] = useState(null);
  const requestFocus = useCallback((storeNumber) => {
    if (storeNumber) setFocus({ storeNumber: String(storeNumber), at: Date.now() });
  }, []);
  const clearFocus = useCallback(() => setFocus(null), []);
  const value = useMemo(() => ({ focus, requestFocus, clearFocus }), [focus, requestFocus, clearFocus]);
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useFocus() {
  return useContext(FocusContext);
}
