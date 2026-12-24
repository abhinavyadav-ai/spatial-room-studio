import type { PingToneType } from '../types/device';
import { resolveValidSinkId } from '../utils/audioDeviceUtils';
import { audioEngine } from './AudioEngine';

class PingSynthesizer {
  private getAudioContext(): AudioContext {
    audioEngine.ensureContextRunning();
    return audioEngine.ctx;
  }

  /**
   * Plays a calibrated acoustic test ping routed to the target audio device ID.
   * - 'high' = 440Hz A4 test chime (satellite speakers & soundbars)
   * - 'sub' = 100Hz punchy bass pulse (subwoofer verification)
   */
  public async playPing(deviceId: string, type: PingToneType = 'high'): Promise<void> {
    const ctx = this.getAudioContext();
    const dest = ctx.createMediaStreamDestination();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const now = ctx.currentTime;
    const freq = type === 'high' ? 440 : 100;

    osc.type = type === 'high' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    if (type === 'high') {
      // 440Hz chime: 15ms attack, 350ms exponential decay
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.35, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    } else {
      // 100Hz subwoofer thump: 10ms punch, 400ms decay with pitch drop
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.4);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.65, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    }

    osc.connect(gain);
    gain.connect(dest);
    // Also connect to ctx.destination as fallback
    gain.connect(ctx.destination);

    // Route via HTMLAudioElement setSinkId for guaranteed hardware routing in Chrome/Electron
    const audio = new Audio();
    audio.srcObject = dest.stream;

    const validSinkId = await resolveValidSinkId(deviceId, 'default');
    if ('setSinkId' in audio && typeof (audio as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId === 'function') {
      try {
        if (validSinkId && validSinkId !== 'default') {
          await (audio as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId(validSinkId);
        }
      } catch (err) {
        console.warn('setSinkId routing warning:', err);
      }
    }

    try {
      await audio.play();
    } catch {
      // If autoplay policy blocks element, Web Audio ctx.destination still produces sound
    }

    osc.start(now);
    osc.stop(now + 0.5);

    setTimeout(() => {
      audio.pause();
      audio.srcObject = null;
    }, 550);
  }
}

export const pingSynthesizer = new PingSynthesizer();
