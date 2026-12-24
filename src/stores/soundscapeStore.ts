import { create } from 'zustand';
import { audioEngine } from '../audio/AudioEngine';
import type { SoundscapeType, SoundscapeVolumes } from '../audio/modules/SoundscapeModule';

export interface SoundscapeState {
  isOpen: boolean;
  volumes: SoundscapeVolumes;
  isMuted: boolean;
  isAnyActive: boolean;

  // Actions
  toggleOpen: () => void;
  setOpen: (open: boolean) => void;
  setVolume: (type: SoundscapeType, volume: number) => void;
  toggleMute: () => void;
  setMute: (muted: boolean) => void;
  resetAll: () => void;
}

export const useSoundscapeStore = create<SoundscapeState>((set, get) => {
  const mod = audioEngine.soundscape;
  const initialVols = mod ? mod.getVolumes() : { rain: 0, fireplace: 0, vinyl: 0, deepSpace: 0 };
  const initialMute = mod ? mod.getIsMuted() : false;
  const initialActive = !initialMute && Object.values(initialVols).some((v) => v > 0);

  return {
    isOpen: false,
    volumes: initialVols,
    isMuted: initialMute,
    isAnyActive: initialActive,

    toggleOpen: () => set((s) => ({ isOpen: !s.isOpen })),
    setOpen: (open) => set({ isOpen: open }),

    setVolume: (type, volume) => {
      audioEngine.soundscape?.setVolume(type, volume);
      const vols = audioEngine.soundscape ? audioEngine.soundscape.getVolumes() : { ...get().volumes, [type]: volume };
      const isMuted = get().isMuted;
      set({
        volumes: vols,
        isAnyActive: !isMuted && Object.values(vols).some((v) => v > 0),
      });
    },

    toggleMute: () => {
      const newMute = audioEngine.soundscape?.toggleMasterMute() ?? !get().isMuted;
      const vols = get().volumes;
      set({
        isMuted: newMute,
        isAnyActive: !newMute && Object.values(vols).some((v) => v > 0),
      });
    },

    setMute: (muted) => {
      audioEngine.soundscape?.setMasterMute(muted);
      const vols = get().volumes;
      set({
        isMuted: muted,
        isAnyActive: !muted && Object.values(vols).some((v) => v > 0),
      });
    },

    resetAll: () => {
      const types: SoundscapeType[] = ['rain', 'fireplace', 'vinyl', 'deepSpace'];
      for (const t of types) {
        audioEngine.soundscape?.setVolume(t, 0);
      }
      set({
        volumes: { rain: 0, fireplace: 0, vinyl: 0, deepSpace: 0 },
        isAnyActive: false,
      });
    },
  };
});
