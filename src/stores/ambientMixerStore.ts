import { create } from 'zustand';
import { audioEngine } from '../audio/AudioEngine';
import type { AmbientLayerId, AmbientLayerVolumes } from '../audio/AmbientMixer';

export interface AmbientMixerState {
  volumes: AmbientLayerVolumes;
  isMuted: boolean;
  activeLayers: AmbientLayerId[];
  setLayerVolume: (id: AmbientLayerId, volume: number) => void;
  toggleMute: () => void;
  setMuted: (muted: boolean) => void;
  resetAll: () => void;
}

export const useAmbientMixerStore = create<AmbientMixerState>((set) => {
  const mixer = audioEngine.ambientMixer;
  const initialVols = mixer
    ? mixer.getVolumes()
    : { rain: 0, fireplace: 0, vinyl: 0, nightWind: 0, binaural40: 0 };
  const initialMuted = mixer ? mixer.getIsMuted() : false;
  const initialActive = mixer ? mixer.getActiveLayers() : [];

  return {
    volumes: initialVols,
    isMuted: initialMuted,
    activeLayers: initialActive,

    setLayerVolume: (id, volume) => {
      audioEngine.ambientMixer?.setLayerVolume(id, volume);
      set({
        volumes: audioEngine.ambientMixer?.getVolumes() ?? initialVols,
        activeLayers: audioEngine.ambientMixer?.getActiveLayers() ?? [],
      });
    },

    toggleMute: () => {
      const muted = audioEngine.ambientMixer?.toggleMute() ?? false;
      set({
        isMuted: muted,
        activeLayers: audioEngine.ambientMixer?.getActiveLayers() ?? [],
      });
    },

    setMuted: (muted) => {
      audioEngine.ambientMixer?.setMuted(muted);
      set({
        isMuted: muted,
        activeLayers: audioEngine.ambientMixer?.getActiveLayers() ?? [],
      });
    },

    resetAll: () => {
      audioEngine.ambientMixer?.resetAll();
      set({
        volumes: audioEngine.ambientMixer?.getVolumes() ?? {
          rain: 0,
          fireplace: 0,
          vinyl: 0,
          nightWind: 0,
          binaural40: 0,
        },
        activeLayers: [],
      });
    },
  };
});
