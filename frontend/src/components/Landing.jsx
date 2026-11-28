import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";

export default function Landing() {
  const { user, logout, openHistory } = useApp();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [incoming, setIncoming] = useState(0);

  useEffect(() => {
    api(`/stats/${user.id}`).then(setStats).catch(() => {});
    api("/friend-requests")
      .then((r) => setIncoming(r.length))
      .catch(() => {});
  }, [user.id]);

  const items = [
    { label: "🗺️  Go to Map", onClick: () => navigate("/map"), primary: true },
    { label: "📋  Visit History", onClick: openHistory },
    { label: "👥  Friends Dashboard", onClick: () => navigate("/friends") },
    { label: "🤝  Manage Friends", onClick: () => navigate("/friend-management"), badge: incoming },
    { label: "⚙️  Profile & Settings", onClick: () => navigate("/profile") },
  ];
  if (user.isAdmin) items.push({ label: "🛠️  Admin Portal", onClick: () => navigate("/admin") });

  return (
    <div className="min-h-full flex flex-col items-center justify-center px-4 py-10">
      <img src="/kttlogo.png" alt="KwikTrip Tracker" className="mb-4 w-24 h-24" />
      <div className="card w-full max-w-md text-center">
        <h1 className="text-2xl font-bold text-brand mb-1">Welcome, {user.nickname} 👋</h1>
        {stats ? (
          <>
            <p className="text-sm text-zinc-600">
              You've visited <strong>{stats.visited}</strong> of <strong>{stats.total}</strong> stores
              {stats.totalVisits > stats.visited && <> ({stats.totalVisits} check-ins total)</>}
            </p>
            <div className="mt-3 h-3 rounded-full bg-zinc-200 overflow-hidden">
              <div className="h-full bg-brand transition-all duration-700" style={{ width: `${Math.min(100, stats.percent)}%` }} />
            </div>
            <p className="text-xs text-zinc-500 mt-1">{stats.percent}% complete</p>
          </>
        ) : (
          <p className="text-sm text-zinc-400">Loading your progress…</p>
        )}

        <div className="flex flex-col gap-2.5 mt-5">
          {items.map((it) => (
            <button key={it.label} className={`btn relative ${it.primary ? "" : "btn-secondary"}`} onClick={it.onClick}>
              {it.label}
              {it.badge > 0 && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 bg-brand text-white text-xs rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center">
                  {it.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        <button className="btn btn-ghost btn-sm mt-4" onClick={logout}>
          Log out
        </button>
      </div>
    </div>
  );
}
