import { useMemo } from "react";

// Controlled filter bar: status, state and city. Shows progress for the current selection.
export default function Filters({ locations, visitedSet, filter, onChange }) {
  const states = useMemo(() => Array.from(new Set(locations.map((l) => l.state))).sort(), [locations]);
  const cities = useMemo(
    () =>
      Array.from(new Set(locations.filter((l) => filter.state === "all" || l.state === filter.state).map((l) => l.city))).sort(),
    [locations, filter.state]
  );

  const inScope = locations.filter(
    (l) => (filter.state === "all" || l.state === filter.state) && (filter.city === "all" || l.city === filter.city)
  );
  const visited = inScope.filter((l) => visitedSet.has(String(l.storeNumber))).length;
  const percent = inScope.length ? Math.round((visited / inScope.length) * 100) : 0;

  const set = (patch) => onChange({ ...filter, ...patch });

  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {[
          ["all", "All"],
          ["visited", "Visited"],
          ["unvisited", "Not visited"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`chip ${filter.status === value ? "chip-active" : ""}`}
            onClick={() => set({ status: value })}
          >
            {label}
          </button>
        ))}
        <select value={filter.state} onChange={(e) => set({ state: e.target.value, city: "all" })} className="py-1" aria-label="State">
          <option value="all">All states</option>
          {states.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          list="kt-city-options"
          placeholder="Any city"
          aria-label="City"
          className="py-1 w-36"
          value={filter.city === "all" ? "" : filter.city}
          onChange={(e) => set({ city: e.target.value.trim() ? e.target.value.toUpperCase() : "all" })}
        />
        <datalist id="kt-city-options">
          {cities.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1 h-2.5 rounded-full bg-zinc-200 overflow-hidden">
          <div className="h-full bg-brand-success transition-all duration-500" style={{ width: `${percent}%` }} />
        </div>
        <span className="text-xs text-zinc-600 whitespace-nowrap">
          {visited} / {inScope.length} visited ({percent}%)
        </span>
      </div>
    </div>
  );
}
