export interface AudioDeviceInfo {
  deviceId: string;
  groupId: string;
  kind: 'audiooutput' | 'audioinput';
  label: string;
  deviceType?: 'aux' | 'bluetooth' | 'other';
  badge?: string;
}

export type SpeakerRole = 'primary' | 'secondary' | 'none';

export type PingToneType = 'high' | 'sub'; // 440Hz high or 100Hz sub punch
