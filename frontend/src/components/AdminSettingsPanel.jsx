import { useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";

export default function AdminSettingsPanel() {
  const { toast } = useApp();
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api("/admin/settings").then(setSettings).catch(() => {});
  }, []);

  const update = async (key, value) => {
    setSaving(true);
    try {
      await api("/admin/settings", { method: "PUT", body: { key, value } });
      setSettings((s) => ({ ...s, [key]: String(value) }));
      toast("Setting saved.");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <div className="card text-zinc-500">Loading settings…</div>;

  return (
    <section className="card flex flex-col gap-3">
      <h2 className="text-lg font-bold">📸 Photo uploads</h2>
      <label className="flex items-center gap-3 font-medium">
        <input
          type="checkbox"
          className="w-5 h-5"
          checked={settings.allow_photos === "1"}
          disabled={saving}
          onChange={(e) => update("allow_photos", e.target.checked ? "1" : "0")}
        />
        Allow photos on reviews
      </label>
      <label className="font-medium flex items-center gap-3">
        Max photos per review
        <select value={settings.max_photos} disabled={saving || settings.allow_photos !== "1"} onChange={(e) => update("max_photos", e.target.value)}>
          {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
            <option key={n} value={String(n)}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
