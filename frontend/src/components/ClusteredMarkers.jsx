import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { api } from "../api";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const STAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="#facc15" stroke="#a16207" stroke-width="1"><path d="M12 .587l3.668 7.431 8.2 1.192-5.934 5.788 1.402 8.17L12 18.896l-7.336 3.872 1.402-8.17L.132 9.21l8.2-1.192z"/></svg>';
const SPARK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="#60a5fa" stroke="#1d4ed8" stroke-width="1"><path d="M12 2l1.8 4.2L18 8l-4.2 1.8L12 14l-1.8-4.2L6 8l4.2-1.8z"/></svg>';

const iconCache = new Map();
function storeIcon(visited, reviewedByMe, friendReviewed) {
  const key = `${visited}${reviewedByMe}${friendReviewed}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const badge = reviewedByMe ? STAR : friendReviewed ? SPARK : "";
  const html = `<div style="position:relative;width:36px;height:36px">
      <img src="/icons/${visited ? "travel" : "location"}.png" alt="" style="display:block;width:36px;height:36px;max-width:none"/>
      ${badge ? `<div style="position:absolute;top:-2px;right:-4px">${badge}</div>` : ""}
    </div>`;
  const icon = L.divIcon({ html, className: "", iconSize: [36, 36], iconAnchor: [18, 36], popupAnchor: [0, -32] });
  iconCache.set(key, icon);
  return icon;
}

const AMENITIES = [
  ["gas", "⛽ Gas"],
  ["diesel", "🚛 Diesel"],
  ["carWash", "🚗 Car Wash"],
  ["e85", "🌽 E85"],
  ["def", "💧 DEF"],
  ["cng", "🔋 CNG"],
  ["lng", "⚡ LNG"],
];

function popupHtml(loc, visits, { readOnly, viewedName }) {
  const sn = esc(loc.storeNumber);
  const visited = visits.length > 0;
  const last = visited ? new Date(visits[0].visitDate).toLocaleDateString() : "";
  const amenities = AMENITIES.filter(([k]) => loc.amenities?.[k])
    .map(([, label]) => `<span style="background:#f4f4f5;border-radius:6px;padding:2px 6px;font-size:11px">${label}</span>`)
    .join("");
  const phone = loc.phone ? `<br/><a href="tel:${esc(loc.phone.replace(/[^\d+]/g, ""))}">📞 ${esc(loc.phone)}</a>` : "";
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${loc.latitude},${loc.longitude}`;

  let status = "";
  if (visited) {
    const who = readOnly ? esc(viewedName) : "You";
    const times = visits.length > 1 ? ` ${visits.length}×` : "";
    status = `<div style="color:#15803d;font-weight:600;margin-top:8px">✅ ${who} visited${times} · last ${esc(last)}</div>`;
  }

  const btn = (action, label, bg, extra = "") =>
    `<button data-action="${action}" data-store="${sn}" style="background:${bg};${extra}">${label}</button>`;

  let actions = "";
  if (!readOnly) {
    if (!visited) {
      actions += `<div style="margin-top:8px">${btn("checkin", "✅ Check in here", "#d62828", "width:100%")}</div>`;
    } else {
      const hasReview = !!visits[0].reviewId;
      actions += `<div style="display:flex;gap:6px;margin-top:8px">
        ${btn("review", hasReview ? "✏️ Edit review" : "⭐ Add review", "#2563eb", "flex:1")}
        ${btn("checkin", "➕ Check in again", "#d62828", "flex:1")}
      </div>`;
    }
  }
  actions += `<div style="display:flex;gap:6px;margin-top:6px">
      ${btn("reviews", "💬 See reviews", "#2f9e77", "flex:1")}
      <a href="${directions}" target="_blank" rel="noopener" style="flex:1;text-align:center;background:#52525b;color:#fff;border-radius:6px;padding:7px 10px;font-size:13px;font-weight:600;text-decoration:none">🧭 Directions</a>
    </div>`;
  if (!readOnly && visited) {
    actions += `<div style="margin-top:6px;text-align:right"><button data-action="undo" data-store="${sn}" style="background:transparent;color:#71717a;padding:2px 0;font-weight:500;text-decoration:underline">Undo last check-in</button></div>`;
  }

  return `<div class="kt-popup" style="min-width:230px;max-width:290px;font-family:inherit">
    <div><strong>${esc(loc.name)}</strong><br/>${esc(loc.address)}<br/>${esc(loc.city)}, ${esc(loc.state)} ${esc(loc.zip)}${phone}</div>
    ${amenities ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">${amenities}</div>` : ""}
    <div data-stats style="margin-top:8px;font-size:12px;color:#71717a">Loading ratings…</div>
    ${status}
    ${actions}
  </div>`;
}

async function fillStats(el, storeNumber) {
  const target = el?.querySelector("[data-stats]");
  if (!target) return;
  try {
    const s = await api(`/locations/${encodeURIComponent(storeNumber)}/stats`);
    const vals = Object.values(s.ratings).filter((v) => v != null);
    const avg = s.ratings.overall ?? (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
    if (!s.totalReviews || avg == null) {
      target.textContent = "No ratings yet";
      return;
    }
    const r = Math.round(avg);
    target.innerHTML = `<span style="color:#eab308;font-size:15px">${"★".repeat(r)}${"☆".repeat(5 - r)}</span>
      <strong style="color:#18181b">${avg.toFixed(1)}</strong> (${s.totalReviews} review${s.totalReviews === 1 ? "" : "s"})`;
  } catch {
    target.textContent = "";
  }
}

/**
 * Draws all store markers. Unvisited stores are clustered; visited ones are always shown.
 * `markersRef.current` is filled with storeNumber -> marker so the map can "bring you to" a store.
 */
export default function ClusteredMarkers({ locations, visitsByStore, activity, readOnly, viewedName, onAction, markersRef }) {
  const map = useMap();
  const onActionRef = useRef(onAction);
  useEffect(() => {
    onActionRef.current = onAction;
  });

  // One click handler for all popup buttons.
  useEffect(() => {
    const container = map.getContainer();
    const handler = (e) => {
      const btn = e.target.closest?.("[data-action]");
      if (!btn || !container.contains(btn)) return;
      e.preventDefault();
      onActionRef.current?.(btn.dataset.action, btn.dataset.store, btn);
    };
    container.addEventListener("click", handler);
    return () => container.removeEventListener("click", handler);
  }, [map]);

  useEffect(() => {
    const cluster = L.markerClusterGroup({
      showCoverageOnHover: false,
      chunkedLoading: true,
      maxClusterRadius: 60,
      iconCreateFunction: (c) => {
        const n = c.getChildCount();
        const size = n < 10 ? 38 : n < 100 ? 48 : 58;
        return L.divIcon({
          html: `<div style="width:${size}px;height:${size}px;font-size:${size / 3.2}px;display:flex;align-items:center;justify-content:center;background:#d62828;color:#fff;font-weight:700;border-radius:50%;border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.3)">${n}</div>`,
          className: "",
          iconSize: [size, size],
        });
      },
    });
    const visitedLayer = L.layerGroup();
    const lookup = new Map();

    for (const loc of locations) {
      const lat = parseFloat(loc.latitude);
      const lng = parseFloat(loc.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const sn = String(loc.storeNumber);
      const visits = visitsByStore.get(sn) || [];
      const flags = activity[sn] || {};
      const marker = L.marker([lat, lng], {
        icon: storeIcon(visits.length > 0, !!flags.reviewedByUser, !!flags.friendReviewed),
        title: loc.name,
      });
      marker.bindPopup(() => popupHtml(loc, visits, { readOnly, viewedName }), { maxWidth: 320, autoPanPadding: [20, 60] });
      marker.on("popupopen", (e) => fillStats(e.popup.getElement(), sn));
      (visits.length ? visitedLayer : cluster).addLayer(marker);
      lookup.set(sn, { marker, cluster: visits.length ? null : cluster });
    }

    map.addLayer(cluster);
    map.addLayer(visitedLayer);
    if (markersRef) markersRef.current = lookup;

    return () => {
      map.removeLayer(cluster);
      map.removeLayer(visitedLayer);
    };
  }, [map, locations, visitsByStore, activity, readOnly, viewedName, markersRef]);

  return null;
}
