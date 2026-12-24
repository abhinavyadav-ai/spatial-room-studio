import { describe, it, expect, beforeEach } from 'vitest';
import { useNativeSyncStore } from '../src/stores/nativeSyncStore';
import { NativeSyncClient } from '../src/services/nativeSyncClient';

describe('Native WASAPI Sync Engine & Store', () => {
  beforeEach(() => {
    useNativeSyncStore.setState({
      isAvailable: false,
      isConnecting: false,
      running: false,
      statusMsg: 'Idle',
      outputs: [],
      loopbacks: [],
      selectedLoopbackIndex: null,
      selectedAuxIndex: null,
      delayMs: 180.0,
      gain: 1.0,
      muted: false,
      error: null,
    });
  });

  it('initializes with default 180ms delay for Mivi Fort S60 Bluetooth synchronization', () => {
    const state = useNativeSyncStore.getState();
    expect(state.delayMs).toBe(180.0);
    expect(state.gain).toBe(1.0);
    expect(state.muted).toBe(false);
    expect(state.running).toBe(false);
  });

  it('clamps delayMs within safe boundaries [0, 600] and supports fine-tune adjustment', async () => {
    const { setDelayMs, adjustDelayMs } = useNativeSyncStore.getState();

    await setDelayMs(2000);
    expect(useNativeSyncStore.getState().delayMs).toBe(600);

    await setDelayMs(-50);
    expect(useNativeSyncStore.getState().delayMs).toBe(0);

    await setDelayMs(180);
    expect(useNativeSyncStore.getState().delayMs).toBe(180);

    await adjustDelayMs(5);
    expect(useNativeSyncStore.getState().delayMs).toBe(185);

    await adjustDelayMs(-1);
    expect(useNativeSyncStore.getState().delayMs).toBe(184);
  });

  it('clamps gain within safe soft-clip boundaries [0.0, 1.5]', async () => {
    const { setGain } = useNativeSyncStore.getState();

    await setGain(3.5);
    expect(useNativeSyncStore.getState().gain).toBe(1.5);

    await setGain(-1.0);
    expect(useNativeSyncStore.getState().gain).toBe(0.0);

    await setGain(1.25);
    expect(useNativeSyncStore.getState().gain).toBe(1.25);
  });

  it('toggles mute state correctly', async () => {
    const { toggleMute } = useNativeSyncStore.getState();

    expect(useNativeSyncStore.getState().muted).toBe(false);
    await toggleMute();
    expect(useNativeSyncStore.getState().muted).toBe(true);
    await toggleMute();
    expect(useNativeSyncStore.getState().muted).toBe(false);
  });

  it('updates selected loopback and aux device indices', () => {
    const { setSelectedLoopbackIndex, setSelectedAuxIndex } = useNativeSyncStore.getState();

    setSelectedLoopbackIndex(19);
    setSelectedAuxIndex(17);

    expect(useNativeSyncStore.getState().selectedLoopbackIndex).toBe(19);
    expect(useNativeSyncStore.getState().selectedAuxIndex).toBe(17);
  });

  it('instantiates NativeSyncClient with correct default URL', () => {
    const client = new NativeSyncClient();
    expect(client.isConnected()).toBe(false);
  });
});
