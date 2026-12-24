import { create } from 'zustand';
import {
  sleepTimerService,
  type SleepTimerState,
  type SleepPreset,
  type FadeWindowMinutes,
} from '../services/sleepTimerService';

export interface SleepTimerStoreState extends SleepTimerState {
  isOpen: boolean;
  toggleOpen: () => void;
  setOpen: (open: boolean) => void;
  startTimer: (preset: SleepPreset, customMinutes?: number) => void;
  cancelTimer: () => void;
  setFadeWindow: (minutes: FadeWindowMinutes) => void;
  clearToast: () => void;
  formattedTime: string;
}

export const useSleepTimerStore = create<SleepTimerStoreState>((set) => {
  // Subscribe to service updates
  sleepTimerService.subscribe((state) => {
    set({
      ...state,
      formattedTime: sleepTimerService.formatRemainingTime(),
    });
  });

  const initialState = sleepTimerService.getState();

  return {
    ...initialState,
    isOpen: false,
    formattedTime: sleepTimerService.formatRemainingTime(),
    toggleOpen: () => set((s) => ({ isOpen: !s.isOpen })),
    setOpen: (open) => set({ isOpen: open }),
    startTimer: (preset, customMinutes) => {
      sleepTimerService.startTimer(preset, customMinutes);
    },
    cancelTimer: () => {
      sleepTimerService.cancelTimer();
    },
    setFadeWindow: (minutes) => {
      sleepTimerService.setFadeWindow(minutes);
    },
    clearToast: () => {
      sleepTimerService.clearToast();
    },
  };
});
