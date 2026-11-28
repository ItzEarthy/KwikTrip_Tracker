import { useEffect, useState } from "react";
import { api } from "../api";

const LABELS = [
  ["overall", "⭐ Overall"],
  ["clean", "🧼 Clean"],
  ["staff", "👥 Staff"],
  ["hotspot", "☕ Hot Spot"],
  ["bathroom", "🚻 Bathroom"],
  ["vibe", "✨ Vibe"],
];

function average(ratings) {
  if (ratings.overall != null) return ratings.overall;
  const vals = Object.values(ratings).filter((v) => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

// Cache per page load so long lists don't refetch the same store.
const cache = new Map();

export default function StoreStats({ storeNumber, compact = false }) {
  const [stats, setStats] = useState(() => cache.get(String(storeNumber)) || null);

  useEffect(() => {
    const key = String(storeNumber);
    api(`/locations/${encodeURIComponent(key)}/stats`)
      .then((s) => {
        cache.set(key, s);
        setStats(s);
      })
      .catch(() => {});
  }, [storeNumber]);

  if (!stats) return compact ? null : <div className="text-sm text-zinc-400">Loading ratings…</div>;
  const avg = average(stats.ratings);
  if (!stats.totalReviews || avg == null) {
    return compact ? <span className="text-xs text-zinc-400">No ratings yet</span> : null;
  }

  if (compact) {
    return (
      <span className="text-sm whitespace-nowrap">
        <span className="text-yellow-500">★</span> <strong>{avg.toFixed(1)}</strong>{" "}
        <span className="text-zinc-500 text-xs">({stats.totalReviews})</span>
      </span>
    );
  }

  return (
    <div className="bg-zinc-50 rounded-xl p-3">
      <div className="font-bold text-sm mb-2">
        Vibe check <span className="font-normal text-zinc-500 text-xs">({stats.totalReviews} review{stats.totalReviews === 1 ? "" : "s"})</span>
      </div>
      <div className="flex flex-col gap-1">
        {LABELS.map(([k, label]) => {
          const v = stats.ratings[k];
          if (v == null) return null;
          const color = v >= 4 ? "#16a34a" : v >= 3 ? "#ca8a04" : "#dc2626";
          return (
            <div key={k} className="flex items-center gap-2 text-sm">
              <span className="w-24 text-zinc-700">{label}</span>
              <div className="flex-1 bg-zinc-200 rounded-full h-2 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${(v / 5) * 100}%`, background: color }} />
              </div>
              <span className="w-8 text-right font-semibold" style={{ color }}>
                {v.toFixed(1)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
