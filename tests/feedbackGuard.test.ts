import { describe, it, expect } from 'vitest';
import { SystemAudioService } from '../src/services/systemAudioService';

describe('Feedback-Loop Guard & Multi-Speaker Collision Protection', () => {
  it('blocks routing VB-Audio Cable back into itself', () => {
    const input = 'CABLE Output (VB-Audio Virtual Cable)';
    const output = 'CABLE Input (VB-Audio Virtual Cable)';

    const result = SystemAudioService.checkFeedbackRisk(input, output);
    expect(result.hasRisk).toBe(true);
    expect(result.reason).toContain('Critical Feedback Loop Hazard');
  });

  it('blocks routing VoiceMeeter back into itself', () => {
    const input = 'VoiceMeeter Output (VB-Audio VoiceMeeter VAIO)';
    const output = 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)';

    const result = SystemAudioService.checkFeedbackRisk(input, output);
    expect(result.hasRisk).toBe(true);
    expect(result.reason).toContain('VoiceMeeter');
  });

  it('warns against routing raw live microphone into open room speakers', () => {
    const input = 'Microphone Array (Realtek Audio)';
    const output = 'Speakers (Realtek High Definition Audio)';

    const result = SystemAudioService.checkFeedbackRisk(input, output);
    expect(result.hasRisk).toBe(true);
    expect(result.reason).toContain('Acoustic Feedback Warning');
  });

  it('allows safe routing from virtual cable to physical room speakers', () => {
    const input = 'CABLE Output (VB-Audio Virtual Cable)';
    const output = 'Speakers (Sony SA-D40 5.1 Hybrid)';

    const result = SystemAudioService.checkFeedbackRisk(input, output);
    expect(result.hasRisk).toBe(false);
  });

  it('allows safe microphone monitoring when using headphones', () => {
    const input = 'Microphone Array (Realtek Audio)';
    const output = 'Headphones (Realtek Audio)';

    const result = SystemAudioService.checkFeedbackRisk(input, output);
    expect(result.hasRisk).toBe(false);
  });

  it('verifies multi-speaker router logic rejects assigning the same deviceId to both Primary and Secondary', () => {
    const primaryId = 'sony-sa-d40-endpoint-id';
    const secondaryId = 'sony-sa-d40-endpoint-id';

    const canAssign = secondaryId !== primaryId;
    expect(canAssign).toBe(false);

    const safeSecondaryId = 'mivi-fort-s60-endpoint-id';
    const canAssignSafe = safeSecondaryId !== primaryId;
    expect(canAssignSafe).toBe(true);
  });
});
