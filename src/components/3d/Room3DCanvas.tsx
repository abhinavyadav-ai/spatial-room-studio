import React, { useRef, useState, useMemo, useEffect } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Line } from '@react-three/drei';
import * as THREE from 'three';
import { useRoomStore } from '../../stores/roomStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useAudioStore } from '../../stores/audioStore';
import { audioEngine } from '../../audio/AudioEngine';
import { SpeakerModel } from './SpeakerMeshes';
import { useVisibilityThrottle } from '../../hooks/useVisibilityThrottle';
import { ErrorBoundary } from '../common/ErrorBoundary';
import type { RoomEntity, RoomDimensions } from '../../types/room';
import { distanceMeters } from '../../types/room';

// High-DPI Native WebGL Billboard Sprite for Speaker Labels (Zero DOM / Zero createRoot overhead)
const SpeakerLabelSprite: React.FC<{ label: string; color: string; isSelected: boolean }> = ({
  label,
  color,
  isSelected,
}) => {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Pill Background
    ctx.fillStyle = isSelected ? 'rgba(8, 47, 73, 0.94)' : 'rgba(10, 15, 29, 0.88)';
    ctx.strokeStyle = isSelected ? '#38bdf8' : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = isSelected ? 4 : 2;

    const r = 24;
    const x = 16;
    const y = 20;
    const w = 480;
    const h = 88;

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.fill();
    ctx.stroke();

    // Colored Status Dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(62, 64, 14, 0, Math.PI * 2);
    ctx.fill();

    // Speaker Label Text
    ctx.fillStyle = isSelected ? '#bae6fd' : '#ffffff';
    ctx.font = 'bold 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 96, 66);

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }, [label, color, isSelected]);

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  if (!texture) return null;

  return (
    <sprite position={[0, 0.38, 0]} scale={[0.85, 0.22, 1]} renderOrder={100}>
      <spriteMaterial attach="material" map={texture} transparent depthTest={false} />
    </sprite>
  );
};

// High-DPI Native WebGL Distance Tag Sprite
const DistanceTagSprite: React.FC<{ distance: number; position: [number, number, number] }> = ({
  distance,
  position,
}) => {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Pill Background
    ctx.fillStyle = 'rgba(7, 10, 18, 0.9)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(12, 12, 232, 72, 18);
    } else {
      ctx.rect(12, 12, 232, 72);
    }
    ctx.fill();
    ctx.stroke();

    // Distance Text
    ctx.fillStyle = '#67e8f9';
    ctx.font = 'bold 36px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${distance}m`, 128, 49);

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }, [distance]);

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  if (!texture) return null;

  return (
    <sprite position={position} scale={[0.44, 0.16, 1]} renderOrder={99}>
      <spriteMaterial attach="material" map={texture} transparent depthTest={false} />
    </sprite>
  );
};

interface SpatialAcousticOrbProps {
  listenerEntity?: RoomEntity;
  dimensions: RoomDimensions;
}

