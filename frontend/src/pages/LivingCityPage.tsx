import React, { Component, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  Camera,
  Eye,
  Layers,
  Map as MapIcon,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Waves,
  Wrench,
} from "lucide-react";
import { api } from "../api/client";
import { AIBadge, InfoBanner, PriorityBadge, SyntheticBadge } from "../components/Badges";
import { LeafletMap } from "../components/LeafletMap";
import { Button, Card, FilterChip } from "../components/ui";
import type { Inspection, LocationSummary, PageKey } from "../types";

type CityMode = "normal" | "xray" | "flow" | "priority";

const PRIO_HEX: Record<string, string> = {
  Critical: "#FB7185",
  High: "#FBBF24",
  Moderate: "#22D3EE",
  Low: "#34D399",
};

const CITY_BUILDINGS: { x: number; z: number; w: number; d: number; h: number }[] = [
  { x: -16, z: -15, w: 4.2, d: 4.0, h: 6.5 },
  { x: -9, z: -15, w: 3.6, d: 3.8, h: 9.2 },
  { x: -2, z: -15, w: 4.0, d: 3.4, h: 4.5 },
  { x: 6, z: -15, w: 4.5, d: 4.2, h: 11.4 },
  { x: 14, z: -15, w: 4.2, d: 3.6, h: 7.0 },
  { x: -16, z: -7, w: 3.8, d: 4.2, h: 8.1 },
  { x: -9, z: -7, w: 4.2, d: 3.6, h: 12.6 },
  { x: 5, z: -7, w: 4.0, d: 4.0, h: 8.8 },
  { x: 14, z: -7, w: 4.4, d: 4.0, h: 10.2 },
  { x: -16, z: 4, w: 4.4, d: 3.8, h: 5.8 },
  { x: -9, z: 4, w: 3.8, d: 4.2, h: 7.6 },
  { x: 5, z: 4, w: 4.2, d: 3.8, h: 9.6 },
  { x: 14, z: 4, w: 3.8, d: 4.2, h: 6.2 },
  { x: -15, z: 13, w: 4.6, d: 3.6, h: 6.4 },
  { x: -7, z: 13, w: 4.0, d: 4.0, h: 8.4 },
  { x: 6, z: 13, w: 4.4, d: 3.8, h: 10.8 },
  { x: 14, z: 13, w: 4.0, d: 4.0, h: 5.2 },
];

const UNDERGROUND_PIPES: { from: [number, number, number]; to: [number, number, number] }[] = [
  { from: [-18, -1.3, -4], to: [18, -1.3, -4] },
  { from: [-16, -1.3, 12], to: [16, -1.3, 16] },
  { from: [-4, -1.3, -16], to: [-2, -1.3, 16] },
  { from: [8, -1.3, -14], to: [8, -1.3, 16] },
  { from: [-12, -1.3, -8], to: [14, -1.3, -14] },
];

