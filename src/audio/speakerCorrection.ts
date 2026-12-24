const key = 'spatial-room-studio.measured-speakers.v1';

export function readSpeakerCorrection(device?: string | null): number[] | undefined {
  if (!device) return;
  try {
    const entry = JSON.parse(localStorage.getItem(key) || '{}')[device];
    if (Array.isArray(entry) && entry.length === 10 && entry.every(v => Number.isFinite(v) && v >= -5 && v <= 0)) return entry;
  } catch { /* Storage unavailable. */ }
}

export function saveSpeakerCorrection(device: string, gains?: number[]) {
  const entries = JSON.parse(localStorage.getItem(key) || '{}');
  if (gains) entries[device] = gains;
  else delete entries[device];
  localStorage.setItem(key, JSON.stringify(entries));
}