const SpatialAcousticOrb: React.FC<SpatialAcousticOrbProps> = ({ listenerEntity, dimensions }) => {
  const orbRef = useRef<THREE.Group>(null);
  const eightDParams = useAudioStore((s) => s.eightDParams);
  const showOrbInRoom = useAudioStore((s) => s.showOrbInRoom);

  useFrame(() => {
    if (!orbRef.current || !listenerEntity) return;

    if (!showOrbInRoom) {
      orbRef.current.visible = false;
      return;
    }

    orbRef.current.visible = true;

    // Get live coordinates directly from EightDModule (zero React re-renders)
    const coords = audioEngine.eightD.getCoordinates();

    const maxSpanX = Math.min(1.2, dimensions.width * 0.35);
    const maxSpanZ = Math.min(1.3, dimensions.length * 0.35);

    const targetX = listenerEntity.position.x + coords.x * maxSpanX;
    const targetY = listenerEntity.position.y + 0.35;
    const targetZ = listenerEntity.position.z + coords.z * maxSpanZ;

    // Smooth lerp
    orbRef.current.position.x = THREE.MathUtils.lerp(orbRef.current.position.x, targetX, 0.25);
    orbRef.current.position.y = THREE.MathUtils.lerp(orbRef.current.position.y, targetY, 0.25);
    orbRef.current.position.z = THREE.MathUtils.lerp(orbRef.current.position.z, targetZ, 0.25);
  });

  if (!listenerEntity) return null;

  return (
    <group ref={orbRef} position={[listenerEntity.position.x, listenerEntity.position.y + 0.35, listenerEntity.position.z - 1]}>
      {/* Outer Glowing Energy Sphere */}
      <mesh>
        <sphereGeometry args={[0.12, 24, 24]} />
        <meshStandardMaterial
          color={eightDParams.enabled ? '#C084FC' : '#38BDF8'}
          emissive={eightDParams.enabled ? '#A855F7' : '#0284C7'}
          emissiveIntensity={1.8}
          transparent
          opacity={0.88}
          roughness={0.1}
        />
      </mesh>

      {/* Point Light for physical room reflections */}
      <pointLight
        color={eightDParams.enabled ? '#C084FC' : '#38BDF8'}
        intensity={eightDParams.enabled ? 1.6 : 0.9}
        distance={2.5}
      />

      {/* Halo Orbit Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.15, 0.19, 32]} />
        <meshBasicMaterial
          color={eightDParams.enabled ? '#E9D5FF' : '#E0F2FE'}
          transparent
          opacity={0.65}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
};

interface DraggableSpeakerProps {
  entity: RoomEntity;
  listenerEntity?: RoomEntity;
  isSelected: boolean;
  onSelect: () => void;
  onDragStart: (e: ThreeEvent<PointerEvent>) => void;
}

const DraggableSpeaker: React.FC<DraggableSpeakerProps> = ({
  entity,
  listenerEntity,
  isSelected,
  onSelect,
  onDragStart,
}) => {
  const { listenerType } = useRoomStore();
  const [hovered, setHovered] = useState(false);

  // Compute distance from this speaker to listener
  const dist = listenerEntity ? distanceMeters(entity.position, listenerEntity.position) : 0;
  const isListener = entity.role === 'listener';

  // Midpoint for distance tag
  const midPoint: [number, number, number] = useMemo(() => {
    if (!listenerEntity || isListener) return [0, 0, 0];
    return [
      (entity.position.x + listenerEntity.position.x) / 2,
      (entity.position.y + listenerEntity.position.y) / 2 + 0.15,
      (entity.position.z + listenerEntity.position.z) / 2,
    ];
  }, [entity.position, listenerEntity, isListener]);

  return (
    <group>
      {/* 3D Speaker / Listener Object */}
      <group
        position={[entity.position.x, entity.position.y, entity.position.z]}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
          onDragStart(e);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        {/* Selection / Hover Glow Ring on Floor */}
        <mesh position={[0, -entity.position.y + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.2, 0.28, 32]} />
          <meshBasicMaterial
            color={isSelected ? '#38BDF8' : hovered ? '#FFFFFF' : entity.color}
            transparent
            opacity={isSelected ? 0.9 : hovered ? 0.7 : 0.4}
          />
        </mesh>

        {/* 3D Physical Model */}
        <SpeakerModel entity={entity} isSelected={isSelected} listenerType={listenerType} />

        {/* Floating Label in 3D Space (Native WebGL Sprite) */}
        <SpeakerLabelSprite label={entity.label} color={entity.color} isSelected={isSelected} />
      </group>

      {/* Connecting Acoustic Line to Listener (if not the listener itself) */}
      {!isListener && listenerEntity && (
        <>
          <Line
            points={[
              [entity.position.x || 0, entity.position.y || 0, entity.position.z || 0],
              [listenerEntity.position.x || 0, listenerEntity.position.y || 0, listenerEntity.position.z || 0],
            ]}
            color={entity.color}
            lineWidth={1.5}
            transparent
            opacity={isSelected ? 0.85 : 0.45}
            dashed={entity.role === 'subwoofer'}
            dashScale={2}
          />

          {/* Distance Tag in 3D Space (Native WebGL Sprite) */}
          <DistanceTagSprite distance={dist} position={midPoint} />
        </>
      )}
    </group>
  );
};

