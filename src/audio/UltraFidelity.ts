import processor from './ultra-fidelity.worklet.js?raw';

export const fidelityProfiles = {
  'PURE FIDELITY': { mud: 0, presence: 0, deess: 0, bass: 0, width: 0 },
  'CRYSTAL VOICE': { mud: .32, presence: .12, deess: .48, bass: 0, width: 0 },
  'STUDIO REFERENCE': { mud: .10, presence: 0, deess: .12, bass: 0, width: 0 },
  'AUDIOPHILE X': { mud: .17, presence: .07, deess: .19, bass: .08, width: .04 },
  'CINEMA MASTER': { mud: .22, presence: .10, deess: .16, bass: .22, width: .12 },
} as const;

export class UltraFidelity {
  profile: keyof typeof fidelityProfiles = 'PURE FIDELITY';
  intensity = .65;
  restoration = false;
  speakerFloor = 55;
  bypass = false;
  correlation: number | null = null;
  private node?: AudioWorkletNode;
  private loading?: Promise<void>;

  private protection?: AudioWorkletNode;
  private registered = false;
  outputStats: {
    inputPeak: number;
    gain: number;
    overs: number;
    postOvers?: number;
    rms: number;
    peak: number;
    integrated: number | null;
    crestDb?: number | null;
    dcOffset?: number;
  } | null = null;
  private routingChanged: () => void;
  disable: () => void = () => {};

  constructor(context: AudioContext, input: GainNode, output: GainNode, master: GainNode,
    destination: GainNode, routingChanged: () => void) {
    this.routingChanged = routingChanged;
    this.enable = () => {
      if (this.node) return Promise.resolve();
      if (this.loading) return this.loading;
      this.loading = (async () => {
        if (!this.registered) {
          const url = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }));
          try { await context.audioWorklet.addModule(url); this.registered = true; }
          finally { URL.revokeObjectURL(url); }
        }
        const options: AudioWorkletNodeOptions = {
          numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
        };
        const node = new AudioWorkletNode(context, 'ultra-fidelity-x', options);
        const protection = new AudioWorkletNode(context, 'ultra-fidelity-output', options);
        node.port.onmessage = e => { this.correlation = e.data; };
        protection.port.onmessage = e => { this.outputStats = e.data; };
        this.disable = () => {
          if (!this.node) return;
          input.disconnect(node); node.disconnect(); node.port.close();
          master.disconnect(protection); protection.disconnect(); protection.port.close();
          input.connect(output); master.connect(destination);
          this.node = this.protection = undefined;
          this.correlation = this.outputStats = null;
          routingChanged();
        };
        node.onprocessorerror = protection.onprocessorerror = this.disable;
        input.disconnect(output); input.connect(node); node.connect(output);
        master.disconnect(destination); master.connect(protection); protection.connect(destination);
        this.node = node;
        this.protection = protection;
        this.update();
        routingChanged();
      })().finally(() => { this.loading = undefined; });
      return this.loading;
    };
  }
  enable: () => Promise<void>;
  resetMeter() { this.protection?.port.postMessage('reset'); }
  bypassProtection(bypass: boolean) { this.protection?.port.postMessage(bypass); }
  get enabled() { return Boolean(this.node); }
  update() {
    const pure = this.profile === 'PURE FIDELITY';
    this.node?.port.postMessage({
      ...fidelityProfiles[this.profile],
      intensity: pure ? 0 : this.intensity,
      restoration: pure ? false : this.restoration,
      speakerFloor: this.speakerFloor,
      bypass: this.bypass || pure,
    });
    this.routingChanged();
  }
}
