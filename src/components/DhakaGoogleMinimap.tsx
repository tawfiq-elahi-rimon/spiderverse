import { APIProvider, AdvancedMarker, Map as GoogleMap, useMap } from '@vis.gl/react-google-maps';
import { useEffect, useMemo, useRef } from 'react';
import {
  ALL_METRO_STATIONS,
  DHAKA_CENTER,
  getUnlockedStations,
} from '../game/courses';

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
  quotaExceeded: boolean;
}

const MAPS_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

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

/**
 * Imperative Google Maps overlays: MRT Line 6 corridor polyline + dynamic Level-based circular Dhaka boundary.
 * Stored in useRef (never useState) and cleanly detached on unmount.
 */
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
      strokeColor: '#059669',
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

  // Smoothly update dynamic boundary radius & unlocked MRT-6 polyline as player levels up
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

/**
 * Smoothly keeps the live Google Roadmap centered on the hero's real-time Dhaka GPS coordinates.
 */
function PlayerFollowCamera({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.setCenter({ lat, lng });
  }, [map, lat, lng]);
  return null;
}

/**
 * Clean light/white minimalist Dhaka street-map fallback (matches Google Maps Roadmap look — NO dark radar or satellite).
 */
function DhakaFallbackRoadmap({
  playerX,
  playerZ,
  headingDeg,
  unlockedRadiusM,
  playerLevel,
  nearBoundary,
}: {
  playerX: number;
  playerZ: number;
  headingDeg: number;
  unlockedRadiusM: number;
  playerLevel: number;
  nearBoundary: boolean;
}) {
  const scale = 68 / 1150;
  const cx = 80;
  const cy = 80;

  const toLocal = (wx: number, wz: number) => ({
    x: cx + (wx - playerX) * scale,
    y: cy + (wz - playerZ) * scale,
  });

  const centerPt = toLocal(0, 0);
  const boundaryR = unlockedRadiusM * scale;

  const unlockedStations = getUnlockedStations(playerLevel);
  const stationPoints = ALL_METRO_STATIONS.map((s) => ({
    ...s,
    unlocked: s.unlockLevel <= playerLevel,
    pt: toLocal(s.x, s.z),
  }));

  const fullPolyline = stationPoints.map((s) => `${s.pt.x.toFixed(1)},${s.pt.y.toFixed(1)}`).join(' ');
  const unlockedPolyline = unlockedStations
    .map((s) => {
      const pt = toLocal(s.x, s.z);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 160 160" className="w-full h-full bg-[#f3f5f8]">
      {/* Clean white Dhaka arterial street grid on light roadmap background */}
      <g stroke="#ffffff" strokeWidth="3">
        <line x1="0" y1="36" x2="160" y2="36" />
        <line x1="0" y1="80" x2="160" y2="80" />
        <line x1="0" y1="124" x2="160" y2="124" />
        <line x1="36" y1="0" x2="36" y2="160" />
        <line x1="80" y1="0" x2="80" y2="160" />
        <line x1="124" y1="0" x2="124" y2="160" />
      </g>
      <g stroke="#dce3ec" strokeWidth="1">
        <line x1="0" y1="36" x2="160" y2="36" />
        <line x1="0" y1="80" x2="160" y2="80" />
        <line x1="0" y1="124" x2="160" y2="124" />
        <line x1="36" y1="0" x2="36" y2="160" />
        <line x1="80" y1="0" x2="80" y2="160" />
        <line x1="124" y1="0" x2="124" y2="160" />
      </g>

      {/* Agargaon Lake (soft roadmap water blue) */}
      {(() => {
        const lk = toLocal(620, 880);
        return (
          <ellipse
            cx={lk.x}
            cy={lk.y}
            rx={15}
            ry={18}
            fill="#aadaff"
            stroke="#7ec4fa"
            strokeWidth="1"
          />
        );
      })()}

      {/* Old Tejgaon Airfield green park patch */}
      {(() => {
        const tf = toLocal(980, 1520);
        return (
          <rect
            x={tf.x - 14}
            y={tf.y - 40}
            width="28"
            height="80"
            fill="#cbeac5"
            stroke="#9cd792"
            strokeWidth="1"
            transform={`rotate(-8 ${tf.x} ${tf.y})`}
          />
        );
      })()}

      {/* Dynamic circular unlock boundary ring */}
      <circle
        cx={centerPt.x}
        cy={centerPt.y}
        r={boundaryR}
        fill="none"
        stroke={nearBoundary ? '#dc2626' : '#ea580c'}
        strokeWidth="1.8"
        strokeDasharray="4 3"
      />

      {/* Full future MRT Line 6 corridor */}
      <polyline
        points={fullPolyline}
        fill="none"
        stroke="#94a3b8"
        strokeWidth="2"
        strokeDasharray="3 3"
      />

      {/* Unlocked MRT Line 6 corridor (crisp Dhaka Metro emerald) */}
      <polyline
        points={unlockedPolyline}
        fill="none"
        stroke="#059669"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Metro Station dots */}
      {stationPoints.map((st) => (
        <g key={st.id}>
          <circle
            cx={st.pt.x}
            cy={st.pt.y}
            r={st.unlocked ? '3.4' : '2.3'}
            fill={st.unlocked ? '#ffffff' : '#cbd5e1'}
            stroke={st.unlocked ? '#047857' : '#64748b'}
            strokeWidth="1.4"
          />
        </g>
      ))}

      {/* Rotating Hero directional arrow at center */}
      <g transform={`translate(${cx}, ${cy}) rotate(${headingDeg})`}>
        <polygon points="0,-10 6,7 0,3.5 -6,7" fill="#e11d36" stroke="#ffffff" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

export function DhakaGoogleMinimap({
  playerLat,
  playerLng,
  playerX,
  playerZ,
  playerYaw,
  distanceFromCenterM,
  unlockedRadiusM,
  playerLevel,
  nearBoundary,
  neighborhoodLabel,
  quotaExceeded,
}: DhakaGoogleMinimapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const hasValidKey = Boolean(apiKey && apiKey.trim().length > 8 && !apiKey.includes('MY_GOOGLE_MAPS_API_KEY'));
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
      {/* Clean Light Standard Google Roadmap Circular Mini-Map (NO satellite view!) */}
      <div
        className={`relative w-[138px] h-[138px] sm:w-[158px] sm:h-[158px] rounded-full overflow-hidden border-2 shadow-[0_10px_28px_rgba(0,0,0,0.45)] bg-[#f3f5f8] ${
          nearBoundary ? 'border-[#ef4444]' : 'border-white/90'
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

              {/* Elevated Dhaka Metro Rail (MRT-6) Station Pins */}
              {ALL_METRO_STATIONS.map((st) => {
                const unlocked = st.unlockLevel <= playerLevel;
                return (
                  <AdvancedMarker key={st.id} position={{ lat: st.lat, lng: st.lng }} title={st.name}>
                    <div
                      className={`rounded-full border shadow-sm ${
                        unlocked
                          ? 'w-2.5 h-2.5 bg-emerald-600 border-white'
                          : 'w-2 h-2 bg-slate-400 border-white'
                      }`}
                    />
                  </AdvancedMarker>
                );
              })}

              {/* Real-time rotating hero directional arrow */}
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
          <DhakaFallbackRoadmap
            playerX={playerX}
            playerZ={playerZ}
            headingDeg={headingDeg}
            unlockedRadiusM={unlockedRadiusM}
            playerLevel={playerLevel}
            nearBoundary={nearBoundary}
          />
        )}

        {/* Crisp N compass tick */}
        <div className="absolute top-1 left-1/2 -translate-x-1/2 px-1.5 rounded bg-white/95 border border-slate-300 text-[9px] font-bold tracking-wider text-slate-900 shadow-sm">
          N
        </div>
      </div>

      {/* Compact Editorial Dhaka Neighborhood & Dynamic Level Radius Readout */}
      <div className="bg-[#080d18]/90 border border-white/15 rounded-[4px] px-2.5 py-1.5 shadow-lg max-w-[205px]">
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
          <span className={nearBoundary ? 'text-[#ff5252]' : 'text-emerald-300'}>
            {(distanceFromCenterM / 1000).toFixed(2)} / {(unlockedRadiusM / 1000).toFixed(2)} KM
          </span>
        </div>
      </div>
    </div>
  );
}