export const Room3DCanvas: React.FC = () => {
  const {
    dimensions,
    entities,
    selectedEntityId,
    setSelectedEntityId,
    setEntityPosition,
    isDragging,
    setIsDragging,
  } = useRoomStore();

  const { gpuVisualEffects } = useSettingsStore();
  const { isVisualsPaused } = useVisibilityThrottle();
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const dragPlaneRef = useRef<THREE.Mesh>(null);

  const halfL = dimensions.length / 2;
  const halfW = dimensions.width / 2;

  const listenerEntity = entities.find((e) => e.role === 'listener');

  // Memoize and cleanly dispose room bounding edges geometry to eliminate per-frame allocations
  const roomEdgesGeometry = useMemo(() => {
    const box = new THREE.BoxGeometry(dimensions.width, dimensions.height, dimensions.length);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [dimensions.width, dimensions.height, dimensions.length]);

  useEffect(() => {
    return () => {
      roomEdgesGeometry.dispose();
    };
  }, [roomEdgesGeometry]);

  // Handle pointer drag across floor plane
  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!activeDragId) return;
    e.stopPropagation();

    const targetEntity = entities.find((ent) => ent.id === activeDragId);
    if (!targetEntity) return;

    // Raycast intersection with drag plane
    const intersect = e.intersections.find((i) => i.object === dragPlaneRef.current);
    if (intersect && intersect.point) {
      setEntityPosition(targetEntity.id, {
        x: Math.round(intersect.point.x * 100) / 100,
        y: targetEntity.position.y,
        z: Math.round(intersect.point.z * 100) / 100,
      });
    }
  };

  const handlePointerUp = () => {
    if (activeDragId) {
      setActiveDragId(null);
      setIsDragging(false);
    }
  };

  return (
    <div
      className="w-full h-full relative select-none"
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      <ErrorBoundary fallbackTitle="3D Stage WebGL Interrupted">
        <Canvas
          frameloop={isVisualsPaused ? 'demand' : 'always'}
          camera={{ position: [0, 4.8, 4.8], fov: 48 }}
          shadows={gpuVisualEffects ? 'percentage' : false}
          dpr={gpuVisualEffects ? [1, 2] : 1}
          gl={{ antialias: gpuVisualEffects, powerPreference: gpuVisualEffects ? 'high-performance' : 'default' }}
          className="w-full h-full"
        >
          {/* Ambient & Directional Studio Lighting */}
          <ambientLight intensity={0.7} />
          <directionalLight
            position={[4, 6, 4]}
            intensity={1.2}
            castShadow={gpuVisualEffects}
            shadow-mapSize={1024}
          />
          <directionalLight position={[-4, 4, -4]} intensity={0.5} />
          <pointLight position={[0, dimensions.height - 0.2, 0]} intensity={0.8} color="#E0F2FE" />

          {/* Orbit Controls (Temporarily disabled while dragging speaker to prevent rotation jitter) */}
          <OrbitControls
            enabled={!isDragging}
            makeDefault
            maxPolarAngle={Math.PI / 2 - 0.05} // Do not go below floor
            minDistance={1.8}
            maxDistance={12}
            dampingFactor={0.08}
          />

          {/* Infinite Invisible Floor Dragging Plane */}
          <mesh
            ref={dragPlaneRef}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0, 0]}
            onPointerMove={handlePointerMove}
            visible={false}
          >
            <planeGeometry args={[100, 100]} />
          </mesh>

          {/* Calibrated 1m Room Floor Grid */}
          <gridHelper
            args={[Math.max(dimensions.length, dimensions.width) * 1.5, Math.round(Math.max(dimensions.length, dimensions.width) * 2), '#38BDF8', '#1E293B']}
            position={[0, 0.001, 0]}
          />

          {/* Room Floor Surface */}
          <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={gpuVisualEffects}>
            <planeGeometry args={[dimensions.width, dimensions.length]} />
            <meshStandardMaterial
              color="#0B0F19"
              roughness={0.6}
              metalness={0.2}
            />
          </mesh>

          {/* Semi-Transparent Front Wall (-Z) */}
          <mesh position={[0, dimensions.height / 2, -halfL]}>
            <planeGeometry args={[dimensions.width, dimensions.height]} />
            <meshStandardMaterial
              color="#38BDF8"
              transparent
              opacity={0.08}
              roughness={0.1}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Semi-Transparent Rear Wall (+Z) */}
          <mesh position={[0, dimensions.height / 2, halfL]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[dimensions.width, dimensions.height]} />
            <meshStandardMaterial
              color="#818CF8"
              transparent
              opacity={0.05}
              roughness={0.1}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Semi-Transparent Left Wall (-X) */}
          <mesh position={[-halfW, dimensions.height / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[dimensions.length, dimensions.height]} />
            <meshStandardMaterial
              color="#64748B"
              transparent
              opacity={0.06}
              roughness={0.1}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Semi-Transparent Right Wall (+X) */}
          <mesh position={[halfW, dimensions.height / 2, 0]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[dimensions.length, dimensions.height]} />
            <meshStandardMaterial
              color="#64748B"
              transparent
              opacity={0.06}
              roughness={0.1}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Bounding Wireframe Box of Room */}
          <lineSegments position={[0, dimensions.height / 2, 0]} geometry={roomEdgesGeometry}>
            <lineBasicMaterial color="#38BDF8" transparent opacity={0.3} />
          </lineSegments>

          {/* Speakers & Listener Entities */}
          {entities.map((ent) => (
            <DraggableSpeaker
              key={ent.id}
              entity={ent}
              listenerEntity={listenerEntity}
              isSelected={selectedEntityId === ent.id}
              onSelect={() => setSelectedEntityId(ent.id)}
              onDragStart={() => {
                setActiveDragId(ent.id);
                setIsDragging(true);
              }}
            />
          ))}

          {/* Phase 3: Live 8D / Directional Acoustic Orb */}
          <SpatialAcousticOrb listenerEntity={listenerEntity} dimensions={dimensions} />
        </Canvas>
      </ErrorBoundary>

      {/* Floating Viewport Legend & Navigation Help */}
      <div className="absolute bottom-3 left-3 pointer-events-none flex flex-col gap-1 text-[10px] font-mono bg-black/88 px-3 py-2 rounded-xl border border-white/10 shadow-lg text-slate-300">
        <div className="text-white font-bold flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>3D Studio Placement Mode</span>
        </div>
        <div>• Click & drag any speaker or chair across floor plane</div>
        <div>• Orbit: Left-click drag | Pan: Right-click drag | Zoom: Scroll</div>
        <div className="text-cyan-400">• Real-time connecting lines show distance in meters (m)</div>
      </div>
    </div>
  );
};
