import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const processors = {};
const code = readFileSync(new URL('../src/audio/ultra-fidelity.worklet.js', import.meta.url), 'utf8');
class AudioProcessor { port = { postMessage: data => { this.last = data; } }; }
new Function('AudioWorkletProcessor','registerProcessor','sampleRate',code)(
  AudioProcessor,(name,cls) => { processors[name] = cls; },48000);
const profile = new processors['ultra-fidelity-x']();
const limiter = new processors['ultra-fidelity-output']();
const pair = () => [[new Float32Array(128), new Float32Array(128)]];
const source = pair(), processed = pair(), final = pair();
let maximum = 0, maxBypassError = 0;
const times = [];
for (let block = 0; block < 2250; block++) {
  for(let i = 0; i < 128; i++) {
    const t = (block*128+i)/48000;
    const x = block < 40 ? 0 : block < 400 ? .3*Math.sin(2*Math.PI*1000*t) :
      block < 800 ? (i===64 ? 1.5 : 0) : 1.4*Math.sin(2*Math.PI*12000*t+Math.PI/4);
    source[0][0][i]=x;
    source[0][1][i]=block<800 ? x : -x;
  }
  const start = performance.now();
  profile.process(source,processed);
  limiter.process(processed,final);
  times.push(performance.now()-start);
  for(let i=0;i<128;i++) {
    maxBypassError=Math.max(maxBypassError,Math.abs(processed[0][0][i]-source[0][0][i]));
    maximum=Math.max(maximum,Math.abs(final[0][0][i]));
    assert.ok(Number.isFinite(final[0][1][i]));
    if(block<40) assert.equal(final[0][0][i],0);
  }
}
assert.equal(maxBypassError,0);
assert.ok(maximum<.892);
assert.ok(profile.last < -.99);
assert.ok(limiter.last.inputPeak>1.35);
console.log({peakDbFS:20*Math.log10(maximum),inputEstimateDbTP:20*Math.log10(limiter.last.inputPeak),
  antiPhaseCorrelation:profile.last,referenceMaxError:maxBypassError,
  pairedProcessorP95Ms:times.sort((a,b)=>a-b)[Math.floor(times.length*.95)]});


// Audit every shipped profile using the same coefficients as the control panel.
const profileCode = readFileSync(new URL('../src/audio/UltraFidelity.ts', import.meta.url),'utf8');
const profileData = profileCode.match(/export const fidelityProfiles = ([\s\S]+?) as const;/)[1];
const presets = new Function('return ('+profileData+')')();
const signatures = new Set();
for (const [name,settings] of Object.entries(presets)) {
  const fx = new processors['ultra-fidelity-x']();
  fx.port.onmessage({data:{...settings,intensity:1,bypass:false,restoration:false}});
  let referenceEnergy=0,processedEnergy=0,error=0;
  for(let b=0;b<800;b++){
    for(let i=0;i<128;i++){
      const t=(128*b+i)/48000;
      const x=.12*Math.sin(2*Math.PI*95*t)+.12*Math.sin(2*Math.PI*310*t)+.07*Math.sin(2*Math.PI*2600*t)+.03*Math.sin(2*Math.PI*6600*t);
      source[0][0][i]=source[0][1][i]=x;
    }
    fx.process(source,processed);
    if (b>500) for(let i=0;i<128;i++){
      const x=source[0][0][i], y=processed[0][0][i];
      assert.equal(y,processed[0][1][i]);
      error+=(x-y)**2;referenceEnergy+=x*x;processedEnergy+=y*y;
    }
  }
  const diff=10*Math.log10(processedEnergy/referenceEnergy);
  assert.ok(Math.abs(diff)<.15);
  if(name==='PURE FIDELITY') assert.equal(error,0);
  signatures.add(error.toFixed(6));
  console.log(name,'RMS delta',diff.toFixed(4),'dB');
}
assert.equal(signatures.size,5);
