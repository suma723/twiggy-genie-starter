"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { CITY_BOUNDS, isPointWithinCity, type CityName } from "../lib/api";

interface LocationPickerProps {
  city: string;
  lat: number | null;
  lng: number | null;
  onChange: (coords: { lat: number; lng: number }) => void;
}

const PIN_ICON = L.divIcon({
  className: "twiggy-map-pin",
  html: `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M14 1C6.82 1 1 6.82 1 14c0 9.75 13 21 13 21s13-11.25 13-21C27 6.82 21.18 1 14 1z" fill="#C62828" stroke="#FFFDF7" stroke-width="2"/>
    <circle cx="14" cy="14" r="5" fill="#F2B705"/>
  </svg>`,
  iconSize: [28, 36],
  iconAnchor: [14, 35],
});

export function LocationPicker({ city, lat, lng, onChange }: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const cityRef = useRef(city);
  const onChangeRef = useRef(onChange);
  const [locStatus, setLocStatus] = useState<string | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    cityRef.current = city;
  }, [city]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const bounds = CITY_BOUNDS[city as CityName] ?? CITY_BOUNDS.Bengaluru;
  const activeLat = lat ?? bounds.centerLat;
  const activeLng = lng ?? bounds.centerLng;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [activeLat, activeLng],
      zoom: 12,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([activeLat, activeLng], {
      draggable: true,
      icon: PIN_ICON,
    }).addTo(map);

    const applyPoint = (nextLat: number, nextLng: number) => {
      const targetCity = cityRef.current;
      const roundedLat = Number(nextLat.toFixed(5));
      const roundedLng = Number(nextLng.toFixed(5));
      if (!isPointWithinCity(targetCity, roundedLat, roundedLng)) {
        setLocError(
          `That pin is outside ${targetCity}. Please pick a location inside ${targetCity}.`,
        );
        setLocStatus(null);
        return false;
      }
      setLocError(null);
      setLocStatus(`Pin set at ${roundedLat}, ${roundedLng}`);
      marker.setLatLng([roundedLat, roundedLng]);
      onChangeRef.current({ lat: roundedLat, lng: roundedLng });
      return true;
    };

    map.on("click", (ev: L.LeafletMouseEvent) => {
      applyPoint(ev.latlng.lat, ev.latlng.lng);
    });

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      if (!applyPoint(pos.lat, pos.lng)) {
        const b = CITY_BOUNDS[cityRef.current as CityName] ?? CITY_BOUNDS.Bengaluru;
        marker.setLatLng([b.centerLat, b.centerLng]);
      }
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Intentionally initialize map once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    const targetLat = lat ?? bounds.centerLat;
    const targetLng = lng ?? bounds.centerLng;
    marker.setLatLng([targetLat, targetLng]);
    map.setView([targetLat, targetLng], map.getZoom());
  }, [city, lat, lng, bounds.centerLat, bounds.centerLng]);

  function handleUseMyLocation() {
    setLocError(null);
    setLocStatus(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocError("Geolocation is not supported in this browser. Click the map to drop a pin.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const roundedLat = Number(pos.coords.latitude.toFixed(5));
        const roundedLng = Number(pos.coords.longitude.toFixed(5));
        if (!isPointWithinCity(city, roundedLat, roundedLng)) {
          setLocError(
            `Your current location (${roundedLat}, ${roundedLng}) is outside ${city}. Switch your city or drop a pin inside ${city}.`,
          );
          return;
        }
        onChange({ lat: roundedLat, lng: roundedLng });
        markerRef.current?.setLatLng([roundedLat, roundedLng]);
        mapRef.current?.setView([roundedLat, roundedLng], 14);
        setLocStatus(`Location set to ${roundedLat}, ${roundedLng}`);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocError("Location permission denied. You can click the map or type your address.");
        } else {
          setLocError("Could not detect your location. Click the map or type your address.");
        }
      },
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }

  return (
    <div className="field">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
          flexWrap: "wrap",
        }}
      >
        <label>Delivery pin on map (used for ETA)</label>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={handleUseMyLocation}
          disabled={locating}
        >
          {locating ? "Locating..." : "Use my location"}
        </button>
      </div>

      <div
        ref={containerRef}
        className="location-map"
        aria-label={`Delivery map for ${city}`}
      />

      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.78rem" }}>
        <span className="muted">
          {lat !== null && lng !== null
            ? `Saved pin: ${lat.toFixed(5)}, ${lng.toFixed(5)}`
            : `Click the map or drag the pin inside ${city}.`}
        </span>
        {locStatus && <span style={{ color: "var(--success)" }}>{locStatus}</span>}
      </div>

      {locError && (
        <span role="alert" className="field-error">
          {locError}
        </span>
      )}
    </div>
  );
}
