// Complementary first-order bands sum to the dry sample at unity.
// Filter state and coefficients use JS double precision. Audio ports carry Float32.
class UltraFidelityProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.state = new Float64Array(12);
    this.coeff = Float64Array.from([55, 155, 460, 1700, 4500, 8500],
      hz => -Math.expm1(-2 * Math.PI * Math.min(hz, sampleRate * .43) / sampleRate));
    this.config = { mud: 0, presence: 0, deess: 0, bass: 0, width: 0, restoration: false, intensity: .5, bypass: true };
    this.port.onmessage = ({data}) => {
      this.config = data;
      const floor = Math.max(35, Math.min(140, data.speakerFloor || 55));
      this.coeff[0] = -Math.expm1(-2*Math.PI*floor/sampleRate);
    };
    this.dryPower = this.wetPower = this.mudPower = this.highPower = 0;
    this.leftPower = this.rightPower = this.cross = 0;
    this.match = 1;
    this.mix = this.mud = this.presence = this.deess = this.bass = this.width = this.restore = 0;
    this.frames = 0;
    this.slow = -Math.expm1(-128 / (.45 * sampleRate));
    this.ramp = -Math.expm1(-1 / (.012 * sampleRate));
  }
  process(inputs, outputs) {
    const output = outputs[0], input = inputs[0];
    if (!output.length || !input.length) return true;
    const left = input[0], right = input[1] || left;
    const cfg = this.config;
    const n = output[0].length;
    const energy = Math.max(1e-10, this.dryPower);
    const mud = cfg.mud * Math.min(1, this.mudPower / energy * 4);
    const deess = cfg.deess * Math.min(1, this.highPower / energy * 7);
    const corr = this.cross / Math.sqrt(Math.max(1e-18, this.leftPower * this.rightPower));
    const width = cfg.width * Math.max(0, Math.min(1, corr));
    const bass = cfg.bass / (1 + 6 * Math.sqrt(energy));
    const matchTarget = this.wetPower > 1e-9 ? Math.max(.8, Math.min(1.25, Math.sqrt(energy / this.wetPower))) : 1;
    let dry = 0, wet = 0, muddy = 0, high = 0, ll = 0, rr = 0, lr = 0;
    for (let i = 0; i < n; ++i) {
      this.mud += this.ramp*(mud-this.mud);
      this.presence += this.ramp*(cfg.presence-this.presence);
      this.deess += this.ramp*(deess-this.deess);
      this.bass += this.ramp*(bass-this.bass);
      this.width += this.ramp*(width-this.width);
      this.restore += this.ramp*((cfg.restoration ? 1 : 0)-this.restore);
      const l = Number.isFinite(left[i]) ? left[i] : 0;
      const r = Number.isFinite(right[i]) ? right[i] : 0;
      dry += l*l + r*r;
      let a = 0, b = 0;
      for (let ch = 0; ch < 2; ++ch) {
        const x = ch ? r : l, offset = ch * 6;
        for (let k = 0; k < 6; ++k) {
          const j = offset + k;
          this.state[j] += this.coeff[k] * (x - this.state[j]);
        }
        const s = this.state;
        const low = s[offset+1] - s[offset];
        const box = s[offset+2] - s[offset+1];
        const voice = s[offset+4] - s[offset+3];
        const sib = s[offset+5] - s[offset+4];
        muddy += box*box;
        high += sib*sib;
        // Keep attacks dry when their crest rises above the slower programme envelope.
        const transientBlend = Math.min(1, 3*Math.sqrt(energy)/(Math.abs(x)+1e-8));
        let y = x + transientBlend*(this.bass*low - this.mud*box + this.presence*voice - this.deess*sib);
        if (this.restore > .0001 && energy > .00004) {
          // Odd harmonics synthesized from the presence band. Suppress them on hiss-heavy input.
          const gate = Math.max(0, 1 - this.highPower / energy * 5);
          const harmonic = Math.max(-0.25, Math.min(0.25, voice * voice * voice));
          y += this.restore * .065 * gate * harmonic;
        }
        if (ch) b = y; else a = y;
      }
      const side = (a-b) * .5 * this.width;
      a += side; b -= side;
      wet += a*a + b*b;
      this.match += this.ramp * (matchTarget - this.match);
      this.mix += this.ramp * ((cfg.bypass ? 0 : cfg.intensity) - this.mix);
      const rawL = l + this.mix * (a * this.match - l);
      const rawR = r + this.mix * (b * this.match - r);
      const outL = Number.isFinite(rawL) ? rawL : 0;
      const outR = Number.isFinite(rawR) ? rawR : 0;
      output[0][i] = outL;
      if (output[1]) output[1][i] = outR;
      ll += outL*outL; rr += outR*outR; lr += outL*outR;
    }
    for (let j = 0; j < 12; j++) {
      if (Math.abs(this.state[j]) < 1e-24) this.state[j] = 0;
    }
    const k = this.slow, scale = .5/n;
    this.dryPower += k * (dry*scale - this.dryPower);
    this.wetPower += k * (wet*scale - this.wetPower);
    this.mudPower += k * (muddy*scale - this.mudPower);
    this.highPower += k * (high*scale - this.highPower);
    this.leftPower += k * (ll/n - this.leftPower);
    this.rightPower += k * (rr/n - this.rightPower);
    this.cross += k * (lr/n - this.cross);
    this.frames += n;
    if (this.frames >= sampleRate/2) {
      this.frames = 0;
      this.port.postMessage(this.leftPower*this.rightPower > 1e-16
        ? Math.max(-1, Math.min(1, this.cross/Math.sqrt(this.leftPower*this.rightPower))) : null);
    }
    return true;
  }
}
registerProcessor('ultra-fidelity-x', UltraFidelityProcessor);
// Four-phase windowed-sinc peak estimator and linked stereo lookahead gain.
// Stereo K-weighting followed by overlapping 400 ms blocks and two-stage gating.
class ProgrammeMeter {
  constructor(rate) {
    const k = Math.tan(Math.PI*1681.974450955533/rate), q = .7071752369554196;
    const vh = 10**(3.999843853973347/20), vb = vh**.4996667741545416;
    const den = 1+k/q+k*k;
    const hp = Math.tan(Math.PI*38.13547087602444/rate), hq = .5003270373238773;
    const hd = 1+hp/hq+hp*hp;
    this.coeff = [(vh+vb*k/q+k*k)/den, 2*(k*k-vh)/den, (vh-vb*k/q+k*k)/den,
      2*(k*k-1)/den, (1-k/q+k*k)/den, 1,-2,1,2*(hp*hp-1)/hd,(1-hp/hq+hp*hp)/hd];
    this.state = new Float64Array(8);
    this.slices = new Float64Array(4);
    this.hist = new Uint32Array(1001);
    this.energy = new Float64Array(1001);
    this.step = Math.round(rate*.1);
    this.reset();
  }
  reset() {
    this.state.fill(0); this.slices.fill(0); this.hist.fill(0); this.energy.fill(0);
    this.frames = this.sum = this.blocks = this.total = this.count = 0;
  }
  filter(x, ch) {
    let j = ch*4;
    for (let k=0;k<10;k+=5) {
      const c=this.coeff, y=c[k]*x+this.state[j];
      this.state[j]=c[k+1]*x-c[k+3]*y+this.state[j+1];
      this.state[j+1]=c[k+2]*x-c[k+4]*y;
      x=y; j+=2;
    }
    return x;
  }
  add(l,r) {
    const a=this.filter(l,0), b=this.filter(r,1);
    this.sum+=a*a+b*b;
    if (++this.frames < this.step) return;
    this.slices[this.blocks%4]=this.sum/this.step;
    this.frames=this.sum=0;
    if (++this.blocks<4) return;
    const e=(this.slices[0]+this.slices[1]+this.slices[2]+this.slices[3])*.25;
    const lu=-.691+10*Math.log10(e);
    if (lu < -70) return;
    const idx=Math.max(0,Math.min(1000,Math.round((lu+70)*10)));
    this.hist[idx]++; this.energy[idx]+=e; this.total+=e; this.count++;
  }
  integrated() {
    if (!this.count) return null;
    const gate=-.691+10*Math.log10(this.total/this.count)-10;
    let count=0, sum=0;
    for(let i=Math.max(0,Math.ceil((gate+70)*10));i<this.hist.length;i++){
      count+=this.hist[i]; sum+=this.energy[i];
    }
    return count ? -.691+10*Math.log10(sum/count) : null;
  }
}

