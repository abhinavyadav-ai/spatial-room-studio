import { saveSpeakerCorrection, readSpeakerCorrection } from '../../audio/speakerCorrection';
import { nativeDualClient, type NativeDualDevice } from '../../services/nativeDualClient';
import { deviceAutoEqService } from '../../services/deviceAutoEqService';
import { useEffect, useReducer, useState } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { fidelityProfiles } from '../../audio/UltraFidelity';
import { DebouncedRangeInput, runTransitionSafe } from '../../utils/uiAudioIsolation';

interface EndpointCaps {
  device: number;
  name: string;
  defaultSampleRate: number;
  maxChannels: number;
  sharedSupported: { rates: number[]; formats: string[] };
  exclusiveSupported: { rates: number[]; formats: string[] };
  supports24Bit: boolean;
  supports32Bit: boolean;
}

export function UltraFidelityPanel() {
  const fx = audioEngine.ultraFidelity;
  const [, refresh] = useReducer(v => v + 1, 0);
  const [devices, setDevices] = useState<NativeDualDevice[]>([]);
  const [selected, setSelected] = useState('');
  const [exclusive, setExclusive] = useState(false);
  const [caps, setCaps] = useState<EndpointCaps | null>(null);
  const [busy, setBusy] = useState(false);
  const [underruns, setUnderruns] = useState<number | null>(null);
  const endpoint = audioEngine.fidelityOutput;
  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try { const res = await fetch('/api/native-dual/fidelity/status', {signal: controller.signal});
        const data = await res.json();
        if (!controller.signal.aborted) setUnderruns(res.ok && data.active ? data.underruns : null);
      } catch { if (!controller.signal.aborted) setUnderruns(null); }
    }, 2000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [endpoint]);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    nativeDualClient.getFidelityCapabilities(Number(selected))
      .then((c) => { if (!cancelled) setCaps(c); })
      .catch(() => { if (!cancelled) setCaps(null); });
    return () => { cancelled = true; };
  }, [selected]);
  const activeUnderruns = endpoint ? underruns : null;
  const activeCaps = selected && caps?.device === Number(selected) ? caps : null;
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden && fx.enabled) refresh(); }, 500);
    return () => clearInterval(timer);
  }, [fx]);
  const deviceName = devices.find(d => String(d.id) === selected)?.name;
  const telemetry = audioEngine.getAudiophileTelemetry();
  const autoEqStatus = deviceAutoEqService.getStatus();
  const measuredCorrection = readSpeakerCorrection(deviceName);
  const stats = fx.outputStats;
  const db = (v: number) => v > 0 ? (20*Math.log10(v)).toFixed(1) : '−∞';
  const formatRateList = (rates?: number[]) => rates && rates.length ? rates.map(r => (r >= 1000 ? `${(r / 1000).toFixed(r % 1000 === 0 ? 0 : 1)}k` : String(r))).join(' / ') : 'none reported';
  function update() { runTransitionSafe(() => { fx.update(); refresh(); }); }
  return <section className="nt-shell p-5 space-y-3">
    <div className="flex flex-wrap justify-between items-center gap-2">
      <div className="flex items-center gap-2.5">
        <h3 className="text-sm font-bold uppercase tracking-wider text-white">ULTRA FIDELITY X</h3>
        {fx.enabled && (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${
              telemetry.bitPerfectVerified ? 'nt-pill-emerald text-emerald-200' : 'nt-pill text-slate-300'
            }`}
            title={telemetry.bitPerfectReason}
          >
            {telemetry.bitPerfectVerified ? 'Bit-Perfect Verified' : telemetry.outputBackend}
          </span>
        )}
      </div>
      <button className="nt-btn px-3 py-1" disabled={busy} aria-pressed={fx.enabled} onClick={async () => {
        setBusy(true); setError('');
        try { if (fx.enabled) { if (audioEngine.fidelityOutput) audioEngine.stopPcmBridge(); fx.disable(); } else await fx.enable(); }
        catch { setError('Fidelity processing could not start.'); }
        finally { runTransitionSafe(() => { setBusy(false); refresh(); }); }
      }}>{fx.enabled ? 'Disable' : 'Enable'}</button></div>
    {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    {fx.enabled && <>
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-1.5">Profile <select className="bg-[#160c2e] rounded px-2 py-1 border border-white/15" value={fx.profile}
          onChange={e => { fx.profile = e.target.value as keyof typeof fidelityProfiles; update(); }}>
          {Object.keys(fidelityProfiles).map(p => <option key={p}>{p}</option>)}</select></label>
        <label className="flex items-center gap-1.5">Clarity intensity <DebouncedRangeInput min={0} max={100} value={Math.round(fx.intensity*100)}
          disabled={fx.profile === 'PURE FIDELITY'}
          onChange={val => { fx.intensity = val/100; update(); }}/> {fx.profile === 'PURE FIDELITY' ? '0% (Pure)' : `${Math.round(fx.intensity*100)}%`}</label>
        <button className="nt-btn px-3 py-1" aria-pressed={fx.bypass} onClick={() => { fx.bypass = !fx.bypass; update(); }}>
          {fx.bypass || fx.profile === 'PURE FIDELITY' ? 'A · Reference (Unity)' : 'B · RMS-Matched Processing'}</button>
        <label className="flex items-center gap-1.5">Bass floor <DebouncedRangeInput min={35} max={140} step={5} value={fx.speakerFloor}
          onChange={val => { fx.speakerFloor = val; update(); }}/> {fx.speakerFloor} Hz</label>
        <label className="flex items-center gap-1.5" title="Synthesizes upper harmonic cues in non-Pure profiles; disabled during Pure Fidelity">
          <input type="checkbox" disabled={fx.profile === 'PURE FIDELITY'} checked={fx.profile !== 'PURE FIDELITY' && fx.restoration}
            onChange={e => { fx.restoration = e.target.checked; update(); }}/> Synthesized harmonics (DSP)
        </label>
      </div>
      {(audioEngine.isDirectMode || audioEngine.processingMode === 'pure') && <p className="text-xs text-cyan-200">Direct / Pure playback bypasses the fidelity profile for unity passthrough.</p>}
      <div className="nt-recessed p-3 rounded-xl space-y-1.5 text-xs text-slate-200">
        <div className="flex flex-wrap justify-between gap-2">
          <span>Source: <strong>{telemetry.sourceCodec}</strong> · {telemetry.sourceBitDepth ? `${telemetry.sourceBitDepth}-bit` : 'depth unknown'} · {telemetry.sourceSampleRate ? `${telemetry.sourceSampleRate} Hz` : 'rate unknown'} {telemetry.isSourceLossless ? '(Lossless)' : ''}</span>
          <span>Processing: <strong>{telemetry.processingFormat}</strong> @ {telemetry.processingSampleRate} Hz · Headroom {telemetry.preampHeadroomDb.toFixed(1)} dB</span>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-slate-300">
          <span>Output: <strong>{telemetry.outputBackend}</strong> · {telemetry.outputFormat} · {telemetry.outputSampleRate ? `${telemetry.outputSampleRate} Hz` : 'OS Rate'} · Resampling: {telemetry.resamplingStatus}</span>
          <span>Dither: {telemetry.ditherStatus} · {telemetry.bitPerfectVerified ? 'True Bit-Perfect' : telemetry.bitPerfectReason}</span>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-slate-300">
          <span>Pre-limiter True Peak: {stats ? db(stats.inputPeak)+' dBTP' : '—'} · Limiter GR: {stats ? (-20*Math.log10(Math.max(stats.gain,1e-8))).toFixed(1)+' dB' : '—'} · Overs (pre/post): {stats ? `${stats.overs}/${stats.postOvers ?? 0}` : '—'} · Crest: {stats?.crestDb != null ? `${stats.crestDb.toFixed(1)} dB` : '—'}</span>
          <span>Master RMS: {stats ? db(stats.rms)+' dBFS' : '—'} · Peak: {stats ? db(stats.peak)+' dBFS' : '—'} · Integrated: {stats?.integrated != null ? `${stats.integrated.toFixed(1)} LUFS` : '—'} · Corr: {fx.correlation != null ? fx.correlation.toFixed(2) : '—'} · DC: {stats?.dcOffset != null ? stats.dcOffset.toExponential(1) : '—'}</span>
        </div>
        <div className="text-[11px] text-slate-400">
          Acoustic curve: {measuredCorrection ? `Mic-Measured Room Correction active (${deviceName})` : autoEqStatus.enabled ? `Estimated Acoustic Curve (${autoEqStatus.deviceCategory} -> ${autoEqStatus.matchedEqPreset})` : 'No mic calibration or estimated device curve active'}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <button className="nt-btn px-3 py-1" disabled={busy || !!audioEngine.fidelityOutput} onClick={async () => {
          setBusy(true); setError('');
          try { const list = (await nativeDualClient.getDevices()).filter(d => d.isOnline !== false);
            setDevices(list); setSelected(String(list[0]?.id ?? ''));
            if (!list.length) setError('No online WASAPI stereo endpoint found.');
          } catch { setError('Windows endpoint detection unavailable.'); } finally { setBusy(false); }
        }}>Find Windows outputs</button>
        {devices.length > 0 && <><select aria-label="Windows output" className="bg-[#160c2e] rounded px-2 py-1 border border-white/15" value={selected}
          disabled={busy || !!audioEngine.fidelityOutput} onChange={e => setSelected(e.target.value)}>
          {devices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <label className="flex items-center gap-1"><input type="checkbox" disabled={busy || !!audioEngine.fidelityOutput} checked={exclusive}
            onChange={e => setExclusive(e.target.checked)}/> Exclusive mode (Bit-Perfect eligible)</label></>}
        {(selected || audioEngine.fidelityOutput) && <button className="nt-btn px-3 py-1" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try { if (audioEngine.fidelityOutput) audioEngine.stopPcmBridge();
            else await audioEngine.openFidelityOutput(Number(selected), exclusive, deviceName); }
          catch (e) { setError(e instanceof Error ? e.message : 'Output unavailable.'); }
          finally { setBusy(false); refresh(); }
        }}>{audioEngine.fidelityOutput ? 'Return to system output' : 'Use WASAPI output'}</button>}
      </div>
      {activeCaps && !audioEngine.fidelityOutput && (
        <p className="text-[11px] text-slate-300">
          Endpoint capabilities · Shared: {formatRateList(activeCaps.sharedSupported.rates)} · Exclusive: {formatRateList(activeCaps.exclusiveSupported.rates)} · Formats: {(exclusive ? activeCaps.exclusiveSupported.formats : activeCaps.sharedSupported.formats).join(', ') || 'probe unavailable'}
        </p>
      )}
      {deviceName && !audioEngine.fidelityOutput && <div className="flex flex-wrap gap-3 text-xs">
        <button className="nt-btn px-3 py-1" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          let opened = false;
          try {
            if (audioEngine.playbackManager.getStatusSnapshot().state === 'PLAYING') throw new Error('Pause the music before measuring the speaker.');
            const { autoCalibrationSuite } = await import('../../audio/AutoCalibrationSuite');
            await audioEngine.openFidelityOutput(Number(selected), exclusive, deviceName, true);
            opened = true;
            const result = await autoCalibrationSuite.runAutoRoomEqSweep();
            if (audioEngine.fidelityOutput?.device !== deviceName) throw new Error('Measurement output changed.');
            saveSpeakerCorrection(deviceName, result.suggestedEqBands);
          } catch (e) { setError(e instanceof Error ? e.message : 'Room measurement unavailable.'); }
          finally { if (opened) audioEngine.stopPcmBridge(); setBusy(false); refresh(); }
        }}>Measure speaker with microphone · 6 s sweep</button>
        {measuredCorrection && <button className="nt-btn px-3 py-1" disabled={busy} onClick={() => { saveSpeakerCorrection(deviceName); refresh(); }}>Remove mic-measured correction</button>}
      </div>}
      {audioEngine.fidelityOutput && <p className="text-xs text-emerald-200">{audioEngine.fidelityOutput.device} · WASAPI {audioEngine.fidelityOutput.exclusive ? 'exclusive' : 'shared'} · {audioEngine.fidelityOutput.format} · {audioEngine.fidelityOutput.sampleRate} Hz · Underruns {activeUnderruns ?? '—'}</p>}
    </>}
  </section>;
}
