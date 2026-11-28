import { useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";
import { autoLocateEnabled, setAutoLocate } from "../hooks/useGeolocation";
import Navbar from "./Navbar";
import PasswordForm from "./PasswordForm";

export default function UserProfile() {
  const { user, setUser, toast, logout } = useApp();
  const [nickname, setNickname] = useState(user.nickname || "");
  const [autoLocate, setAutoLocateState] = useState(autoLocateEnabled());
  const [history, setHistory] = useState(null);

  useEffect(() => {
    api("/me/location-history")
      .then((r) => setHistory(r.count))
      .catch(() => {});
  }, []);

  const saveNickname = async (e) => {
    e.preventDefault();
    try {
      const updated = await api("/me", { method: "PUT", body: { nickname } });
      setUser({ ...user, nickname: updated.nickname });
      toast("Display name updated.");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const toggleAutoLocate = (on) => {
    setAutoLocate(on);
    setAutoLocateState(on);
    toast(on ? "The map will find you when it opens." : "The map won't use your location unless you tap Locate me.", "info");
  };

  const clearHistory = async () => {
    if (!window.confirm(`Permanently delete ${history} stored location point(s)? This can't be undone.`)) return;
    try {
      const r = await api("/me/location-history", { method: "DELETE" });
      setHistory(0);
      toast(`Deleted ${r.deleted} location point(s).`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="min-h-full">
      <Navbar title="Profile & settings" />
      <div className="max-w-md mx-auto p-4 flex flex-col gap-4">
        <section className="card">
          <h2 className="text-lg font-bold mb-1">Your profile</h2>
          <p className="text-sm text-zinc-500 mb-3">
            Signed in as <strong>{user.username}</strong>
          </p>
          <form onSubmit={saveNickname} className="flex flex-col gap-2">
            <label className="text-sm font-medium">
              Display name
              <input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={40} required className="w-full mt-1" />
            </label>
            <button className="btn" disabled={!nickname.trim() || nickname === user.nickname}>
              Save display name
            </button>
          </form>
        </section>

        <section className="card">
          <h2 className="text-lg font-bold mb-1">📍 Location</h2>
          <p className="text-sm text-zinc-600 mb-3">
            Your location is only used on this device to center the map on you. It is never sent to the server or shared with anyone.
          </p>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" className="w-5 h-5" checked={autoLocate} onChange={(e) => toggleAutoLocate(e.target.checked)} />
            Find me when the map opens
          </label>
          {history > 0 && (
            <div className="mt-4 p-3 rounded-lg bg-amber-50 text-amber-900 text-sm">
              An older version of the app stored <strong>{history}</strong> location point(s) for your account on the server.
              <button className="btn btn-sm mt-2 w-full" onClick={clearHistory}>
                Delete my stored location history
              </button>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="text-lg font-bold mb-3">🔒 Change password</h2>
          <PasswordForm />
        </section>

        <button className="btn btn-ghost" onClick={logout}>
          Log out
        </button>
      </div>
    </div>
  );
}
