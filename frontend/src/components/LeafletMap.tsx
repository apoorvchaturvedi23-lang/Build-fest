import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LocationSummary, RouteStop } from "../types";

const PRIORITY_COLORS: Record<string, string> = {
  Critical: "#FB7185",
  High: "#FBBF24",
  Moderate: "#22D3EE",
  Low: "#34D399",
};

interface LeafletMapProps {
  locations: LocationSummary[];
  selectedId?: number | null;
  onSelectLocation?: (loc: LocationSummary) => void;
  routeStops?: RouteStop[];
  heightClass?: string;
}

export function LeafletMap({
  locations,
  selectedId,
  onSelectLocation,
  routeStops,
  heightClass = "h-[440px]",
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [12.9716, 77.5946],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const bounds: [number, number][] = [];
    locations.forEach((loc) => {
      const color = PRIORITY_COLORS[loc.latest_priority_level || "Moderate"] || "#06B6D4";
      const isSelected = loc.id === selectedId;
      bounds.push([loc.latitude, loc.longitude]);

      const marker = L.circleMarker([loc.latitude, loc.longitude], {
        radius: isSelected ? 11 : 7,
        color: isSelected ? "#FFFFFF" : color,
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.85,
      });

      marker.bindPopup(
        `<div style="min-width:170px">
          <div style="font-weight:700;color:#22D3EE">${loc.code}</div>
          <div style="font-size:12px;margin-top:2px">${loc.name}</div>
          <div style="font-size:11px;color:#94A3B8;margin-top:4px">${loc.district} · Priority: <b>${loc.latest_priority_level ?? "N/A"}</b> (${loc.latest_priority_score ?? "-"})</div>
        </div>`
      );

      marker.on("click", () => {
        onSelectLocation?.(loc);
      });

      marker.addTo(group);
    });

    if (routeStops && routeStops.length > 1) {
      const coords = routeStops.map((s) => [s.latitude, s.longitude] as [number, number]);
      L.polyline(coords, { color: "#22D3EE", weight: 3, dashArray: "6 6", opacity: 0.9 }).addTo(group);
      routeStops.forEach((stop) => {
        L.circleMarker([stop.latitude, stop.longitude], {
          radius: 10,
          color: "#22D3EE",
          weight: 2,
          fillColor: "#0D1322",
          fillOpacity: 0.9,
        })
          .bindTooltip(`Stop #${stop.order}: ${stop.location_code}`, { permanent: false })
          .addTo(group);
      });
    }

    if (bounds.length > 0 && !selectedId) {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
    }
  }, [locations, selectedId, routeStops, onSelectLocation]);

  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-slate-700/60 ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap gap-2 rounded-lg border border-slate-700/70 bg-[#070B14]/90 px-2.5 py-1.5 text-[11px] text-slate-300">
        {Object.entries(PRIORITY_COLORS).map(([label, hex]) => (
          <span key={label} className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: hex }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
