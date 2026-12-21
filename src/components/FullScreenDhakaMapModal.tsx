import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, Crosshair, Layers, Minus, Plus, Satellite } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ALL_METRO_STATIONS, DHAKA_CENTER } from '../game/courses';
import type { LiveTrainMapPoint } from '../game/types';

interface FullScreenDhakaMapModalProps {
  playerLat: number;
  playerLng: number;
  playerYaw: number;
  unlockedRadiusM: number;
  playerLevel: number;
  liveTrains: LiveTrainMapPoint[];
  onClose: () => void;
}

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ESRI_SAT_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export function FullScreenDhakaMapModal({
  playerLat,
  playerLng,
  playerYaw,
  unlockedRadiusM,
  playerLevel,
  liveTrains,
  onClose,
}: FullScreenDhakaMapModalProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const osmLayerRef = useRef<L.TileLayer | null>(null);
  const satLayerRef = useRef<L.TileLayer | null>(null);
  const playerMarkerRef = useRef<L.Marker | null>(null);
  const trainMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const boundaryCircleRef = useRef<L.Circle | null>(null);

  const [layerMode, setLayerMode] = useState<'map' | 'satellite'>('map');

  const headingDeg = (((180 - (playerYaw * 180) / Math.PI) % 360) + 360) % 360;

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [playerLat, playerLng],
      zoom: 13,
      minZoom: 11,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: true,
    });
    mapRef.current = map;

    const osmLayer = L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });
    const satLayer = L.tileLayer(ESRI_SAT_TILE_URL, {
      maxZoom: 18,
      attribution: '&copy; Esri World Imagery',
    });
    osmLayer.addTo(map);
    osmLayerRef.current = osmLayer;
    satLayerRef.current = satLayer;

    // Signature Dhaka Metro MRT-6 orange route corridor
    const mrtCoords: L.LatLngExpression[] = ALL_METRO_STATIONS.map((s) => [s.lat, s.lng]);
    L.polyline(mrtCoords, {
      color: '#f97316',
      weight: 5,
      opacity: 0.92,
      lineJoin: 'round',
    }).addTo(map);

    // Numbered orange MRT-6 Station badges (matching Reference Image 8!)
    ALL_METRO_STATIONS.forEach((st, idx) => {
      const unlocked = st.unlockLevel <= playerLevel;
      const badgeIcon = L.divIcon({
        className: 'mrt-station-badge',
        html: `<div style="
          width:22px;height:22px;border-radius:4px;
          background:${unlocked ? '#f97316' : '#64748b'};
          border:2px solid #ffffff;color:#ffffff;
          font-size:11px;font-weight:800;
          display:flex;align-items:center;justify-content:center;
          box-shadow:0 2px 6px rgba(0,0,0,0.45);
        ">${idx + 1}</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });

      L.marker([st.lat, st.lng], { icon: badgeIcon })
        .bindTooltip(
          `<strong>${idx + 1}. ${st.bnName} (${st.name})</strong><br/>${
            unlocked ? 'আনলকড · Unlocked' : `লেভেল ${st.unlockLevel} এ আনলক`
          }`,
          { direction: 'right', offset: [10, 0] },
        )
        .addTo(map);
    });

    // Dynamic Level-based circular playable boundary ring
    const boundaryCircle = L.circle([DHAKA_CENTER.lat, DHAKA_CENTER.lng], {
      radius: unlockedRadiusM,
      color: '#ea580c',
      weight: 2.5,
      dashArray: '8 6',
      fillColor: '#f59e0b',
      fillOpacity: 0.06,
      interactive: false,
    }).addTo(map);
    boundaryCircleRef.current = boundaryCircle;

    // Spider-Man live glowing position marker
    const heroIcon = L.divIcon({
      className: 'hero-live-marker',
      html: `<div style="display:flex;align-items:center;gap:4px;transform:translate(-14px,-14px);">
        <div style="width:28px;height:28px;border-radius:9999px;background:#e11d36;border:2.5px solid #ffffff;box-shadow:0 0 14px rgba(225,29,54,0.85);display:flex;align-items:center;justify-content:center;transform:rotate(${headingDeg}deg);">
          <svg width="16" height="16" viewBox="0 0 24 24"><polygon points="12,3 20,19 12,15 4,19" fill="#ffffff"/></svg>
        </div>
      </div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    const playerMarker = L.marker([playerLat, playerLng], {
      icon: heroIcon,
      zIndexOffset: 900,
    })
      .bindTooltip('স্পাইডার-ম্যান · Spider-Man (Live)', { direction: 'top' })
      .addTo(map);
    playerMarkerRef.current = playerMarker;

    // Ensure proper layout sizing after mount
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 60);

    return () => {
      window.clearTimeout(resizeTimer);
      trainMarkersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch between OpenStreetMap (ম্যাপ) & Esri World Imagery (উপগ্রহ)
  useEffect(() => {
    const map = mapRef.current;
    const osm = osmLayerRef.current;
    const sat = satLayerRef.current;
    if (!map || !osm || !sat) return;
    if (layerMode === 'map') {
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (!map.hasLayer(osm)) osm.addTo(map);
    } else {
      if (map.hasLayer(osm)) map.removeLayer(osm);
      if (!map.hasLayer(sat)) sat.addTo(map);
    }
  }, [layerMode]);

  // Live updates for Spider-Man marker, boundary radius, and moving Dhaka Metro trains
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (playerMarkerRef.current) {
      playerMarkerRef.current.setLatLng([playerLat, playerLng]);
      const heroIcon = L.divIcon({
        className: 'hero-live-marker',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#e11d36;border:2.5px solid #ffffff;box-shadow:0 0 14px rgba(225,29,54,0.85);display:flex;align-items:center;justify-content:center;transform:rotate(${headingDeg}deg);">
          <svg width="16" height="16" viewBox="0 0 24 24"><polygon points="12,3 20,19 12,15 4,19" fill="#ffffff"/></svg>
        </div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      playerMarkerRef.current.setIcon(heroIcon);
    }

    if (boundaryCircleRef.current) {
      boundaryCircleRef.current.setRadius(unlockedRadiusM);
    }

    for (const tr of liveTrains) {
      const existing = trainMarkersRef.current.get(tr.id);
      const badgeHtml = `<div style="
        display:inline-flex;align-items:center;gap:4px;
        padding:3px 8px;border-radius:5px;
        background:#dc2626;border:2px solid #ffffff;color:#ffffff;
        font-size:11px;font-weight:800;white-space:nowrap;
        box-shadow:0 3px 10px rgba(0,0,0,0.45);
      ">🚇 মেট্রো ${tr.speedKmh > 0 ? `· ${tr.speedKmh} km/h` : '· থামানো'}</div>`;

      if (existing) {
        existing.setLatLng([tr.lat, tr.lng]);
        existing.setIcon(
          L.divIcon({
            className: 'mrt-live-train-badge',
            html: badgeHtml,
            iconSize: [110, 26],
            iconAnchor: [55, 13],
          }),
        );
      } else {
        const marker = L.marker([tr.lat, tr.lng], {
          zIndexOffset: 750,
          icon: L.divIcon({
            className: 'mrt-live-train-badge',
            html: badgeHtml,
            iconSize: [110, 26],
            iconAnchor: [55, 13],
          }),
        }).addTo(map);
        trainMarkersRef.current.set(tr.id, marker);
      }
    }
  }, [playerLat, playerLng, headingDeg, unlockedRadiusM, liveTrains]);

  const handleZoomIn = () => mapRef.current?.zoomIn();
  const handleZoomOut = () => mapRef.current?.zoomOut();
  const handleCenterOnHero = () => mapRef.current?.setView([playerLat, playerLng], 15, { animate: true });

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[#090d16] text-white"
      data-testid="fullscreen-dhaka-map"
    >
      {/* Dark Editorial Header Bar (matching Reference Image 8!) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#0c111d] border-b border-white/15">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            data-testid="close-fullscreen-map"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-white/8 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>ফিরে যান / Back</span>
          </button>
          <div className="h-5 w-px bg-white/15 hidden sm:block" />
          <h2 className="text-sm sm:text-base font-bold tracking-wide text-white">
            ঢাকা মেট্রো ও স্পাইডারভার্স লাইভ ম্যাপ
          </h2>
        </div>

        {/* Route & Live Marker Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-white/80">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-1 rounded bg-[#f97316]" />
            ঢাকা মেট্রো MRT-6 (২১.৩ কিমি)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#dc2626] border border-white" />
            লাইভ মেট্রো ({liveTrains.length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#e11d36] border border-white" />
            স্পাইডার-ম্যান
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#fbbf24]">
            LV {playerLevel} · {(unlockedRadiusM / 1000).toFixed(2)} KM জোন
          </span>
        </div>
      </div>

      {/* Full-Screen Interactive Leaflet Map Canvas */}
      <div className="relative flex-1 w-full h-full">
        <div ref={mapContainerRef} className="w-full h-full" />

        {/* Top-Left Custom Zoom + Map / Satellite Toggle Controls (matching Reference Image 8!) */}
        <div className="absolute top-3 left-3 z-[1000] flex items-start gap-2">
          <div className="flex flex-col rounded-[5px] overflow-hidden border border-slate-300 shadow-lg bg-white text-slate-900">
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Zoom In"
              className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 border-b border-slate-200 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Zoom Out"
              className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center rounded-[5px] overflow-hidden bg-[#141923]/95 border border-white/20 shadow-lg p-0.5">
            <button
              type="button"
              onClick={() => setLayerMode('map')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-bold transition-colors cursor-pointer ${
                layerMode === 'map'
                  ? 'bg-[#f59e0b]/20 text-[#fbbf24] border-b-2 border-[#f59e0b]'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>ম্যাপ / Map</span>
            </button>
            <button
              type="button"
              onClick={() => setLayerMode('satellite')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-bold transition-colors cursor-pointer ${
                layerMode === 'satellite'
                  ? 'bg-[#f59e0b]/20 text-[#fbbf24] border-b-2 border-[#f59e0b]'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <Satellite className="w-3.5 h-3.5" />
              <span>উপগ্রহ / Satellite</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCenterOnHero}
            title="Center on Spider-Man"
            className="flex items-center gap-1.5 h-9 px-3 rounded-[5px] bg-[#141923]/95 hover:bg-[#1e2636] border border-white/20 text-xs font-semibold text-white shadow-lg cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#e11d36]" />
            <span className="hidden sm:inline">আমার অবস্থান</span>
          </button>
        </div>
      </div>
    </div>
  );
}
