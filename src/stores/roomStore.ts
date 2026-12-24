import { create } from 'zustand';
import { debouncedStorage } from '../utils/debouncedStorage';
import type {
  RoomDimensions,
  RoomProfile,
  RoomEntity,
  RoomLayoutPreset,
  SpeakerId,
  ListenerModelType,
  ClearanceWarning,
  Vec3,
} from '../types/room';
import {
  DEFAULT_ROOM_DIMENSIONS,
  DEFAULT_ROOM_PROFILE,
  PRESET_ROOM_PROFILES,
  calculateRoomModes,
  generateRecommendedLayout,
  checkClearanceWarnings,
} from '../types/room';
import { useAudioStore } from './audioStore';

export interface RoomState {
  dimensions: RoomDimensions;
  activeProfile: RoomProfile;
  profiles: RoomProfile[];
  preset: RoomLayoutPreset;
  listenerType: ListenerModelType;
  entities: RoomEntity[];
  selectedEntityId: SpeakerId | null;
  isDragging: boolean;
  warnings: ClearanceWarning[];

  // Actions
  setDimensions: (dims: Partial<RoomDimensions>, profileName?: string) => void;
  setActiveProfile: (profileId: string) => void;
  saveCurrentAsProfile: (name: string, description?: string) => RoomProfile;
  getRoomModes: () => { lengthModeHz: number; widthModeHz: number };
  setEntityPosition: (id: SpeakerId, position: Vec3) => void;
  applyPreset: (preset: RoomLayoutPreset) => void;
  resetToRecommended: () => void;
  setListenerType: (type: ListenerModelType) => void;
  setSelectedEntityId: (id: SpeakerId | null) => void;
  setIsDragging: (isDragging: boolean) => void;
}

const STORAGE_KEY = 'spatial_studio_room_v1';

function saveRoomState(state: {
  dimensions: RoomDimensions;
  activeProfile: RoomProfile;
  profiles: RoomProfile[];
  preset: RoomLayoutPreset;
  listenerType: ListenerModelType;
  entities: RoomEntity[];
}) {
  debouncedStorage.setItem(STORAGE_KEY, JSON.stringify(state), 350);
}

function loadInitialRoomData() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      const dimensions: RoomDimensions = parsed.dimensions || { ...DEFAULT_ROOM_DIMENSIONS };
      const profiles: RoomProfile[] =
        Array.isArray(parsed.profiles) && parsed.profiles.length > 0
          ? parsed.profiles
          : [...PRESET_ROOM_PROFILES];

      let activeProfile: RoomProfile = parsed.activeProfile;
      if (!activeProfile) {
        activeProfile =
          profiles.find(
            (p) =>
              Math.abs(p.dimensions.length - dimensions.length) < 0.001 &&
              Math.abs(p.dimensions.width - dimensions.width) < 0.001
          ) || {
            id: 'custom-profile',
            name: `Custom Room (${dimensions.length}m × ${dimensions.width}m)`,
            dimensions: { ...dimensions },
            description: `Custom room (${dimensions.length}m × ${dimensions.width}m × ${dimensions.height}m)`,
            isDefault: false,
          };
      }

      const preset = parsed.preset || 'music';
      const listenerType = parsed.listenerType || 'chair';
      const entities =
        parsed.entities || generateRecommendedLayout(dimensions.length, dimensions.width, preset);
      return {
        dimensions,
        activeProfile,
        profiles,
        preset,
        listenerType,
        entities,
      };
    }
  } catch (e) {
    console.warn('Failed to parse room data from localStorage', e);
  }

  return {
    dimensions: { ...DEFAULT_ROOM_DIMENSIONS },
    activeProfile: { ...DEFAULT_ROOM_PROFILE },
    profiles: [...PRESET_ROOM_PROFILES],
    preset: 'music' as RoomLayoutPreset,
    listenerType: 'chair' as ListenerModelType,
    entities: generateRecommendedLayout(DEFAULT_ROOM_DIMENSIONS.length, DEFAULT_ROOM_DIMENSIONS.width, 'music'),
  };
}

const initial = loadInitialRoomData();

