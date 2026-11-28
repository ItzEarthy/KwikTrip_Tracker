import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, getLocations, photoUrl } from "../api";
import { useApp } from "../contexts/AppContext";
import { useFocus } from "../contexts/FocusContext";
import { Stars } from "./StoreActivity";

function exportCsv(visits, locations, reviews) {
  const byNum = new Map(locations.map((l) => [String(l.storeNumber), l]));
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["Visit date", "Store #", "Name", "Address", "City", "State", "Overall rating", "Comment"]];
  for (const v of visits) {
    const l = byNum.get(String(v.storeNumber)) || {};
    const r = reviews[v.id];
    rows.push([v.visitDate, v.storeNumber, l.name, l.address, l.city, l.state, r?.ratings?.overall ?? "", r?.comment ?? ""]);
  }
  const blob = new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `kwiktrip-visits-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function VisitHistory() {
  const { user, historyOpen: open, closeHistory, toast } = useApp();
  const { requestFocus } = useFocus();
  const navigate = useNavigate();
  const [visits, setVisits] = useState(null);
  const [reviews, setReviews] = useState({});
  const [locations, setLocations] = useState([]);
  const [query, setQuery] = useState("");

  const load = useCallback(() => {
    Promise.all([api(`/visits/${user.id}`), api(`/users/${user.id}/reviews`), getLocations()])
      .then(([v, r, l]) => {
        setVisits(v);
        setReviews(r);
        setLocations(l);
      })
      .catch((e) => toast(e.message, "error"));
  }, [user.id, toast]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && closeHistory();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeHistory]);

  const loc = (sn) => locations.find((l) => String(l.storeNumber) === String(sn));

  const remove = async (v) => {
    const warn = reviews[v.id] ? "\n\nIts review and photos will be deleted too." : "";
    if (!window.confirm(`Delete this check-in at store #${v.storeNumber}?${warn}`)) return;
    try {
      await api(`/visits/${v.id}`, { method: "DELETE" });
      toast("Check-in deleted.");
      load();
    } catch (e) {
      toast(e.message, "error");
    }
  };

  const q = query.trim().toUpperCase();
  const shown = (visits || []).filter((v) => {
    if (!q) return true;
    const l = loc(v.storeNumber);
    return `${v.storeNumber} ${l?.name} ${l?.city} ${l?.state}`.toUpperCase().includes(q);
  });
  const uniqueStores = new Set((visits || []).map((v) => String(v.storeNumber))).size;

  return (
    <>
      <div
        aria-hidden={!open}
        className={`fixed inset-0 bg-black/40 z-[2000] transition-opacity ${open ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        onClick={closeHistory}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Visit history"
        className={`fixed bottom-0 inset-x-0 mx-auto w-full max-w-xl bg-white shadow-2xl max-h-[80%] flex flex-col rounded-t-2xl z-[2001] transition-transform duration-300 ${
          open ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="p-4 border-b border-zinc-200 flex flex-col gap-2">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold">Visit history</h2>
              {visits && (
                <p className="text-sm text-zinc-500">
                  {uniqueStores} store{uniqueStores === 1 ? "" : "s"} · {visits.length} check-in{visits.length === 1 ? "" : "s"}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              {visits?.length > 0 && (
                <button className="btn btn-secondary btn-sm" onClick={() => exportCsv(visits, locations, reviews)}>
                  ⬇ CSV
                </button>
              )}
              <button onClick={closeHistory} className="btn btn-ghost btn-sm">
                Close
              </button>
            </div>
          </div>
          {visits?.length > 5 && (
            <input type="search" placeholder="Filter by store, city or state…" value={query} onChange={(e) => setQuery(e.target.value)} className="py-1.5" />
          )}
        </div>

        <ul className="divide-y divide-zinc-100 overflow-y-auto">
          {!visits ? (
            <li className="p-6 text-center text-zinc-400">Loading…</li>
          ) : shown.length === 0 ? (
            <li className="p-6 text-sm text-center text-zinc-500">{visits.length ? "No matches." : "No visits yet. Check in at a store on the map!"}</li>
          ) : (
            shown.map((v) => {
              const l = loc(v.storeNumber);
              const r = reviews[v.id];
              return (
                <li key={v.id} className="p-4 flex gap-3 items-start">
                  <div className="w-12 h-12 shrink-0 rounded-full bg-gradient-to-br from-red-500 to-red-700 flex items-center justify-center text-white text-xs font-bold">
                    #{v.storeNumber}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{l ? l.name : `Store #${v.storeNumber}`}</div>
                    <div className="text-xs text-zinc-500">
                      {l && `${l.city}, ${l.state} · `}
                      {new Date(v.visitDate).toLocaleString()}
                    </div>
                    {r?.ratings?.overall ? (
                      <div className="text-sm mt-1">
                        <Stars rating={r.ratings.overall} />
                      </div>
                    ) : null}
                    {r?.comment && <p className="text-sm text-zinc-600 italic truncate">“{r.comment}”</p>}
                    {r?.photos?.length > 0 && (
                      <div className="flex gap-1.5 mt-1.5">
                        {r.photos.slice(0, 4).map((p) => (
                          <a key={p.id} href={photoUrl(p.filePath)} target="_blank" rel="noreferrer">
                            <img src={photoUrl(p.filePath)} alt="" loading="lazy" className="w-14 h-14 object-cover rounded-md border border-zinc-200" />
                          </a>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2 mt-2">
                      <button
                        className="btn btn-blue btn-sm"
                        onClick={() => {
                          requestFocus(v.storeNumber);
                          closeHistory();
                          navigate("/map");
                        }}
                      >
                        Bring me to
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => remove(v)}>
                        Delete
                      </button>
                    </div>
                  </div>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </>
  );
}
