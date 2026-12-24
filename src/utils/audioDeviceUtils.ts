/**
 * Audio Device Utility Helpers
 * Safe sinkId validation to eliminate Chrome/Electron NotFoundError: Requested device not found
 */

/**
 * Validates whether a requested audio output sinkId is physically available on the system.
 * If the deviceId is empty, 'default', 'communications', or stale (e.g. disconnected Bluetooth speaker),
 * this returns the safe fallback ('default' or null) and avoids throwing NotFoundError.
 */
export async function resolveValidSinkId(
  requestedId: string | null | undefined,
  fallback: 'default' | null = 'default'
): Promise<string | null> {
  if (!requestedId || requestedId === 'default' || requestedId === 'communications' || requestedId.trim() === '') {
    return 'default';
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return 'default';
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const exists = devices.some(
      (d) => d.kind === 'audiooutput' && d.deviceId === requestedId
    );
    if (exists) {
      return requestedId;
    }
  } catch (err) {
    console.warn('[AudioDeviceUtils] Failed to enumerate audio devices:', err);
  }

  // Requested device is not currently connected to the system
  console.log(`[AudioDeviceUtils] Audio device ID "${requestedId}" is not present in hardware outputs. Using fallback: ${fallback}`);
  return fallback;
}