export const useRoomStore = create<RoomState>((set, get) => ({
  dimensions: initial.dimensions,
  activeProfile: initial.activeProfile,
  profiles: initial.profiles,
  preset: initial.preset,
  listenerType: initial.listenerType,
  entities: initial.entities,
  selectedEntityId: null,
  isDragging: false,
  warnings: checkClearanceWarnings(initial.entities, initial.dimensions),

  setDimensions: (dims, profileName) => {
    const currentDims = get().dimensions;
    const newDims: RoomDimensions = { ...currentDims, ...dims };

    // Constrain existing entities inside new boundaries if dimensions shrunk
    const halfL = newDims.length / 2;
    const halfW = newDims.width / 2;

    const constrainedEntities = get().entities.map((ent) => {
      const margin = 0.15;
      const clampedX = Math.max(-halfW + margin, Math.min(halfW - margin, ent.position.x));
      const clampedZ = Math.max(-halfL + margin, Math.min(halfL - margin, ent.position.z));
      return {
        ...ent,
        position: {
          ...ent.position,
          x: clampedX,
          z: clampedZ,
        },
      };
    });

    // Synchronize active profile with updated dimensions
    const existingProfile = get().activeProfile;
    const matchingPreset = get().profiles.find(
      (p) =>
        Math.abs(p.dimensions.length - newDims.length) < 0.001 &&
        Math.abs(p.dimensions.width - newDims.width) < 0.001 &&
        Math.abs(p.dimensions.height - newDims.height) < 0.001
    );

    const activeProfile: RoomProfile = matchingPreset
      ? { ...matchingPreset }
      : {
          id:
            existingProfile?.id && existingProfile.id !== DEFAULT_ROOM_PROFILE.id
              ? existingProfile.id
              : 'custom-profile',
          name:
            profileName ||
            (existingProfile?.name && !existingProfile.isDefault
              ? existingProfile.name
              : `Custom Room (${newDims.length}m × ${newDims.width}m)`),
          dimensions: { ...newDims },
          description: `Configured studio space (${newDims.length}m × ${newDims.width}m × ${newDims.height}m)`,
          isDefault: false,
        };

    // Auto-update dependent acoustic calculations:
    // 1. Room resonance modes
    const modes = calculateRoomModes(newDims.length, newDims.width);

    // 2. Room resonance notch filters in Parametric EQ (eliminate modal boom automatically)
    try {
      useAudioStore.getState().applyRoomResonanceNotches(modes.lengthModeHz, modes.widthModeHz);
    } catch {
      // Audio engine / store may be headless or uninitialized in test environments
    }

    const warnings = checkClearanceWarnings(constrainedEntities, newDims);
    set({ dimensions: newDims, activeProfile, entities: constrainedEntities, warnings });

    saveRoomState({
      dimensions: newDims,
      activeProfile,
      profiles: get().profiles,
      preset: get().preset,
      listenerType: get().listenerType,
      entities: constrainedEntities,
    });
  },

  setActiveProfile: (profileId: string) => {
    const profile = get().profiles.find((p) => p.id === profileId);
    if (!profile) return;
    get().setDimensions(profile.dimensions, profile.name);
  },

  saveCurrentAsProfile: (name: string, description?: string) => {
    const currentDims = get().dimensions;
    const newProfile: RoomProfile = {
      id: `profile-${Date.now()}`,
      name,
      dimensions: { ...currentDims },
      description: description || `Custom studio profile (${currentDims.length}m × ${currentDims.width}m)`,
      isDefault: false,
    };
    const updatedProfiles = [...get().profiles, newProfile];
    set({ profiles: updatedProfiles, activeProfile: newProfile });

    saveRoomState({
      dimensions: currentDims,
      activeProfile: newProfile,
      profiles: updatedProfiles,
      preset: get().preset,
      listenerType: get().listenerType,
      entities: get().entities,
    });
    return newProfile;
  },

  getRoomModes: () => {
    const dims = get().dimensions;
    return calculateRoomModes(dims.length, dims.width);
  },

  setEntityPosition: (id, position) => {
    const { dimensions, entities } = get();
    const halfL = dimensions.length / 2;
    const halfW = dimensions.width / 2;
    const margin = 0.12;

    // Strict boundary constraint
    const clampedPos: Vec3 = {
      x: Number(Math.max(-halfW + margin, Math.min(halfW - margin, position.x)).toFixed(3)),
      y: Number(Math.max(0.1, Math.min(dimensions.height - 0.2, position.y)).toFixed(3)),
      z: Number(Math.max(-halfL + margin, Math.min(halfL - margin, position.z)).toFixed(3)),
    };

    const newEntities = entities.map((ent) =>
      ent.id === id ? { ...ent, position: clampedPos } : ent
    );

    const warnings = checkClearanceWarnings(newEntities, dimensions);
    set({ entities: newEntities, warnings });

    saveRoomState({
      dimensions,
      activeProfile: get().activeProfile,
      profiles: get().profiles,
      preset: get().preset,
      listenerType: get().listenerType,
      entities: newEntities,
    });
  },

  applyPreset: (preset) => {
    const { dimensions } = get();
    const newEntities = generateRecommendedLayout(dimensions.length, dimensions.width, preset);
    const warnings = checkClearanceWarnings(newEntities, dimensions);
    set({ preset, entities: newEntities, warnings });

    saveRoomState({
      dimensions,
      activeProfile: get().activeProfile,
      profiles: get().profiles,
      preset,
      listenerType: get().listenerType,
      entities: newEntities,
    });
  },

  resetToRecommended: () => {
    const defaultDims = { ...DEFAULT_ROOM_DIMENSIONS };
    const defaultProfile = { ...DEFAULT_ROOM_PROFILE };
    const newEntities = generateRecommendedLayout(defaultDims.length, defaultDims.width, 'music');
    const warnings = checkClearanceWarnings(newEntities, defaultDims);

    const modes = calculateRoomModes(defaultDims.length, defaultDims.width);
    try {
      useAudioStore.getState().applyRoomResonanceNotches(modes.lengthModeHz, modes.widthModeHz);
    } catch {
      // ignore
    }

    set({
      dimensions: defaultDims,
      activeProfile: defaultProfile,
      preset: 'music',
      entities: newEntities,
      warnings,
    });

    saveRoomState({
      dimensions: defaultDims,
      activeProfile: defaultProfile,
      profiles: get().profiles,
      preset: 'music',
      listenerType: get().listenerType,
      entities: newEntities,
    });
  },

  setListenerType: (listenerType) => {
    set({ listenerType });
    saveRoomState({
      dimensions: get().dimensions,
      activeProfile: get().activeProfile,
      profiles: get().profiles,
      preset: get().preset,
      listenerType,
      entities: get().entities,
    });
  },

  setSelectedEntityId: (selectedEntityId) => {
    set({ selectedEntityId });
  },

  setIsDragging: (isDragging) => {
    set({ isDragging });
  },
}));
