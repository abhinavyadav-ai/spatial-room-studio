import React from 'react';
import type { RoomEntity, ListenerModelType } from '../../types/room';

interface SpeakerModelProps {
  entity: RoomEntity;
  isSelected: boolean;
  listenerType: ListenerModelType;
}

export const SpeakerModel: React.FC<SpeakerModelProps> = ({ entity, isSelected, listenerType }) => {
  const { role, color } = entity;

  // 1. Mivi Fort S60 Soundbar
  if (role === 'soundbar') {
    return (
      <group>
        {/* Main Bar Enclosure */}
        <mesh position={[0, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.9, 0.08, 0.09]} />
          <meshStandardMaterial
            color="#1E293B"
            roughness={0.3}
            metalness={0.7}
            emissive={isSelected ? '#0284C7' : '#000000'}
            emissiveIntensity={isSelected ? 0.3 : 0}
          />
        </mesh>
        {/* Front Metal Grille */}
        <mesh position={[0, 0, 0.046]}>
          <boxGeometry args={[0.88, 0.07, 0.005]} />
          <meshStandardMaterial color="#0F172A" roughness={0.8} metalness={0.3} />
        </mesh>
        {/* Center Power / Mode LED */}
        <mesh position={[0, 0, 0.05]}>
          <boxGeometry args={[0.03, 0.008, 0.002]} />
          <meshBasicMaterial color={color} />
        </mesh>
        {/* Dual Sub-Cones on Bar */}
        <mesh position={[-0.32, 0, 0.047]}>
          <circleGeometry args={[0.026, 16]} />
          <meshBasicMaterial color="#334155" />
        </mesh>
        <mesh position={[0.32, 0, 0.047]}>
          <circleGeometry args={[0.026, 16]} />
          <meshBasicMaterial color="#334155" />
        </mesh>
      </group>
    );
  }

  // 2. Sony SA-D40 Subwoofer
  if (role === 'subwoofer') {
    return (
      <group>
        {/* Heavy MDF Enclosure */}
        <mesh position={[0, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.26, 0.36, 0.32]} />
          <meshStandardMaterial
            color="#0A0F1D"
            roughness={0.4}
            metalness={0.4}
            emissive={isSelected ? '#BE123C' : '#000000'}
            emissiveIntensity={isSelected ? 0.3 : 0}
          />
        </mesh>
        {/* Front Woofer Cone */}
        <mesh position={[0, 0.05, 0.161]}>
          <circleGeometry args={[0.085, 24]} />
          <meshStandardMaterial color="#1E293B" roughness={0.5} metalness={0.5} />
        </mesh>
        {/* Dust Cap */}
        <mesh position={[0, 0.05, 0.165]}>
          <circleGeometry args={[0.03, 16]} />
          <meshStandardMaterial color="#020617" roughness={0.2} metalness={0.8} />
        </mesh>
        {/* Bass Reflex Port Tube */}
        <mesh position={[0, -0.09, 0.161]}>
          <circleGeometry args={[0.032, 20]} />
          <meshBasicMaterial color="#000000" />
        </mesh>
        {/* Accent Brand Strip */}
        <mesh position={[0, 0.16, 0.161]}>
          <boxGeometry args={[0.18, 0.012, 0.002]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
    );
  }

  // 3. Sony SA-D40 Satellite Speakers (FL, FR, RL, RR)
  if (role === 'satellite') {
    return (
      <group>
        {/* Angled Desktop / Wall Stand Pole */}
        <mesh position={[0, -0.2, 0]}>
          <cylinderGeometry args={[0.015, 0.015, 0.4, 12]} />
          <meshStandardMaterial color="#334155" metalness={0.8} roughness={0.2} />
        </mesh>
        {/* Stand Weighted Base Plate */}
        <mesh position={[0, -0.4, 0]}>
          <cylinderGeometry args={[0.08, 0.08, 0.015, 16]} />
          <meshStandardMaterial color="#1E293B" metalness={0.6} roughness={0.3} />
        </mesh>
        {/* Speaker Cabinet Enclosure */}
        <mesh position={[0, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.13, 0.22, 0.14]} />
          <meshStandardMaterial
            color="#0F172A"
            roughness={0.3}
            metalness={0.5}
            emissive={isSelected ? color : '#000000'}
            emissiveIntensity={isSelected ? 0.35 : 0}
          />
        </mesh>
        {/* Driver Cones */}
        <mesh position={[0, 0.04, 0.071]}>
          <circleGeometry args={[0.038, 20]} />
          <meshStandardMaterial color="#1E293B" roughness={0.4} metalness={0.6} />
        </mesh>
        <mesh position={[0, -0.05, 0.071]}>
          <circleGeometry args={[0.026, 16]} />
          <meshStandardMaterial color="#334155" roughness={0.5} />
        </mesh>
        {/* Corner Color Accent */}
        <mesh position={[0, 0.1, 0.071]}>
          <boxGeometry args={[0.08, 0.008, 0.002]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
    );
  }

  // 4. Listening Position (Switchable Chair / Bed / Sofa)
  if (role === 'listener') {
    if (listenerType === 'bed') {
      return (
        <group>
          {/* Bed Wooden Base */}
          <mesh position={[0, -0.15, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.4, 0.22, 1.9]} />
            <meshStandardMaterial color="#475569" roughness={0.7} />
          </mesh>
          {/* Mattress */}
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.32, 0.18, 1.82]} />
            <meshStandardMaterial color="#F8FAFC" roughness={0.9} />
          </mesh>
          {/* Pillows */}
          <mesh position={[-0.35, 0.14, -0.65]}>
            <boxGeometry args={[0.42, 0.09, 0.32]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.8} />
          </mesh>
          <mesh position={[0.35, 0.14, -0.65]}>
            <boxGeometry args={[0.42, 0.09, 0.32]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.8} />
          </mesh>
          {/* Listener Head Point Marker */}
          <mesh position={[0, 0.25, -0.2]}>
            <sphereGeometry args={[0.1, 16, 16]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
          </mesh>
        </group>
      );
    }

    if (listenerType === 'sofa') {
      return (
        <group>
          {/* Sofa Seat Cushion */}
          <mesh position={[0, -0.15, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.5, 0.25, 0.85]} />
            <meshStandardMaterial color="#334155" roughness={0.8} />
          </mesh>
          {/* Sofa Backrest */}
          <mesh position={[0, 0.15, 0.35]} castShadow receiveShadow>
            <boxGeometry args={[1.5, 0.45, 0.2]} />
            <meshStandardMaterial color="#1E293B" roughness={0.8} />
          </mesh>
          {/* Armrests */}
          <mesh position={[-0.78, 0.05, 0]}>
            <boxGeometry args={[0.16, 0.35, 0.85]} />
            <meshStandardMaterial color="#1E293B" roughness={0.8} />
          </mesh>
          <mesh position={[0.78, 0.05, 0]}>
            <boxGeometry args={[0.16, 0.35, 0.85]} />
            <meshStandardMaterial color="#1E293B" roughness={0.8} />
          </mesh>
          {/* Listener Head Center Marker */}
          <mesh position={[0, 0.3, 0]}>
            <sphereGeometry args={[0.1, 16, 16]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
          </mesh>
        </group>
      );
    }

    // Default: Ergonomic Studio Chair
    return (
      <group>
        {/* 5-Star Wheeled Base */}
        <mesh position={[0, -0.38, 0]}>
          <cylinderGeometry args={[0.26, 0.26, 0.03, 5]} />
          <meshStandardMaterial color="#0F172A" metalness={0.8} roughness={0.2} />
        </mesh>
        {/* Gas Lift Cylinder */}
        <mesh position={[0, -0.2, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.34, 12]} />
          <meshStandardMaterial color="#475569" metalness={0.9} roughness={0.1} />
        </mesh>
        {/* Ergonomic Seat Cushion */}
        <mesh position={[0, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.48, 0.08, 0.46]} />
          <meshStandardMaterial color="#1E293B" roughness={0.7} />
        </mesh>
        {/* Curved Mesh Backrest */}
        <mesh position={[0, 0.32, 0.2]} castShadow>
          <boxGeometry args={[0.44, 0.52, 0.05]} />
          <meshStandardMaterial color="#0F172A" roughness={0.6} metalness={0.3} />
        </mesh>
        {/* Armrests */}
        <mesh position={[-0.26, 0.14, 0]}>
          <boxGeometry args={[0.05, 0.2, 0.28]} />
          <meshStandardMaterial color="#334155" />
        </mesh>
        <mesh position={[0.26, 0.14, 0]}>
          <boxGeometry args={[0.05, 0.2, 0.28]} />
          <meshStandardMaterial color="#334155" />
        </mesh>
        {/* Head Rest / Ear Level Marker */}
        <mesh position={[0, 0.65, 0.18]}>
          <sphereGeometry args={[0.08, 16, 16]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
        </mesh>
      </group>
    );
  }

  return null;
};
