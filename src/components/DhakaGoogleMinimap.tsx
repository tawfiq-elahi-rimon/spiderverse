import { APIProvider, AdvancedMarker, Map as GoogleMap, useMap } from '@vis.gl/react-google-maps';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Maximize2 } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import {
  ALL_METRO_STATIONS,
  DHAKA_CENTER,
  getUnlockedStations,
} from '../game/courses';
import type { BossMapPoint, LiveTrainMapPoint } from '../game/types';

interface DhakaGoogleMinimapProps {
  playerLat: number;
  playerLng: number;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  distanceFromCenterM: number;
  unlockedRadiusM: number;
  playerLevel: number;
  nearBoundary: boolean;
  neighborhoodLabel: string;
  liveTrains: LiveTrainMapPoint[];
  bossMarkers?: BossMapPoint[];
  quotaExceeded: boolean;
  onOpenFullMap: () => void;
}

const MAPS_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

interface MinimalGooglePolyline {
  setMap: (map: unknown) => void;
  setPath?: (path: Array<{ lat: number; lng: number }>) => void;
}

interface MinimalGoogleCircle {
  setMap: (map: unknown) => void;
  setRadius?: (radius: number) => void;
}

interface MinimalGoogleMapsWindow {
  google?: {
    maps?: {
      Polyline: new (opts: Record<string, unknown>) => MinimalGooglePolyline;
      Circle: new (opts: Record<string, unknown>) => MinimalGoogleCircle;
    };
  };
}

function DhakaMapOverlays({
  unlockedRadiusM,
  playerLevel,
}: {
  unlockedRadiusM: number;
  playerLevel: number;
}) {
  const map = useMap();
  const overlaysRef = useRef<{
    fullMrtLine?: MinimalGooglePolyline;
    unlockedMrtLine?: MinimalGooglePolyline;
    boundaryCircle?: MinimalGoogleCircle;
  }>({});

  useEffect(() => {
    const gMaps = (window as unknown as MinimalGoogleMapsWindow).google?.maps;
    if (!map || !gMaps) return;

    const fullPath = ALL_METRO_STATIONS.map((s) => ({ lat: s.lat, lng: s.lng }));
    const unlockedPath = getUnlockedStations(playerLevel).map((s) => ({ lat: s.lat, lng: s.lng }));

    const fullMrtLine = new gMaps.Polyline({
      path: fullPath,
      geodesic: true,
      strokeColor: '#94a3b8',
      strokeOpacity: 0.65,
      strokeWeight: 2.2,
      map,
    });

    const unlockedMrtLine = new gMaps.Polyline({
      path: unlockedPath,
      geodesic: true,
      strokeColor: '#f97316',
      strokeOpacity: 0.96,
      strokeWeight: 3.6,
      map,
    });

    const boundaryCircle = new gMaps.Circle({
      center: DHAKA_CENTER,
      radius: unlockedRadiusM,
      strokeColor: '#ea580c',
      strokeOpacity: 0.9,
      strokeWeight: 2.2,
      fillColor: '#f59e0b',
      fillOpacity: 0.05,
      clickable: false,
      map,
    });

    overlaysRef.current = { fullMrtLine, unlockedMrtLine, boundaryCircle };

    return () => {
      fullMrtLine.setMap(null);
      unlockedMrtLine.setMap(null);
      boundaryCircle.setMap(null);
      overlaysRef.current = {};
    };
  }, [map]);

  useEffect(() => {
    const { boundaryCircle, unlockedMrtLine } = overlaysRef.current;
    if (boundaryCircle?.setRadius) {
      boundaryCircle.setRadius(unlockedRadiusM);
    }
    if (unlockedMrtLine?.setPath) {
      unlockedMrtLine.setPath(getUnlockedStations(playerLevel).map((s) => ({ lat: s.lat, lng: s.lng })));
    }
  }, [unlockedRadiusM, playerLevel]);

  return null;
}

