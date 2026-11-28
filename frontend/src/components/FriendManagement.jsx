import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";
import Navbar from "./Navbar";

function Row({ title, subtitle, children }) {
  return (
    <div className="flex justify-between items-center gap-2 p-3 bg-zinc-50 rounded-xl">
      <div className="min-w-0">
        <div className="font-semibold truncate">{title}</div>
        {subtitle && <div className="text-xs text-zinc-500">{subtitle}</div>}
      </div>
      <div className="flex gap-2 shrink-0">{children}</div>
    </div>
  );
}

export default function FriendManagement() {
  const { toast } = useApp();
  const [tab, setTab] = useState("friends");
  const [friends, setFriends] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);

  const loadAll = useCallback(() => {
    api("/friends").then(setFriends).catch(() => {});
    api("/friend-requests").then(setIncoming).catch(() => {});
    api("/friend-requests/sent").then(setOutgoing).catch(() => {});
  }, []);
  useEffect(loadAll, [loadAll]);

  const search = useCallback(() => {
    api(`/users/search?query=${encodeURIComponent(query.trim())}`)
      .then(setResults)
      .catch(() => setResults([]));
  }, [query]);

  useEffect(() => {
    if (tab !== "search") return;
    const t = setTimeout(search, 250);
    return () => clearTimeout(t);
  }, [tab, search]);

  const run = async (fn, success) => {
    try {
      const r = await fn();
      toast(typeof success === "function" ? success(r) : success);
      loadAll();
      if (tab === "search") search();
    } catch (e) {
      toast(e.message, "error");
    }
  };

  const tabs = [
    ["friends", `Friends (${friends.length})`],
    ["requests", `Requests${incoming.length ? ` (${incoming.length})` : ""}`],
    ["search", "Add friends"],
  ];

  return (
    <div className="min-h-full">
      <Navbar title="Manage friends" />
      <div className="max-w-2xl mx-auto p-4 flex flex-col gap-4">
        <div className="flex gap-2">
          {tabs.map(([id, label]) => (
            <button key={id} className={`flex-1 btn ${tab === id ? "" : "btn-secondary"}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>

        {tab === "friends" && (
          <div className="card flex flex-col gap-2">
            {friends.length === 0 ? (
              <p className="text-zinc-500 text-center py-4">No friends yet. Use “Add friends” to find people.</p>
            ) : (
              friends.map((f) => (
                <Row key={f.id} title={f.nickname} subtitle={`${f.visited} stores visited`}>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      window.confirm(`Remove ${f.nickname} from your friends?`) &&
                      run(() => api(`/friends/${f.friendshipId}`, { method: "DELETE" }), "Friend removed.")
                    }
                  >
                    Remove
                  </button>
                </Row>
              ))
            )}
          </div>
        )}

        {tab === "requests" && (
          <div className="card flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <h3 className="font-semibold">Incoming</h3>
              {incoming.length === 0 ? (
                <p className="text-zinc-500 text-sm">No incoming requests.</p>
              ) : (
                incoming.map((r) => (
                  <Row key={r.friendshipId} title={r.nickname} subtitle={new Date(r.requestedAt).toLocaleDateString()}>
                    <button
                      className="btn btn-sm"
                      onClick={() => run(() => api(`/friend-request/${r.friendshipId}`, { method: "PUT", body: { action: "accept" } }), `You and ${r.nickname} are now friends!`)}
                    >
                      Accept
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => run(() => api(`/friend-request/${r.friendshipId}`, { method: "PUT", body: { action: "decline" } }), "Request declined.")}
                    >
                      Decline
                    </button>
                  </Row>
                ))
              )}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="font-semibold">Sent</h3>
              {outgoing.length === 0 ? (
                <p className="text-zinc-500 text-sm">No pending sent requests.</p>
              ) : (
                outgoing.map((r) => (
                  <Row key={r.friendshipId} title={r.nickname} subtitle={`Sent ${new Date(r.requestedAt).toLocaleDateString()}`}>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => run(() => api(`/friend-request/${r.friendshipId}`, { method: "PUT", body: { action: "decline" } }), "Request cancelled.")}
                    >
                      Cancel
                    </button>
                  </Row>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "search" && (
          <div className="card flex flex-col gap-3">
            <input type="search" placeholder="Search by name or username…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            {results.length === 0 ? (
              <p className="text-zinc-500 text-center py-4">{query ? "No one found." : "Everyone's already a friend or has a pending request."}</p>
            ) : (
              results.map((u) => (
                <Row key={u.id} title={u.nickname}>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      run(
                        () => api("/friend-request", { method: "POST", body: { friendId: u.id } }),
                        (r) => (r?.accepted ? `You and ${u.nickname} are now friends!` : `Request sent to ${u.nickname}.`)
                      )
                    }
                  >
                    Add friend
                  </button>
                </Row>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