class FidelityOutput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.l = new Float32Array(64);
    this.r = new Float32Array(64);
    this.fir = new Float64Array(48);
    for (let phase = 1; phase < 4; phase++) {
      let sum = 0;
      for (let i = 0; i < 16; i++) {
        const x = i - 7 - phase/4;
        const c = Math.sin(Math.PI*x)/(Math.PI*x) * (.42-.5*Math.cos(2*Math.PI*i/15)+.08*Math.cos(4*Math.PI*i/15));
        this.fir[(phase-1)*16+i] = c;
        sum += c;
      }
      for (let i = 0; i < 16; i++) this.fir[(phase-1)*16+i] /= sum;
    }
    this.pos = 0;
    this.gain = 1;
    this.hold = 0;
    this.holdSamples = Math.max(40, Math.round(sampleRate * .001));
    this.release = -Math.expm1(-1/(sampleRate*.09));
    this.ceiling = 10**(-1.1/20);
    this.bypass = false;
    this.bypassMix = 0;
    this.started = false;
    this.meter = new ProgrammeMeter(sampleRate);
    this.power = this.outputPeak = this.sumL = this.sumR = 0;
    this.port.onmessage = e => {
      if (e.data === 'reset') {
        this.meter.reset();
        this.clipCount = 0;
        this.postClipCount = 0;
      } else {
        this.bypass = Boolean(e.data);
        if (!this.started) this.bypassMix = this.bypass ? 1 : 0;
      }
    };
    this.frames = this.maxPeak = this.clipCount = this.postClipCount = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0], out = outputs[0];
    if (!input.length || !out.length) return true;
    this.started = true;
    const l = input[0], r = input[1] || l;
    for (let i = 0; i < l.length; i++) {
      const p = this.pos;
      this.l[p] = Number.isFinite(l[i]) ? l[i] : 0;
      this.r[p] = Number.isFinite(r[i]) ? r[i] : 0;
      let peak = Math.max(Math.abs(this.l[p]), Math.abs(this.r[p]));
      for (let phase = 0; phase < 3; phase++) {
        let a = 0, b = 0;
        for (let j = 0; j < 16; j++) {
          const k = (p-j)&63, c = this.fir[phase*16+j];
          a += this.l[k]*c; b += this.r[k]*c;
        }
        peak = Math.max(peak, Math.abs(a), Math.abs(b));
      }
      this.maxPeak = Math.max(this.maxPeak, peak);
      if (peak > 1) this.clipCount++;
      const target = peak > this.ceiling ? this.ceiling/peak : 1;
      if (target < this.gain) { this.gain = target; this.hold = this.holdSamples; }
      else if (this.hold > 0) this.hold--;
      else this.gain += this.release*(target-this.gain);
      const targetMix = this.bypass ? 1 : 0;
      if (Math.abs(targetMix - this.bypassMix) < 1e-5) {
        this.bypassMix = targetMix;
      } else {
        this.bypassMix += this.release * (targetMix - this.bypassMix);
      }
      const ol = this.bypassMix === 1
        ? this.l[p]
        : this.bypassMix === 0
        ? this.l[(p - 32) & 63] * this.gain
        : this.l[(p - 32) & 63] * this.gain + this.bypassMix * (this.l[p] - this.l[(p - 32) & 63] * this.gain);
      const or = this.bypassMix === 1
        ? this.r[p]
        : this.bypassMix === 0
        ? this.r[(p - 32) & 63] * this.gain
        : this.r[(p - 32) & 63] * this.gain + this.bypassMix * (this.r[p] - this.r[(p - 32) & 63] * this.gain);
      out[0][i] = ol;
      if (out[1]) out[1][i] = or;
      const samplePeak = Math.max(Math.abs(ol), Math.abs(or));
      if (samplePeak > 1) this.postClipCount++;
      this.meter.add(ol,or);
      this.power += (ol*ol+or*or)*.5;
      this.sumL += ol;
      this.sumR += or;
      this.outputPeak = Math.max(this.outputPeak, samplePeak);
      this.pos = (p+1)&63;
    }
    this.frames += l.length;
    if (this.frames >= sampleRate/2) {
      const rms = Math.sqrt(this.power/this.frames);
      const crestDb = this.outputPeak > 1e-9 && rms > 1e-9 ? 20 * Math.log10(this.outputPeak / rms) : null;
      const dcOffset = Math.max(Math.abs(this.sumL / this.frames), Math.abs(this.sumR / this.frames));
      this.port.postMessage({
        inputPeak: this.maxPeak,
        gain: this.bypass ? 1 : this.gain,
        overs: this.clipCount,
        postOvers: this.postClipCount,
        rms,
        peak: this.outputPeak,
        integrated: this.meter.integrated(),
        crestDb,
        dcOffset,
      });
      this.power = this.outputPeak = this.frames = this.maxPeak = this.sumL = this.sumR = 0;
    }
    return true;
  }
}
registerProcessor('ultra-fidelity-output', FidelityOutput);