function FlowParticles({ active }: { active: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const particles = useMemo(() => {
    const arr: { pipeIdx: number; offset: number; speed: number }[] = [];
    UNDERGROUND_PIPES.forEach((_, pipeIdx) => {
      for (let i = 0; i < 6; i++) {
        arr.push({ pipeIdx, offset: i / 6, speed: 0.16 + (pipeIdx % 3) * 0.04 });
      }
    });
    return arr;
  }, []);

  useFrame(({ clock }) => {
    if (!active || !groupRef.current) return;
    const t = clock.getElapsedTime();
    groupRef.current.children.forEach((child, idx) => {
      const p = particles[idx];
      if (!p) return;
      const seg = UNDERGROUND_PIPES[p.pipeIdx];
      const u = (p.offset + t * p.speed) % 1;
      child.position.set(
        THREE.MathUtils.lerp(seg.from[0], seg.to[0], u),
        0.18,
        THREE.MathUtils.lerp(seg.from[2], seg.to[2], u)
      );
    });
  });

  if (!active) return null;
  return (
    <group ref={groupRef}>
      {particles.map((_, idx) => (
        <mesh key={idx}>
          <sphereGeometry args={[0.24, 10, 10]} />
          <meshStandardMaterial color="#22D3EE" emissive="#06B6D4" emissiveIntensity={1.6} />
        </mesh>
      ))}
    </group>
  );
}

function DrainMarker({
  loc,
  selected,
  mode,
  onSelect,
}: {
  loc: LocationSummary;
  selected: boolean;
  mode: CityMode;
  onSelect: () => void;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const color =
    mode === "priority"
      ? PRIO_HEX[loc.latest_priority_level || "Moderate"]
      : loc.latest_priority_level === "Critical"
      ? "#FB7185"
      : "#22D3EE";

  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    if (loc.latest_priority_level === "Critical" || selected) {
      const s = 1 + Math.sin(clock.getElapsedTime() * 3.5) * 0.22;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group position={[loc.city_x, 0.08, loc.city_z]}>
      <mesh
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <cylinderGeometry args={[0.55, 0.6, 0.18, 16]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={selected ? 1.3 : 0.65}
          roughness={0.3}
        />
      </mesh>

      <mesh
        position={[0, selected ? 1.5 : 0.9, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <cylinderGeometry args={[0.07, 0.07, selected ? 2.8 : 1.7, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} transparent opacity={0.85} />
      </mesh>

      <mesh
        position={[0, selected ? 2.95 : 1.8, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <octahedronGeometry args={[selected ? 0.44 : 0.28, 0]} />
        <meshStandardMaterial color={selected ? "#F1F5F9" : color} emissive={color} emissiveIntensity={1.2} />
      </mesh>

      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.75, 1.05, 24]} />
        <meshBasicMaterial color={color} transparent opacity={mode === "priority" || selected ? 0.8 : 0.35} />
      </mesh>

      {selected && (
        <Html position={[0, 3.6, 0]} center distanceFactor={24}>
          <div className="pointer-events-none whitespace-nowrap rounded-lg border border-[#22D3EE] bg-[#080F1D]/95 px-2.5 py-1 text-[11px] font-semibold text-[#F1F5F9] shadow-lg">
            <span className="font-mono text-[#22D3EE]">{loc.code}</span> · {loc.latest_priority_score?.toFixed(0) ?? "-"}
          </div>
        </Html>
      )}
    </group>
  );
}

function PipeSegment({ from, to, visible }: { from: [number, number, number]; to: [number, number, number]; visible: boolean }) {
  if (!visible) return null;
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const mid = start.clone().add(end).multiplyScalar(0.5);
  const length = start.distanceTo(end);
  const dir = end.clone().sub(start).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);

  return (
    <mesh position={mid} quaternion={quat}>
      <cylinderGeometry args={[0.18, 0.18, length, 10]} />
      <meshStandardMaterial color="#06B6D4" emissive="#22D3EE" emissiveIntensity={0.6} transparent opacity={0.85} />
    </mesh>
  );
}

interface LayerVisibility {
  buildings: boolean;
  roads: boolean;
  pipes: boolean;
  markers: boolean;
  flow: boolean;
}

function CityScene({
  locations,
  selectedId,
  mode,
  layers,
  onSelect,
  controlsRef,
}: {
  locations: LocationSummary[];
  selectedId: number | null;
  mode: CityMode;
  layers: LayerVisibility;
  onSelect: (id: number) => void;
  controlsRef: React.MutableRefObject<any>;
}) {
  const isXray = mode === "xray";
  const isFlow = mode === "flow";

  return (
    <>
      <color attach="background" args={["#080F1D"]} />
      <fog attach="fog" args={["#080F1D", 38, 85]} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[18, 32, 16]} intensity={1.1} color="#F1F5F9" />
      <pointLight position={[-14, 14, -12]} intensity={0.7} color="#22D3EE" />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial color="#0B1424" transparent={isXray} opacity={isXray ? 0.35 : 1} roughness={0.9} />
      </mesh>
      <gridHelper args={[52, 26, "#24364B", "#16243A"]} position={[0, 0.01, 0]} />

      {layers.roads && (
        <>
          {[-11, -1, 9].map((zPos) => (
            <mesh key={`rz-${zPos}`} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, zPos]}>
              <planeGeometry args={[48, 2.8]} />
              <meshStandardMaterial color="#16243A" transparent={isXray} opacity={isXray ? 0.4 : 0.95} />
            </mesh>
          ))}
          {[-12.5, 0.5, 10.5].map((xPos) => (
            <mesh key={`rx-${xPos}`} rotation={[-Math.PI / 2, 0, 0]} position={[xPos, 0.025, 0]}>
              <planeGeometry args={[2.8, 48]} />
              <meshStandardMaterial color="#16243A" transparent={isXray} opacity={isXray ? 0.4 : 0.95} />
            </mesh>
          ))}
        </>
      )}

      {layers.buildings &&
        CITY_BUILDINGS.map((b, idx) => (
          <mesh key={idx} position={[b.x, b.h / 2, b.z]}>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshStandardMaterial
              color={isXray ? "#24364B" : "#111C2E"}
              emissive="#0B1424"
              emissiveIntensity={0.3}
              transparent={isXray}
              opacity={isXray ? 0.25 : 0.95}
              wireframe={isXray}
            />
          </mesh>
        ))}

      {UNDERGROUND_PIPES.map((seg, idx) => (
        <PipeSegment key={idx} from={seg.from} to={seg.to} visible={layers.pipes && (isXray || isFlow)} />
      ))}

      <FlowParticles active={layers.flow && isFlow} />

      {layers.markers &&
        locations.map((loc) => (
          <DrainMarker
            key={loc.id}
            loc={loc}
            selected={loc.id === selectedId}
            mode={mode}
            onSelect={() => onSelect(loc.id)}
          />
        ))}

      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.08}
        minDistance={12}
        maxDistance={52}
        maxPolarAngle={Math.PI / 2.15}
      />
    </>
  );
}

class CanvasErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function detectWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")));
  } catch {
    return false;
  }
}

