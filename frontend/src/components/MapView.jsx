import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, TileLayer } from "react-leaflet";
import { useNavigate, useParams } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, getLocations } from "../api";
import { useApp } from "../contexts/AppContext";
import { useFocus } from "../contexts/FocusContext";
import { autoLocateEnabled, distanceKm, setAutoLocate, useGeolocation } from "../hooks/useGeolocation";
import ClusteredMarkers from "./ClusteredMarkers";
import Filters from "./Filters";
import Modal from "./Modal";
import Navbar from "./Navbar";
import ReviewForm from "./ReviewForm";
import StoreActivity from "./StoreActivity";

const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const userIcon = L.divIcon({ html: '<div class="kt-user-dot"></div>', className: "", iconSize: [18, 18], iconAnchor: [9, 9] });

function matchesSearch(loc, q) {
  if (/^\d+$/.test(q)) return String(loc.storeNumber).startsWith(q) || String(loc.zip || "").startsWith(q);
  const hay = `${loc.name} ${loc.address} ${loc.city} ${loc.state}`.toUpperCase();
  return q
    .toUpperCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}

export default function MapView() {
  const { friendId } = useParams();
  const { user, toast } = useApp();
  const { focus, clearFocus } = useFocus();
  const navigate = useNavigate();

  const viewingId = friendId ? Number(friendId) : user.id;
  const readOnly = viewingId !== user.id;

  const [map, setMap] = useState(null);
  const [locations, setLocations] = useState([]);
  const [visits, setVisits] = useState([]);
  const [activity, setActivity] = useState({});
  const [viewedName, setViewedName] = useState("");
  const [filter, setFilter] = useState({ status: "all", state: "all", city: "all" });
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [review, setReview] = useState(null); // { visitId, storeNumber, existing }
  const [reviewsFor, setReviewsFor] = useState(null); // storeNumber
  const markersRef = useRef(new Map());
  const geo = useGeolocation();
  const centeredOnUser = useRef(false);

  // ------------------------------------------------------------------ data
  useEffect(() => {
    getLocations()
      .then(setLocations)
      .catch((e) => toast(e.message, "error"));
  }, [toast]);

  const loadVisits = useCallback(
    () =>
      api(`/visits/${viewingId}`)
        .then(setVisits)
        .catch((e) => {
          toast(e.status === 403 ? "You can only view friends' maps." : e.message, "error");
          if (e.status === 403) navigate("/friends");
        }),
    [viewingId, toast, navigate]
  );

  useEffect(() => {
    loadVisits();
    if (readOnly) {
      api(`/users/${viewingId}`)
        .then((u) => setViewedName(u.nickname))
        .catch(() => setViewedName("Friend"));
    }
  }, [loadVisits, readOnly, viewingId]);

  const loadActivity = useCallback(() => {
    if (!locations.length) return;
    api("/locations/activity-batch", { method: "POST", body: { storeNumbers: locations.map((l) => l.storeNumber) } })
      .then(setActivity)
      .catch(() => {});
  }, [locations]);
  useEffect(loadActivity, [loadActivity]);

  const visitsByStore = useMemo(() => {
    const m = new Map();
    for (const v of visits) {
      const k = String(v.storeNumber);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(v); // already newest-first
    }
    return m;
  }, [visits]);
  const visitedSet = useMemo(() => new Set(visitsByStore.keys()), [visitsByStore]);

  const filtered = useMemo(
    () =>
      locations.filter((l) => {
        const v = visitedSet.has(String(l.storeNumber));
        if (filter.status === "visited" && !v) return false;
        if (filter.status === "unvisited" && v) return false;
        if (filter.state !== "all" && l.state !== filter.state) return false;
        if (filter.city !== "all" && l.city !== filter.city) return false;
        return true;
      }),
    [locations, visitedSet, filter]
  );

  const searchResults = useMemo(() => {
    const q = search.trim();
    if (q.length < 2) return [];
    return locations.filter((l) => matchesSearch(l, q)).slice(0, 8);
  }, [search, locations]);

  // ---------------------------------------------------------------- focus
  const focusStore = useCallback(
    (storeNumber) => {
      const entry = markersRef.current.get(String(storeNumber));
      if (!map || !entry) return false;
      map.closePopup();
      if (entry.cluster) {
        entry.cluster.zoomToShowLayer(entry.marker, () => entry.marker.openPopup());
      } else {
        map.flyTo(entry.marker.getLatLng(), Math.max(map.getZoom(), 14), { duration: 0.8 });
        map.once("moveend", () => entry.marker.openPopup());
      }
      return true;
    },
    [map]
  );

  // "Bring me to" from other pages. Markers are built after locations + visits load, so retry briefly.
  useEffect(() => {
    if (!focus || !map || !locations.length) return;
    let tries = 0;
    const timer = setInterval(() => {
      // Make sure filters don't hide the store we're bringing the user to.
      if (tries === 0) setFilter((f) => (f.status === "all" && f.state === "all" && f.city === "all" ? f : { status: "all", state: "all", city: "all" }));
      if (focusStore(focus.storeNumber) || ++tries > 20) {
        clearInterval(timer);
        clearFocus();
      }
    }, 150);
    return () => clearInterval(timer);
  }, [focus, map, locations.length, focusStore, clearFocus]);

  // ------------------------------------------------------------- location
  useEffect(() => {
    if (autoLocateEnabled()) geo.start();
  }, [geo.start]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (geo.position && map && !centeredOnUser.current) {
      centeredOnUser.current = true;
      map.flyTo([geo.position.lat, geo.position.lng], 12, { duration: 0.8 });
    }
  }, [geo.position, map]);

  useEffect(() => {
    if (geo.status === "denied") toast("Location permission is blocked for this site in your browser settings.", "error");
    if (geo.status === "unavailable") toast("Couldn't get your location.", "error");
  }, [geo.status, toast]);

  const locateMe = () => {
    if (geo.position && map) {
      map.flyTo([geo.position.lat, geo.position.lng], Math.max(map.getZoom(), 12), { duration: 0.6 });
      return;
    }
    centeredOnUser.current = false;
    geo.start();
    if (!autoLocateEnabled()) {
      toast("Tip: turn on “Find me when the map opens” in Profile & Settings.", "info");
    }
  };

  const nearestUnvisited = () => {
    if (!geo.position) return;
    let best = null;
    for (const l of locations) {
      if (visitedSet.has(String(l.storeNumber))) continue;
      const d = distanceKm(geo.position, { lat: +l.latitude, lng: +l.longitude });
      if (!best || d < best.d) best = { l, d };
    }
    if (!best) return toast("You've been to every store! 🎉");
    setFilter({ status: "all", state: "all", city: "all" });
    setTimeout(() => focusStore(best.l.storeNumber), 50);
    toast(`${best.l.name}: ${(best.d * 0.621371).toFixed(1)} mi away`, "info");
  };

  // -------------------------------------------------------------- actions
  const openReview = async (storeNumber) => {
    const latest = visitsByStore.get(String(storeNumber))?.[0];
    if (!latest) return;
    let existing = null;
    if (latest.reviewId) existing = await api(`/visits/${latest.id}/review`).catch(() => null);
    map?.closePopup();
    setReview({ visitId: latest.id, storeNumber, existing });
  };

  const handleAction = async (action, storeNumber, btn) => {
    if (action === "reviews") {
      map?.closePopup();
      setReviewsFor(storeNumber);
    } else if (action === "review") {
      openReview(storeNumber);
    } else if (action === "checkin") {
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Checking in…";
      }
      try {
        const { id } = await api("/visits", { method: "POST", body: { storeNumber } });
        await loadVisits();
        toast(`Checked in at store #${storeNumber} ✅`);
        map?.closePopup();
        setReview({ visitId: id, storeNumber, existing: null, isNew: true });
      } catch (e) {
        toast(e.message, "error");
        if (btn) btn.disabled = false;
      }
    } else if (action === "undo") {
      const latest = visitsByStore.get(String(storeNumber))?.[0];
      if (!latest) return;
      const warn = latest.reviewId ? "\n\nThis also deletes the review and photos for that visit." : "";
      if (!window.confirm(`Remove your most recent check-in at store #${storeNumber}?${warn}`)) return;
      try {
        await api(`/visits/${latest.id}`, { method: "DELETE" });
        map?.closePopup();
        await loadVisits();
        loadActivity();
        toast("Check-in removed.");
      } catch (e) {
        toast(e.message, "error");
      }
    }
  };

  const closeReview = () => setReview(null);
  const reviewSaved = () => {
    setReview(null);
    loadVisits();
    loadActivity();
    toast("Review saved ⭐");
  };

  // ---------------------------------------------------------------- render
  return (
    <div className="h-full flex flex-col">
      <Navbar title={readOnly ? `${viewedName || "Friend"}'s map` : "Map"} />

      <div className="relative z-[500] bg-white border-b border-zinc-200 px-3 py-2 flex flex-col gap-2">
        {readOnly && (
          <div className="flex items-center justify-between text-sm bg-blue-50 text-blue-900 rounded-lg px-3 py-1.5">
            <span>
              Viewing <strong>{viewedName}</strong>'s visits ({visitedSet.size} stores)
            </span>
            <button className="btn btn-blue btn-sm" onClick={() => navigate("/map")}>
              My map
            </button>
          </div>
        )}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type="search"
              placeholder="Search store #, city, address…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full py-1.5"
              aria-label="Search stores"
            />
            {searchResults.length > 0 && (
              <ul className="absolute left-0 right-0 top-full mt-1 bg-white rounded-lg shadow-lg border border-zinc-200 max-h-72 overflow-y-auto z-[1000]">
                {searchResults.map((l) => (
                  <li key={l.storeNumber}>
                    <button
                      className="w-full text-left px-3 py-2 hover:bg-zinc-100 text-sm"
                      onClick={() => {
                        setSearch("");
                        setFilter({ status: "all", state: "all", city: "all" });
                        setTimeout(() => focusStore(l.storeNumber), 50);
                      }}
                    >
                      <span className="font-semibold">{l.name}</span>
                      {visitedSet.has(String(l.storeNumber)) && <span className="ml-1">✅</span>}
                      <div className="text-xs text-zinc-500">
                        {l.address}, {l.city}, {l.state}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button className={`btn btn-sm ${showFilters ? "" : "btn-secondary"}`} onClick={() => setShowFilters((s) => !s)}>
            Filters
          </button>
        </div>
        {showFilters && <Filters locations={locations} visitedSet={visitedSet} filter={filter} onChange={setFilter} />}
      </div>

      <div className="relative flex-1 min-h-0">
        <MapContainer ref={setMap} center={[44.4, -91.5]} zoom={7} className="h-full w-full" zoomControl={false}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={19} />
          <ClusteredMarkers
            locations={filtered}
            visitsByStore={visitsByStore}
            activity={activity}
            readOnly={readOnly}
            viewedName={viewedName}
            onAction={handleAction}
            markersRef={markersRef}
          />
          {geo.position && <Marker position={[geo.position.lat, geo.position.lng]} icon={userIcon} interactive={false} />}
        </MapContainer>

        <div className="absolute right-3 bottom-6 z-[500] flex flex-col gap-2 items-end">
          {geo.position && !readOnly && (
            <button className="btn shadow-lg" onClick={nearestUnvisited}>
              🎯 Nearest unvisited
            </button>
          )}
          <button
            className="btn btn-secondary shadow-lg bg-white"
            onClick={locateMe}
            title="Show my location (stays on this device)"
          >
            {geo.status === "locating" ? "⏳ Locating…" : "📍 Locate me"}
          </button>
          {geo.status === "on" && (
            <button
              className="text-xs text-zinc-600 bg-white/90 rounded px-2 py-0.5 shadow"
              onClick={() => {
                geo.stop();
                setAutoLocate(false);
              }}
            >
              Stop using my location
            </button>
          )}
        </div>
      </div>

      <Modal isOpen={!!review} onClose={closeReview} title={review ? `${review.existing ? "Edit" : "Add a"} review · Store #${review.storeNumber}` : ""}>
        {review && (
          <ReviewForm
            visitId={review.visitId}
            existingReview={review.existing}
            onSuccess={reviewSaved}
            onCancel={closeReview}
            skipLabel={review.isNew ? "Skip for now" : "Cancel"}
          />
        )}
      </Modal>

      <Modal isOpen={!!reviewsFor} onClose={() => setReviewsFor(null)} title={`Reviews · Store #${reviewsFor ?? ""}`}>
        {reviewsFor && (
          <StoreActivity
            storeNumber={reviewsFor}
            onEdit={(r) => {
              setReviewsFor(null);
              setReview({ visitId: r.visitId, storeNumber: r.storeNumber, existing: r });
            }}
          />
        )}
      </Modal>
    </div>
  );
}
