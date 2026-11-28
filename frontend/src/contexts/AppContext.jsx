import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const toast = useCallback((message, type = "success") => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === "error" ? 5000 : 3000);
  }, []);

  useEffect(() => {
    api("/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
    // Clean up keys from the old localStorage-based login.
    ["userId", "nickname", "mode", "selectedUserId", "focusStoreNumber"].forEach((k) => localStorage.removeItem(k));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener("kt:unauthorized", onUnauthorized);
    return () => window.removeEventListener("kt:unauthorized", onUnauthorized);
  }, []);

  const logout = useCallback(async () => {
    await api("/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setHistoryOpen(false);
  }, []);

  const value = useMemo(
    () => ({
      user,
      setUser,
      checking,
      logout,
      toast,
      historyOpen,
      openHistory: () => setHistoryOpen(true),
      closeHistory: () => setHistoryOpen(false),
    }),
    [user, checking, logout, toast, historyOpen]
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[10000] flex flex-col gap-2 w-[min(92vw,420px)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`px-4 py-3 rounded-lg shadow-lg text-white font-semibold text-sm ${
              t.type === "error" ? "bg-red-600" : t.type === "info" ? "bg-zinc-800" : "bg-emerald-600"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
