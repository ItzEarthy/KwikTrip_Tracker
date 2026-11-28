import { useCallback, useEffect, useRef, useState } from "react";

// Opt-in, private location: only used in this browser to center the map.
// Nothing is ever sent to the server.
export const AUTO_LOCATE_KEY = "kt_auto_locate";

export const autoLocateEnabled = () => localStorage.getItem(AUTO_LOCATE_KEY) === "1";
export const setAutoLocate = (on) => (on ? localStorage.setItem(AUTO_LOCATE_KEY, "1") : localStorage.removeItem(AUTO_LOCATE_KEY));

export function distanceKm(a, b) {
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function useGeolocation() {
  const [position, setPosition] = useState(null);
  const [status, setStatus] = useState("off"); // off | locating | on | denied | unavailable
  const watchId = useRef(null);

  const stop = useCallback(() => {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setStatus("off");
    setPosition(null);
  }, []);

  const start = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setStatus("unavailable");
      return;
    }
    if (watchId.current != null) return;
    setStatus("locating");
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setStatus("on");
      },
      (err) => {
        if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
        setStatus(err.code === 1 ? "denied" : "unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    );
  }, []);

  useEffect(
    () => () => {
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    },
    []
  );

  return { position, status, start, stop };
}
