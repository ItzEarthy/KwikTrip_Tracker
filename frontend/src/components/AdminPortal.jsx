import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";
import AdminSettingsPanel from "./AdminSettingsPanel";
import Navbar from "./Navbar";

function UserCard({ u, isSelf, onChanged }) {
  const { toast } = useApp();
  const [form, setForm] = useState({ username: u.username, nickname: u.nickname || "", password: "" });
  const [saving, setSaving] = useState(false);
  const dirty = form.username !== u.username || form.nickname !== (u.nickname || "") || form.password;

  const call = async (fn, msg) => {
    setSaving(true);
    try {
      await fn();
      toast(msg);
      onChanged();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const save = (e) => {
    e.preventDefault();
    const body = {};
    if (form.username !== u.username) body.username = form.username.trim();
    if (form.nickname !== (u.nickname || "")) body.nickname = form.nickname;
    if (form.password) body.password = form.password;
    call(() => api(`/admin/users/${u.id}`, { method: "PUT", body }), `Saved ${form.username}.`);
    setForm((f) => ({ ...f, password: "" }));
  };

  return (
    <form onSubmit={save} className="card flex flex-col gap-2">
      <div className="flex justify-between items-center text-sm">
        <span className="font-semibold">
          #{u.id} {u.isAdmin && <span className="ml-1 text-xs bg-brand text-white rounded px-1.5 py-0.5">admin</span>}
          {isSelf && <span className="ml-1 text-xs text-zinc-500">(you)</span>}
        </span>
        <span className="text-zinc-500 text-xs">
          {u.totalVisits} check-ins · {u.reviews} reviews
        </span>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <label className="text-xs font-semibold">
          Username
          <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="w-full mt-0.5" />
        </label>
        <label className="text-xs font-semibold">
          Display name
          <input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} className="w-full mt-0.5" />
        </label>
      </div>
      <label className="text-xs font-semibold">
        Set new password <span className="font-normal text-zinc-500">(leave blank to keep)</span>
        <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full mt-0.5" />
      </label>
      <div className="flex flex-wrap gap-2 mt-1">
        <button type="submit" className="btn btn-sm" disabled={!dirty || saving}>
          Save
        </button>
        {!isSelf && (
          <>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={saving}
              onClick={() => call(() => api(`/admin/users/${u.id}`, { method: "PUT", body: { isAdmin: !u.isAdmin } }), u.isAdmin ? "Admin removed." : "Promoted to admin.")}
            >
              {u.isAdmin ? "Remove admin" : "Make admin"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={saving}
              onClick={() =>
                window.confirm(
                  `Permanently delete ${u.username}?\n\nThis also deletes their ${u.totalVisits} check-ins, ${u.reviews} reviews, photos and friendships. It can't be undone.`
                ) && call(() => api(`/admin/users/${u.id}`, { method: "DELETE" }), `Deleted ${u.username}.`)
              }
            >
              Delete user
            </button>
          </>
        )}
      </div>
    </form>
  );
}

export default function AdminPortal() {
  const { user } = useApp();
  const [users, setUsers] = useState([]);
  const load = useCallback(() => {
    api("/admin/users")
      .then(setUsers)
      .catch(() => {});
  }, []);
  useEffect(load, [load]);

  return (
    <div className="min-h-full">
      <Navbar title="Admin" />
      <div className="max-w-3xl mx-auto p-4 flex flex-col gap-4">
        <AdminSettingsPanel />
        <h2 className="text-xl font-bold">Users ({users.length})</h2>
        {users.map((u) => (
          <UserCard key={`${u.id}-${u.username}-${u.nickname}-${u.isAdmin}`} u={u} isSelf={u.id === user.id} onChanged={load} />
        ))}
      </div>
    </div>
  );
}
