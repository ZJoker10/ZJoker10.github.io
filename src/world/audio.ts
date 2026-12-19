/**
 * Procedural WebAudio soundscape — no audio files.
 * Off by default; the AudioContext is only created on a user gesture.
 */

export interface AudioHandle {
  enabled(): boolean;
  toggle(): boolean;
  setMotion(speedRatio: number, night: boolean): void;
  chime(): void;
  pickup(): void;
  dispose(): void;
}

export function createAudio(): AudioHandle {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let humOsc: OscillatorNode | null = null;
  let humGain: GainNode | null = null;
  let humFilter: BiquadFilterNode | null = null;
  let on = false;
  let speedRatio = 0;
  let targetRatio = 0;
  let noiseSrc: AudioBufferSourceNode | null = null;

  function build(): boolean {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      // Ocean / wind bed from filtered noise
      const len = Math.floor(ctx.sampleRate * 2.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buf;
      noiseSrc.loop = true;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.value = 520;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.32;
      // slow swell LFO
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.11;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.12;
      lfo.connect(lfoGain);
      lfoGain.connect(noiseGain.gain);
      lfo.start();
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(master);
      noiseSrc.start();

      // Rover hum
      humOsc = ctx.createOscillator();
      humOsc.type = 'sawtooth';
      humOsc.frequency.value = 62;
      humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.value = 240;
      humGain = ctx.createGain();
      humGain.gain.value = 0;
      humOsc.connect(humFilter);
      humFilter.connect(humGain);
      humGain.connect(master);
      humOsc.start();
      return true;
    } catch {
      ctx = null;
      master = null;
      return false;
    }
  }

  function blip(freq: number, startAt: number, dur: number, type: OscillatorType, vol: number): void {
    if (!ctx || !master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(vol, startAt + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(startAt);
    osc.stop(startAt + dur + 0.05);
  }

  return {
    enabled: () => on,
    toggle() {
      on = !on;
      if (on) {
        if (!ctx && !build()) {
          on = false;
          return false;
        }
        if (ctx && master) {
          void ctx.resume().catch(() => {});
          const now = ctx.currentTime;
          master.gain.cancelScheduledValues(now);
          master.gain.setValueAtTime(master.gain.value, now);
          master.gain.linearRampToValueAtTime(0.5, now + 0.4);
        }
      } else if (ctx && master) {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + 0.25);
      }
      return on;
    },
    setMotion(ratio: number, night: boolean) {
      targetRatio = Math.min(1, Math.max(0, ratio));
      if (!ctx || !humGain || !humOsc || !humFilter) return;
      speedRatio += (targetRatio - speedRatio) * 0.08;
      const now = ctx.currentTime;
      humGain.gain.setTargetAtTime(on ? 0.05 + speedRatio * 0.14 : 0, now, 0.08);
      humOsc.frequency.setTargetAtTime((night ? 50 : 58) + speedRatio * 54, now, 0.1);
      humFilter.frequency.setTargetAtTime(200 + speedRatio * 520, now, 0.1);
    },
    chime() {
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.02;
      blip(523.25, t, 0.5, 'sine', 0.2);
      blip(659.25, t + 0.08, 0.5, 'sine', 0.16);
      blip(783.99, t + 0.16, 0.65, 'triangle', 0.12);
    },
    pickup() {
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.02;
      [880, 1108.73, 1318.51, 1760].forEach((f, i) => blip(f, t + i * 0.065, 0.28, 'triangle', 0.16));
    },
    dispose() {
      try {
        noiseSrc?.stop();
        humOsc?.stop();
        void ctx?.close();
      } catch {
        /* ignore */
      }
      ctx = null;
      master = null;
    },
  };
}
