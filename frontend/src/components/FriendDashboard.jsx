import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, getLocations, photoUrl, storeName, timeAgo } from "../api";
import { useApp } from "../contexts/AppContext";
import { useFocus } from "../contexts/FocusContext";
import Navbar from "./Navbar";
import StoreStats from "./StoreStats";
import { Stars } from "./StoreActivity";

const MILESTONES = [1, 5, 10, 25, 50, 75, 100];

export default function FriendDashboard() {
  const { user, openHistory, toast } = useApp();
  const { requestFocus } = useFocus();
  const navigate = useNavigate();
  const [friends, setFriends] = useState(null);
  const [activity, setActivity] = useState([]);
  const [myVisits, setMyVisits] = useState([]);
  const [myStats, setMyStats] = useState(null);
  const [locations, setLocations] = useState([]);
  const [sortBy, setSortBy] = useState("visited");

  useEffect(() => {
    Promise.all([api("/friends"), api("/friends/activity?limit=10"), api(`/visits/${user.id}`), api(`/stats/${user.id}`), getLocations()])
      .then(([f, a, v, s, l]) => {
        setFriends(f);
        setActivity(a);
        setMyVisits(v);
        setMyStats(s);
        setLocations(l);
      })
      .catch((e) => toast(e.message, "error"));
  }, [user.id, toast]);

  const bringTo = (storeNumber) => {
    requestFocus(storeNumber);
    navigate("/map");
  };

  const total = myStats?.total || locations.length || 1;
  const board = [
    { id: user.id, nickname: `${user.nickname} (you)`, visited: myStats?.visited || 0, totalVisits: myStats?.totalVisits || 0, lastVisit: myVisits[0]?.visitDate, me: true },
    ...(friends || []),
  ].sort((a, b) =>
    sortBy === "recent" ? new Date(b.lastVisit || 0) - new Date(a.lastVisit || 0) : sortBy === "checkins" ? b.totalVisits - a.totalVisits : b.visited - a.visited
  );

  let milestone = null;
  if (myStats) {
    const next = MILESTONES.find((m) => m > myStats.percent);
    if (next) {
      const prev = MILESTONES[MILESTONES.indexOf(next) - 1] || 0;
      milestone = {
        next,
        progress: ((myStats.percent - prev) / (next - prev)) * 100,
        needed: Math.ceil((next / 100) * myStats.total) - myStats.visited,
      };
    }
  }

  return (
    <div className="min-h-full">
      <Navbar title="Friends" />
      <main className="max-w-2xl mx-auto p-4 pb-16 flex flex-col gap-4">
        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold">Friends dashboard</h1>
          <button className="btn btn-sm" onClick={() => navigate("/friend-management")}>
            Manage friends
          </button>
        </div>

        <section className="card">
          <h2 className="text-lg font-bold mb-3">📍 Your recent activity</h2>
          {myVisits.length === 0 ? (
            <p className="text-zinc-500 text-sm">No visits yet. Start exploring!</p>
          ) : (
            <div className="flex flex-col divide-y divide-zinc-100">
              {myVisits.slice(0, 3).map((v) => (
                <div key={v.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="text-xl">🏪</span>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{storeName(locations, v.storeNumber)}</div>
                    <div className="text-xs text-zinc-500">{timeAgo(v.visitDate)}</div>
                  </div>
                  <StoreStats storeNumber={v.storeNumber} compact />
                </div>
              ))}
              {myVisits.length > 3 && (
                <button onClick={openHistory} className="text-blue-600 text-sm font-medium pt-2 text-left">
                  View all {myVisits.length} check-ins →
                </button>
              )}
            </div>
          )}
        </section>

        {milestone && (
          <section className="rounded-2xl shadow-md p-5 text-white bg-gradient-to-br from-red-500 to-red-700">
            <h2 className="text-lg font-bold mb-2">🎯 Next milestone: {milestone.next}%</h2>
            <div className="w-full bg-white/30 h-3 rounded-full overflow-hidden mb-2">
              <div className="bg-white h-3 rounded-full transition-all duration-700" style={{ width: `${milestone.progress}%` }} />
            </div>
            <p className="text-sm opacity-95">
              <strong className="text-lg">{milestone.needed}</strong> more store{milestone.needed === 1 ? "" : "s"} to go (you're at {myStats.percent}%)
            </p>
          </section>
        )}

        {friends?.length > 0 && (
          <section className="card">
            <h2 className="text-lg font-bold mb-3">👥 Friend activity</h2>
            {activity.length === 0 ? (
              <p className="text-zinc-500 text-sm">No friend activity yet.</p>
            ) : (
              <div className="flex flex-col divide-y divide-zinc-100">
                {activity.map((a) => (
                  <div key={a.visitId} className="py-3 flex gap-3">
                    <span className="text-2xl">{a.isFirst ? "🎉" : "📍"}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2 text-sm">
                        <p>
                          <strong className="text-blue-700">{a.friendNickname}</strong>{" "}
                          {a.isFirst ? "visited their first store!" : "visited"} <span className="text-zinc-700">{storeName(locations, a.storeNumber)}</span>
                        </p>
                        <span className="text-xs text-zinc-500 whitespace-nowrap">{timeAgo(a.visitDate)}</span>
                      </div>
                      {a.review && (
                        <div className="mt-1 text-sm">
                          {a.review.ratings.overall ? <Stars rating={a.review.ratings.overall} /> : null}
                          {a.review.comment && <p className="text-zinc-600 italic">“{a.review.comment}”</p>}
                          {a.review.photos.length > 0 && (
                            <div className="flex gap-1.5 mt-1">
                              {a.review.photos.slice(0, 3).map((p) => (
                                <a key={p.id} href={photoUrl(p.filePath)} target="_blank" rel="noreferrer">
                                  <img src={photoUrl(p.filePath)} alt="" loading="lazy" className="w-16 h-16 object-cover rounded-md border border-zinc-200" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      <button className="btn btn-blue btn-sm mt-2" onClick={() => bringTo(a.storeNumber)}>
                        Bring me to
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="card">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold">🏆 Leaderboard</h2>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="text-sm py-1" aria-label="Sort leaderboard">
              <option value="visited">Most stores</option>
              <option value="checkins">Most check-ins</option>
              <option value="recent">Recently active</option>
            </select>
          </div>
          {friends && friends.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-zinc-500 mb-3">No friends yet. Add friends to compare progress!</p>
              <button className="btn" onClick={() => navigate("/friend-management")}>
                Add friends
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {board.map((f, i) => {
                const pct = Math.round((f.visited / total) * 1000) / 10;
                return (
                  <div key={f.id} className={`border rounded-xl p-3 ${f.me ? "border-red-200 bg-red-50/40" : "border-zinc-200"}`}>
                    <div className="flex justify-between items-center mb-2 gap-2">
                      <h3 className="font-semibold truncate">
                        {["🥇", "🥈", "🥉"][i] || "👤"} {f.nickname}
                      </h3>
                      {!f.me && (
                        <button className="btn btn-blue btn-sm" onClick={() => navigate(`/map/${f.id}`)}>
                          View map
                        </button>
                      )}
                    </div>
                    <div className="w-full bg-zinc-200 h-2.5 rounded-full overflow-hidden mb-1">
                      <div className="bg-gradient-to-r from-red-500 to-red-700 h-full rounded-full" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                    <div className="flex justify-between text-xs text-zinc-600">
                      <span>
                        {f.visited} of {total} stores ({pct}%){f.totalVisits > f.visited && ` · ${f.totalVisits} check-ins`}
                      </span>
                      {f.lastVisit && <span>Last: {timeAgo(f.lastVisit)}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
