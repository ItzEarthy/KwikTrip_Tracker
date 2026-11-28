import { useEffect, useMemo, useState } from "react";
import { api, photoUrl } from "../api";

export const RATING_CATEGORIES = [
  ["overall", "⭐ Overall"],
  ["clean", "🧼 Cleanliness"],
  ["staff", "👥 Staff"],
  ["hotspot", "☕ Hot Spot"],
  ["bathroom", "🚻 Bathroom"],
  ["vibe", "✨ Vibe"],
];

function StarRating({ label, value, onChange, disabled }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            disabled={disabled}
            onClick={() => onChange(value === star ? 0 : star)}
            onMouseEnter={() => setHover(star)}
            className="text-2xl px-0.5 leading-none"
            style={{ color: star <= (hover || value) ? "#facc15" : "#d4d4d8" }}
            aria-label={`${label} ${star} star${star > 1 ? "s" : ""}`}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ReviewForm({ visitId, existingReview, onSuccess, onCancel, skipLabel = "Cancel" }) {
  const [ratings, setRatings] = useState(() =>
    Object.fromEntries(RATING_CATEGORIES.map(([k]) => [k, existingReview?.ratings?.[k] || 0]))
  );
  const [comment, setComment] = useState(existingReview?.comment || "");
  const [keptPhotos, setKeptPhotos] = useState(existingReview?.photos || []);
  const [removedIds, setRemovedIds] = useState([]);
  const [newFiles, setNewFiles] = useState([]);
  const [settings, setSettings] = useState({ max_photos: 3, allow_photos: true });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/settings").then(setSettings).catch(() => {});
  }, []);

  const previews = useMemo(() => newFiles.map((f) => URL.createObjectURL(f)), [newFiles]);
  useEffect(() => () => previews.forEach(URL.revokeObjectURL), [previews]);

  const slotsLeft = settings.max_photos - keptPhotos.length - newFiles.length;

  const addFiles = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length > slotsLeft) setError(`You can add up to ${settings.max_photos} photos per review.`);
    else setError("");
    setNewFiles((prev) => [...prev, ...files.slice(0, Math.max(0, slotsLeft))]);
  };

  const removeExisting = (photo) => {
    setKeptPhotos((p) => p.filter((x) => x.id !== photo.id));
    setRemovedIds((ids) => [...ids, photo.id]);
  };

  const canSubmit =
    Object.values(ratings).some((r) => r > 0) || comment.trim() || newFiles.length > 0 || removedIds.length > 0 || existingReview;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const fd = new FormData();
    fd.append("comment", comment);
    for (const [k] of RATING_CATEGORIES) {
      fd.append(`rating${k[0].toUpperCase()}${k.slice(1)}`, ratings[k] > 0 ? String(ratings[k]) : "");
    }
    if (removedIds.length) fd.append("removePhotoIds", removedIds.join(","));
    newFiles.forEach((f) => fd.append("photos", f));
    try {
      const result = await api(`/visits/${visitId}/review`, { method: "POST", form: fd });
      onSuccess?.(result);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        {RATING_CATEGORIES.map(([key, label]) => (
          <StarRating
            key={key}
            label={label}
            value={ratings[key]}
            disabled={saving}
            onChange={(v) => setRatings((r) => ({ ...r, [key]: v }))}
          />
        ))}
        <p className="text-xs text-zinc-500">Ratings are public. Tap a star again to clear it.</p>
      </div>

      <label className="text-sm font-medium">
        💬 Comment <span className="text-zinc-400 font-normal">(friends only)</span>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          disabled={saving}
          maxLength={2000}
          rows={3}
          placeholder="How was it?"
          className="w-full mt-1 resize-none"
        />
      </label>

      {settings.allow_photos && (
        <div>
          <div className="text-sm font-medium mb-1">
            📷 Photos <span className="text-zinc-400 font-normal">(friends only, up to {settings.max_photos})</span>
          </div>
          <div className="flex gap-2 flex-wrap">
            {keptPhotos.map((p) => (
              <Thumb key={`e${p.id}`} src={photoUrl(p.filePath)} onRemove={() => removeExisting(p)} disabled={saving} />
            ))}
            {previews.map((src, i) => (
              <Thumb key={src} src={src} onRemove={() => setNewFiles((f) => f.filter((_, j) => j !== i))} disabled={saving} />
            ))}
            {slotsLeft > 0 && (
              <label className="w-20 h-20 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-3xl text-zinc-400 cursor-pointer hover:bg-zinc-50">
                +
                <input type="file" accept="image/*" multiple onChange={addFiles} disabled={saving} className="hidden" />
              </label>
            )}
          </div>
        </div>
      )}

      {error && <div className="p-2 bg-red-50 text-red-700 rounded text-sm">{error}</div>}

      <div className="flex gap-2">
        <button type="submit" className="btn btn-blue flex-1" disabled={!canSubmit || saving}>
          {saving ? "Saving…" : existingReview ? "Save changes" : "Save review"}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
          {skipLabel}
        </button>
      </div>
    </form>
  );
}

function Thumb({ src, onRemove, disabled }) {
  return (
    <div className="relative">
      <div role="img" aria-label="Photo" className="w-20 h-20 rounded-lg border border-zinc-200 bg-cover bg-center" style={{ backgroundImage: `url("${src}")` }} />
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label="Remove photo"
        className="absolute -top-2 -right-2 bg-red-600 text-white rounded-full w-6 h-6 text-sm font-bold leading-none"
      >
        ×
      </button>
    </div>
  );
}
