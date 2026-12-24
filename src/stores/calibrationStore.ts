import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { calibrationEngine, type CalibrationTestType, type CalibrationStepInfo } from '../audio/CalibrationEngine';
import { audioEngine } from '../audio/AudioEngine';

export interface CalibrationProfile {
  id: string;
  name: string;
  timestamp: string;
  primaryDeviceId: string;
  secondaryDeviceId?: string | null;
  latencyOffsetMs: number;
  balance: number;
  subwooferTrimDb: number;
  referenceVolume: number;
}

interface CalibrationState {
  currentStep: number; // 1 to 9
  activeTab: 'wizard' | 'individual' | 'ai-suite';
  activeTest: CalibrationTestType | null;
  isSignalPlaying: boolean;
  sweepFrequencyHz: number;
  fullSystemStepInfo: CalibrationStepInfo | null;

  // Working Calibration Parameters
  calibratedOutputDeviceId: string;
  calibratedLatencyMs: number;
  calibratedBalance: number;
  calibratedSubwooferTrimDb: number;
  calibratedReferenceVolume: number;
  lastSavedProfileTimestamp: string | null;

  profiles: CalibrationProfile[];

  // Actions
  setStep: (step: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  setActiveTab: (tab: 'wizard' | 'individual' | 'ai-suite') => void;
  startTest: (testType: CalibrationTestType) => void;
  stopTest: () => void;
  setCalibratedLatency: (ms: number) => void;
  setCalibratedBalance: (bal: number) => void;
  setCalibratedSubwooferTrim: (db: number) => void;
  setCalibratedVolume: (vol: number) => void;
  saveCalibrationProfile: (name?: string) => CalibrationProfile;
  loadProfile: (profile: CalibrationProfile) => void;
}

export const useCalibrationStore = create<CalibrationState>()(
  persist(
    (set, get) => ({
      currentStep: 1,
      activeTab: 'wizard',
      activeTest: null,
      isSignalPlaying: false,
      sweepFrequencyHz: 30,
      fullSystemStepInfo: null,

      calibratedOutputDeviceId: 'default',
      calibratedLatencyMs: 0,
      calibratedBalance: 0.0,
      calibratedSubwooferTrimDb: 0.0,
      calibratedReferenceVolume: 1.0,
      lastSavedProfileTimestamp: null,

      profiles: [],

      setStep: (step: number) => {
        get().stopTest();
        set({ currentStep: Math.max(1, Math.min(9, step)) });
      },

      nextStep: () => {
        get().stopTest();
        set({ currentStep: Math.min(9, get().currentStep + 1) });
      },

      prevStep: () => {
        get().stopTest();
        set({ currentStep: Math.max(1, get().currentStep - 1) });
      },

      setActiveTab: (tab: 'wizard' | 'individual' | 'ai-suite') => {
        get().stopTest();
        set({ activeTab: tab });
      },

      startTest: (testType: CalibrationTestType) => {
        set({ activeTest: testType, isSignalPlaying: true });
        calibrationEngine.startTestSignal(testType);
      },

      stopTest: () => {
        calibrationEngine.stopTestSignal();
        set({
          activeTest: null,
          isSignalPlaying: false,
          sweepFrequencyHz: 30,
          fullSystemStepInfo: null,
        });
      },

      setCalibratedLatency: (ms: number) => {
        set({ calibratedLatencyMs: Math.max(0, Math.min(800, ms)) });
      },

      setCalibratedBalance: (bal: number) => {
        const clamped = Math.max(-1.0, Math.min(1.0, bal));
        set({ calibratedBalance: clamped });
        audioEngine.stereoBalance.setBalance(clamped);
      },

      setCalibratedSubwooferTrim: (db: number) => {
        const clamped = Math.max(-12, Math.min(6, db));
        set({ calibratedSubwooferTrimDb: clamped });
      },

      setCalibratedVolume: (vol: number) => {
        const clamped = Math.max(0, Math.min(1.5, vol));
        set({ calibratedReferenceVolume: clamped });
        audioEngine.setMasterVolume(clamped);
      },

      saveCalibrationProfile: (name: string = 'Room Baseline Calibration') => {
        const {
          calibratedOutputDeviceId,
          calibratedLatencyMs,
          calibratedBalance,
          calibratedSubwooferTrimDb,
          calibratedReferenceVolume,
          profiles,
        } = get();

        const timestamp = new Date().toISOString();
        const newProfile: CalibrationProfile = {
          id: `profile-${Date.now()}`,
          name,
          timestamp,
          primaryDeviceId: calibratedOutputDeviceId,
          latencyOffsetMs: calibratedLatencyMs,
          balance: calibratedBalance,
          subwooferTrimDb: calibratedSubwooferTrimDb,
          referenceVolume: calibratedReferenceVolume,
        };

        set({
          profiles: [newProfile, ...profiles.slice(0, 9)], // Keep up to 10 profiles
          lastSavedProfileTimestamp: timestamp,
        });

        return newProfile;
      },

      loadProfile: (profile: CalibrationProfile) => {
        set({
          calibratedOutputDeviceId: profile.primaryDeviceId,
          calibratedLatencyMs: profile.latencyOffsetMs,
          calibratedBalance: profile.balance,
          calibratedSubwooferTrimDb: profile.subwooferTrimDb,
          calibratedReferenceVolume: profile.referenceVolume,
        });

        audioEngine.stereoBalance.setBalance(profile.balance);
        audioEngine.setMasterVolume(profile.referenceVolume);
      },
    }),
    {
      name: 'spatial-calibration-storage',
      partialize: (state) => ({
        calibratedOutputDeviceId: state.calibratedOutputDeviceId,
        calibratedLatencyMs: state.calibratedLatencyMs,
        calibratedBalance: state.calibratedBalance,
        calibratedSubwooferTrimDb: state.calibratedSubwooferTrimDb,
        calibratedReferenceVolume: state.calibratedReferenceVolume,
        lastSavedProfileTimestamp: state.lastSavedProfileTimestamp,
        profiles: state.profiles,
      }),
    }
  )
);

// Subscribe calibrationEngine callbacks to store
calibrationEngine.onFrequencyUpdate = (hz: number) => {
  useCalibrationStore.setState({ sweepFrequencyHz: hz });
};

calibrationEngine.onStepUpdate = (info: CalibrationStepInfo) => {
  useCalibrationStore.setState({ fullSystemStepInfo: info });
};

calibrationEngine.onComplete = () => {
  useCalibrationStore.setState({ activeTest: null, isSignalPlaying: false });
};