function PlayerFollowCamera({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.setCenter({ lat, lng });
  }, [map, lat, lng]);
  return null;
}

/**
 * Real zero-API-key Leaflet + OpenStreetMap circular live minimap showing actual Dhaka streets,
 * Bangla/English neighborhood names, MRT-6 route line, station dots, live Metro train markers,
 * directional player arrow, and dynamic Level-based unlock boundary ring!
 */
function DhakaLeafletMinimap({
  playerLat,
  playerLng,
  headingDeg,
  unlockedRadiusM,
  playerLevel,
  liveTrains,
  bossMarkers,
}: {
  playerLat: number;
  playerLng: number;
  headingDeg: number;
  unlockedRadiusM: number;
  playerLevel: number;
  liveTrains: LiveTrainMapPoint[];
  bossMarkers: BossMapPoint[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const boundaryRef = useRef<L.Circle | null>(null);
  const unlockedLineRef = useRef<L.Polyline | null>(null);
  const trainMarkersRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const bossMarkersRef = useRef<Map<string, L.CircleMarker>>(new Map());

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      center: [playerLat, playerLng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      touchZoom: false,
    });
    mapRef.current = map;

    L.tileLayer(OSM_TILE_URL, { maxZoom: 19 }).addTo(map);

    // Full MRT-6 corridor
    L.polyline(
      ALL_METRO_STATIONS.map((s) => [s.lat, s.lng] as L.LatLngExpression),
      { color: '#64748b', weight: 2.5, dashArray: '4 4', opacity: 0.75 },
    ).addTo(map);

    // Unlocked MRT-6 corridor
    const unlockedLine = L.polyline(
      getUnlockedStations(playerLevel).map((s) => [s.lat, s.lng] as L.LatLngExpression),
      { color: '#f97316', weight: 4, opacity: 0.95 },
    ).addTo(map);
    unlockedLineRef.current = unlockedLine;

    // Station dots
    for (const st of ALL_METRO_STATIONS) {
      L.circleMarker([st.lat, st.lng], {
        radius: st.unlockLevel <= playerLevel ? 4 : 3,
        fillColor: st.unlockLevel <= playerLevel ? '#f97316' : '#94a3b8',
        color: '#ffffff',
        weight: 1.5,
        fillOpacity: 1,
      }).addTo(map);
    }

    // Dynamic circular unlock boundary ring
    const boundary = L.circle([DHAKA_CENTER.lat, DHAKA_CENTER.lng], {
      radius: unlockedRadiusM,
      color: '#ea580c',
      weight: 2,
      dashArray: '5 4',
      fillColor: '#f59e0b',
      fillOpacity: 0.05,
      interactive: false,
    }).addTo(map);
    boundaryRef.current = boundary;

    const timer = window.setTimeout(() => map.invalidateSize(), 60);

    return () => {
      window.clearTimeout(timer);
      trainMarkersRef.current.clear();
      bossMarkersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([playerLat, playerLng], 15, { animate: false });

    if (boundaryRef.current) {
      boundaryRef.current.setRadius(unlockedRadiusM);
    }
    if (unlockedLineRef.current) {
      unlockedLineRef.current.setLatLngs(
        getUnlockedStations(playerLevel).map((s) => [s.lat, s.lng] as L.LatLngExpression),
      );
    }

    for (const tr of liveTrains) {
      const existing = trainMarkersRef.current.get(tr.id);
      if (existing) {
        existing.setLatLng([tr.lat, tr.lng]);
      } else {
        const marker = L.circleMarker([tr.lat, tr.lng], {
          radius: 4.5,
          fillColor: '#dc2626',
          color: '#ffffff',
          weight: 1.6,
          fillOpacity: 1,
        }).addTo(map);
        trainMarkersRef.current.set(tr.id, marker);
      }
    }

    // Sync Dr. Doom & Latverian Witch markers
    const activeBossIds = new Set<string>();
    for (const b of bossMarkers) {
      activeBossIds.add(b.id);
      const existing = bossMarkersRef.current.get(b.id);
      if (existing) {
        existing.setLatLng([b.lat, b.lng]);
      } else {
        const marker = L.circleMarker([b.lat, b.lng], {
          radius: b.kind === 'doom' ? 6 : 4.5,
          fillColor: b.kind === 'doom' ? '#10b981' : '#a855f7',
          color: '#ffffff',
          weight: 2,
          fillOpacity: 1,
        }).addTo(map);
        bossMarkersRef.current.set(b.id, marker);
      }
    }
    for (const [id, marker] of bossMarkersRef.current.entries()) {
      if (!activeBossIds.has(id)) {
        marker.remove();
        bossMarkersRef.current.delete(id);
      }
    }
  }, [playerLat, playerLng, unlockedRadiusM, playerLevel, liveTrains, bossMarkers]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full pointer-events-none" />
      {/* Center rotating Spider-Man directional arrow */}
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none z-[500]"
        style={{ transform: `rotate(${headingDeg}deg)` }}
      >
        <svg viewBox="0 0 24 24" className="w-5 h-5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
          <polygon
            points="12,2 20,20 12,15 4,20"
            fill="#e11d36"
            stroke="#ffffff"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}

export function DhakaGoogleMinimap({
  playerLat,
  playerLng,
  playerYaw,
  distanceFromCenterM,
  unlockedRadiusM,
  playerLevel,
  nearBoundary,
  neighborhoodLabel,
  liveTrains,
  bossMarkers = [],
  quotaExceeded,
  onOpenFullMap,
}: DhakaGoogleMinimapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const hasValidKey = Boolean(
    apiKey && apiKey.trim().length > 8 && !apiKey.includes('MY_GOOGLE_MAPS_API_KEY'),
  );
  const useLiveGoogleMaps = hasValidKey && !quotaExceeded;

  const headingDeg = useMemo(() => {
    const raw = 180 - (playerYaw * 180) / Math.PI;
    return ((raw % 360) + 360) % 360;
  }, [playerYaw]);

  const initialCenter = useMemo(() => ({ lat: playerLat, lng: playerLng }), []);

  return (
    <div
      className="pointer-events-none flex flex-col items-start gap-1.5"
      data-testid="dhaka-minimap"
    >
      {/* Real Live Dhaka Circular Mini-Map (Click to expand Full-Screen Map!) */}
      <button
        type="button"
        onClick={onOpenFullMap}
        title="Click to open Full-Screen Live Dhaka Map [M]"
        className={`pointer-events-auto relative w-[138px] h-[138px] sm:w-[158px] sm:h-[158px] rounded-full overflow-hidden border-2 shadow-[0_10px_28px_rgba(0,0,0,0.45)] bg-[#e8edf2] cursor-pointer text-left ${
          nearBoundary ? 'border-[#ef4444]' : 'border-white/90 hover:border-[#f59e0b]'
        }`}
      >
        {useLiveGoogleMaps ? (
          <APIProvider apiKey={apiKey!} language="en" region="BD">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              mapTypeId="roadmap"
              colorScheme="LIGHT"
              defaultCenter={initialCenter}
              defaultZoom={15}
              disableDefaultUI={true}
              gestureHandling="none"
              clickableIcons={false}
              internalUsageAttributionIds={MAPS_ATTRIBUTION_IDS}
              style={{ width: '100%', height: '100%' }}
            >
              <DhakaMapOverlays unlockedRadiusM={unlockedRadiusM} playerLevel={playerLevel} />
              <PlayerFollowCamera lat={playerLat} lng={playerLng} />

              {ALL_METRO_STATIONS.map((st) => {
                const unlocked = st.unlockLevel <= playerLevel;
                return (
                  <AdvancedMarker key={st.id} position={{ lat: st.lat, lng: st.lng }} title={st.name}>
                    <div
                      className={`rounded-full border shadow-sm ${
                        unlocked
                          ? 'w-2.5 h-2.5 bg-orange-500 border-white'
                          : 'w-2 h-2 bg-slate-400 border-white'
                      }`}
                    />
                  </AdvancedMarker>
                );
              })}

              {liveTrains.map((tr) => (
                <AdvancedMarker key={tr.id} position={{ lat: tr.lat, lng: tr.lng }} zIndex={40}>
                  <div className="w-2.5 h-2.5 rounded-sm bg-red-600 border border-white shadow" />
                </AdvancedMarker>
              ))}

              {bossMarkers.map((b) => (
                <AdvancedMarker key={b.id} position={{ lat: b.lat, lng: b.lng }} zIndex={48} title={b.label}>
                  <div
                    className={`rounded-full border-2 border-white shadow-md ${
                      b.kind === 'doom'
                        ? 'w-3.5 h-3.5 bg-emerald-500 shadow-[0_0_8px_#10b981]'
                        : 'w-2.5 h-2.5 bg-purple-500 shadow-[0_0_6px_#a855f7]'
                    }`}
                  />
                </AdvancedMarker>
              ))}

              <AdvancedMarker position={{ lat: playerLat, lng: playerLng }} zIndex={50}>
                <div
                  style={{ transform: `rotate(${headingDeg}deg)` }}
                  className="w-5 h-5 flex items-center justify-center"
                >
                  <svg viewBox="0 0 24 24" className="w-5 h-5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                    <polygon
                      points="12,2 20,20 12,15 4,20"
                      fill="#e11d36"
                      stroke="#ffffff"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>
        ) : (
          <DhakaLeafletMinimap
            playerLat={playerLat}
            playerLng={playerLng}
            headingDeg={headingDeg}
            unlockedRadiusM={unlockedRadiusM}
            playerLevel={playerLevel}
            liveTrains={liveTrains}
            bossMarkers={bossMarkers}
          />
        )}

        {/* Crisp N compass tick */}
        <div className="absolute top-1 left-1/2 -translate-x-1/2 z-[600] px-1.5 rounded bg-white/95 border border-slate-300 text-[9px] font-bold tracking-wider text-slate-900 shadow-sm pointer-events-none">
          N
        </div>
      </button>

      {/* Compact Full-Screen Live Map Button directly underneath minimap */}
      <button
        type="button"
        onClick={onOpenFullMap}
        data-testid="open-fullscreen-map-btn"
        className="pointer-events-auto flex items-center justify-center gap-1.5 w-[138px] sm:w-[158px] py-1 px-2.5 rounded-[4px] bg-[#080d18]/92 hover:bg-[#131c30] border border-white/20 hover:border-[#f59e0b]/70 text-[10px] font-bold tracking-wider text-white shadow-lg transition-colors cursor-pointer"
      >
        <Maximize2 className="w-3 h-3 text-[#f59e0b]" />
        <span>বড় ম্যাপ · Full Map (M)</span>
      </button>

      {/* Compact Editorial Dhaka Neighborhood & Dynamic Level Radius Readout */}
      <div className="pointer-events-none bg-[#080d18]/90 border border-white/15 rounded-[4px] px-2.5 py-1.5 shadow-lg max-w-[205px]">
        <div className="text-[10px] font-bold tracking-[0.14em] uppercase text-[#f59e0b] truncate">
          {neighborhoodLabel}
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5 text-[10px] font-mono text-white/75">
          <span>
            {playerLat.toFixed(4)}°N, {playerLng.toFixed(4)}°E
          </span>
        </div>
        <div className="text-[9px] font-semibold tracking-wider uppercase mt-0.5 text-white/60">
          ZONE LV {playerLevel}:{' '}
          <span className={nearBoundary ? 'text-rose-400 font-bold' : 'text-emerald-300'}>
            {(distanceFromCenterM / 1000).toFixed(2)} / {(unlockedRadiusM / 1000).toFixed(2)} KM
          </span>
        </div>
      </div>
    </div>
  );
}