export function LivingCityPage({
  selectedLocationId,
  onSelectLocation,
  onNavigate,
  onOpenTasksForLocation,
}: {
  selectedLocationId: number | null;
  onSelectLocation: (id: number) => void;
  onNavigate: (page: PageKey) => void;
  onOpenTasksForLocation: (locId: number) => void;
}) {
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [assetInspections, setAssetInspections] = useState<Inspection[]>([]);
  const [mode, setMode] = useState<CityMode>("normal");
  const [view2D, setView2D] = useState<boolean>(() => !detectWebGL());
  const [layers, setLayers] = useState<LayerVisibility>({
    buildings: true,
    roads: true,
    pipes: true,
    markers: true,
    flow: true,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const controlsRef = useRef<any>(null);

  useEffect(() => {
    setLoading(true);
    api
      .get<LocationSummary[]>("/locations")
      .then((data) => {
        setLocations(data);
        if (!selectedLocationId && data.length > 0) {
          onSelectLocation(data[0].id);
        }
      })
      .catch((err) => setError(err.message || "Failed to load city drainage assets."))
      .finally(() => setLoading(false));
  }, []);

  const selected = locations.find((l) => l.id === selectedLocationId) || locations[0] || null;

  useEffect(() => {
    if (!selected) return;
    api
      .get<Inspection[]>(`/inspections?location_id=${selected.id}&limit=5`)
      .then(setAssetInspections)
      .catch(() => setAssetInspections([]));
  }, [selected?.id]);

  const resetCamera = () => {
    controlsRef.current?.reset();
  };

  const modes: { key: CityMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "normal", label: "Normal", icon: Layers },
    { key: "xray", label: "X-Ray", icon: Eye },
    { key: "flow", label: "Flow", icon: Waves },
    { key: "priority", label: "Priority", icon: ShieldAlert },
  ];

  const toggleLayer = (key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-4">
      {/* Mode & Layer Controls */}
      <Card className="space-y-3 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {modes.map((m) => {
              const Icon = m.icon;
              const active = mode === m.key && !view2D;
              return (
                <Button
                  key={m.key}
                  variant={active ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => {
                    setMode(m.key);
                    if (view2D) setView2D(false);
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {m.label}
                </Button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {!view2D && (
              <Button variant="secondary" size="sm" onClick={resetCamera}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset Camera
              </Button>
            )}
            <Button
              variant={view2D ? "primary" : "secondary"}
              size="sm"
              onClick={() => setView2D(!view2D)}
            >
              <MapIcon className="h-3.5 w-3.5" />
              {view2D ? "Switch to 3D City" : "2D GIS Fallback"}
            </Button>
          </div>
        </div>

        {/* Layer Visibility Controls */}
        {!view2D && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#24364B] pt-2.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
              <SlidersHorizontal className="h-3 w-3" /> Layers:
            </span>
            <FilterChip active={layers.buildings} onClick={() => toggleLayer("buildings")}>
              Buildings
            </FilterChip>
            <FilterChip active={layers.roads} onClick={() => toggleLayer("roads")}>
              Roads & Intersections
            </FilterChip>
            <FilterChip active={layers.markers} onClick={() => toggleLayer("markers")}>
              Drainage Assets
            </FilterChip>
            <FilterChip active={layers.pipes} onClick={() => toggleLayer("pipes")}>
              Illustrative Pipes
            </FilterChip>
            <FilterChip active={layers.flow} onClick={() => toggleLayer("flow")}>
              Flow Vectors
            </FilterChip>
          </div>
        )}
      </Card>

      {(mode === "xray" || mode === "flow") && !view2D && (
        <InfoBanner
          tone="warning"
          title="Illustrative Underground & Flow Overlay"
          message="Underground pipe segments and animated flow paths are an illustrative digital twin schematic for maintenance orientation—not surveyed subsurface GIS hydraulics."
        />
      )}

      {error && <InfoBanner tone="error" message={error} />}

      {/* Main Split: 3D/2D Viewport + Selected Asset Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="relative overflow-hidden lg:col-span-8">
          {loading ? (
            <div className="flex h-[540px] items-center justify-center text-sm text-[#94A3B8]">
              Initializing Living City telemetry...
            </div>
          ) : view2D ? (
            <div className="p-3">
              <LeafletMap
                locations={locations}
                selectedId={selected?.id}
                onSelectLocation={(loc) => onSelectLocation(loc.id)}
                heightClass="h-[516px]"
              />
            </div>
          ) : (
            <div className="relative h-[540px] w-full touch-none">
              <CanvasErrorBoundary
                fallback={
                  <div className="p-4">
                    <InfoBanner
                      tone="warning"
                      title="WebGL Context Unavailable"
                      message="Displaying interactive 2D GIS fallback map."
                    />
                    <div className="mt-3">
                      <LeafletMap
                        locations={locations}
                        selectedId={selected?.id}
                        onSelectLocation={(loc) => onSelectLocation(loc.id)}
                        heightClass="h-[440px]"
                      />
                    </div>
                  </div>
                }
              >
                <Canvas camera={{ position: [24, 22, 26], fov: 46 }}>
                  <CityScene
                    locations={locations}
                    selectedId={selected?.id ?? null}
                    mode={mode}
                    layers={layers}
                    onSelect={onSelectLocation}
                    controlsRef={controlsRef}
                  />
                </Canvas>
              </CanvasErrorBoundary>

              <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-[#24364B] bg-[#080F1D]/90 px-3 py-1.5 text-[11px] text-[#94A3B8]">
                Drag to rotate · Scroll/pinch to zoom · Right-drag to pan · Click markers to inspect
              </div>
            </div>
          )}
        </Card>

        {/* Selected Asset Telemetry & Inspection History Panel */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-4">
          {selected ? (
            <div className="space-y-4">
              <div className="border-b border-[#24364B] pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#22D3EE]">{selected.code}</span>
                  <PriorityBadge level={selected.latest_priority_level} score={selected.latest_priority_score} />
                </div>
                <h3 className="mt-1.5 text-base font-semibold text-[#F1F5F9]">{selected.name}</h3>
                <p className="text-xs text-[#94A3B8]">
                  {selected.district} · {selected.asset_type}
                </p>
                {selected.is_synthetic && (
                  <div className="mt-2">
                    <SyntheticBadge />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="cmd-panel-subtle rounded-lg p-3">
                  <div className="text-[#64748B]">Surface Condition</div>
                  <div className="mt-1 font-semibold text-[#F1F5F9]">
                    {selected.latest_blockage_class || "Uninspected"}
                  </div>
                </div>
                <div className="cmd-panel-subtle rounded-lg p-3">
                  <div className="text-[#64748B]">Rainfall Exposure</div>
                  <div className="mt-1 font-mono font-semibold text-[#22D3EE]">
                    {selected.latest_rainfall_exposure !== null ? `${selected.latest_rainfall_exposure}/100` : "N/A"}
                  </div>
                </div>
                <div className="cmd-panel-subtle rounded-lg p-3">
                  <div className="text-[#64748B]">Open Tasks</div>
                  <div className="mt-1 font-mono font-semibold text-[#FBBF24]">{selected.open_tasks_count}</div>
                </div>
                <div className="cmd-panel-subtle rounded-lg p-3">
                  <div className="text-[#64748B]">Data Coverage</div>
                  <div className="mt-1 font-mono font-semibold text-[#34D399]">
                    {selected.data_completeness_pct !== null ? `${selected.data_completeness_pct}%` : "N/A"}
                  </div>
                </div>
              </div>

              {/* Recent Inspection History for Selected Asset */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#F1F5F9]">Inspection History ({assetInspections.length})</span>
                  <AIBadge label="CV Log" />
                </div>
                <div className="max-h-32 space-y-1.5 overflow-y-auto">
                  {assetInspections.length === 0 ? (
                    <div className="rounded-lg border border-[#24364B] bg-[#0B1424] p-2.5 text-[11px] text-[#64748B]">
                      No inspections recorded yet for this asset.
                    </div>
                  ) : (
                    assetInspections.map((insp) => {
                      const cls =
                        insp.analysis?.manual_override_class || insp.analysis?.predicted_class || "Pending";
                      return (
                        <button
                          key={insp.id}
                          type="button"
                          onClick={() => onNavigate("inspection")}
                          className="flex w-full items-center justify-between rounded-lg border border-[#24364B] bg-[#0B1424] px-2.5 py-2 text-left text-[11px] transition hover:border-[#22D3EE]/50 hover:bg-[#1C2B40]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#F1F5F9]">
                              #{insp.id} · {cls}
                            </div>
                            <div className="text-[10px] text-[#64748B]">
                              {new Date(insp.inspected_at).toLocaleDateString()}
                            </div>
                          </div>
                          <span className="font-mono text-[#A78BFA]">
                            {insp.analysis ? `${(insp.analysis.confidence * 100).toFixed(0)}%` : "-"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Select Asset</label>
                <select
                  value={selected.id}
                  onChange={(e) => onSelectLocation(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#24364B] bg-[#0B1424] px-3 py-2 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                >
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name} ({l.latest_priority_level ?? "N/A"})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="text-sm text-[#94A3B8]">Select a drainage asset marker in the city.</div>
          )}

          {selected && (
            <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[#24364B] pt-4">
              <Button variant="primary" onClick={() => onNavigate("inspection")} className="w-full">
                <Camera className="h-3.5 w-3.5" /> Inspect This Asset
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => onNavigate("risk")}>
                  <ShieldAlert className="h-3.5 w-3.5 text-[#FBBF24]" /> Risk Score
                </Button>
                <Button variant="secondary" onClick={() => onOpenTasksForLocation(selected.id)}>
                  <Wrench className="h-3.5 w-3.5 text-[#22D3EE]" /> Tasks ({selected.open_tasks_count})
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
