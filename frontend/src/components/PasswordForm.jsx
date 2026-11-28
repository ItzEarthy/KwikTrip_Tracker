import { useState } from "react";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";

export default function PasswordForm({ onDone }) {
  const { toast } = useApp();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const update = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.next.length < 6) return setError("New password must be at least 6 characters.");
    if (form.next !== form.confirm) return setError("New passwords don't match.");
    setSaving(true);
    try {
      await api("/me/password", { method: "POST", body: { currentPassword: form.current, newPassword: form.next } });
      toast("Password changed. Other devices have been signed out.");
      setForm({ current: "", next: "", confirm: "" });
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <input type="password" name="current" placeholder="Current password" autoComplete="current-password" required value={form.current} onChange={update} />
      <input type="password" name="next" placeholder="New password" autoComplete="new-password" required value={form.next} onChange={update} />
      <input type="password" name="confirm" placeholder="Confirm new password" autoComplete="new-password" required value={form.confirm} onChange={update} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="submit" className="btn" disabled={saving}>
        {saving ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
