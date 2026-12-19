/**
 * Procedural WebAudio soundscape — no audio files, no third-party samples.
 * Off by default; the AudioContext is only created after a user gesture.
 * The mute preference is remembered in localStorage (`zk-sound-v1`).
 */

const SOUND_KEY = 'zk-sound-v1';

function readSoundPreference(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === 'on';
  } catch {
    return false;
  }
}

function writeSoundPreference(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    /* storage unavailable — sound still works for this session */
  }
}

export interface AudioHandle {
  enabled(): boolean;
  toggle(): boolean;
  setMotion(speedRatio: number, night: boolean): void;
  chime(): void;
  pickup(): void;
  /** Short two-tone rover horn. */
  honk(): void;
  /** Landing / collision thump, scaled 0…1 by impact force. */
  impact(strength: number): void;
  /** Soft UI tick for opening panels and menus. */
  ui(open?: boolean): void;
  /** Rising whoosh for a jump. */
  jump(): void;
  dispose(): void;
}

export function createAudio(): AudioHandle {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let humOsc: OscillatorNode | null = null;
  let humGain: GainNode | null = null;
  let humFilter: BiquadFilterNode | null = null;
  let musicGain: GainNode | null = null;
  let musicTimer = 0;
  let on = readSoundPreference();
  let speedRatio = 0;
  let targetRatio = 0;
  let noiseSrc: AudioBufferSourceNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const musicOscs: OscillatorNode[] = [];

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
      noiseBuffer = buf;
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

      // Ambient music: a slow, detuned three-voice pad with sparse pentatonic bells.
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.055;
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 620;
      padFilter.Q.value = 0.4;
      musicGain.connect(padFilter);
      padFilter.connect(master);
      const pad = ctx.createOscillator();
      pad.type = 'triangle';
      pad.frequency.value = 130.81; // C3
      const fifth = ctx.createOscillator();
      fifth.type = 'sine';
      fifth.frequency.value = 196.0; // G3
      fifth.detune.value = 4;
      const octave = ctx.createOscillator();
      octave.type = 'sine';
      octave.frequency.value = 261.63; // C4
      octave.detune.value = -5;
      const padSwell = ctx.createOscillator();
      padSwell.frequency.value = 0.07;
      const padSwellGain = ctx.createGain();
      padSwellGain.gain.value = 0.02;
      padSwell.connect(padSwellGain);
      padSwellGain.connect(musicGain.gain);
      for (const osc of [pad, fifth, octave, padSwell]) {
        osc.start();
        musicOscs.push(osc);
      }
      pad.connect(musicGain);
      fifth.connect(musicGain);
      octave.connect(musicGain);
      return true;
    } catch {
      ctx = null;
      master = null;
      return false;
    }
  }

  function startPlayback(): void {
    if (!on) return;
    if (!ctx && !build()) {
      on = false;
      writeSoundPreference(false);
      return;
    }
    if (!ctx || !master) return;
    void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0.5, now + 0.4);
    if (!musicTimer && typeof window !== 'undefined') {
      const bells = [523.25, 587.33, 659.25, 783.99, 880.0];
      let step = 0;
      musicTimer = window.setInterval(() => {
        if (!on || !ctx || document.hidden) return;
        const now = ctx.currentTime + 0.04;
        const freq = bells[step % bells.length]!;
        step++;
        blip(freq, now, 2.6, 'sine', 0.028);
        if (step % 4 === 0) blip(freq / 2, now + 0.4, 3.2, 'sine', 0.022);
      }, 2400);
    }
  }

  // Build/resume only after a real user gesture; the first gesture unlocks
  // a remembered "on" preference without ever autoplaying on page load.
  const unlock = () => {
    if (on) startPlayback();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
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
      writeSoundPreference(on);
      if (on) {
        startPlayback();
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
    honk() {
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.01;
      // Two slightly detuned square waves read as a friendly toy horn.
      blip(392, t, 0.22, 'square', 0.12);
      blip(466.16, t, 0.22, 'square', 0.1);
      blip(392, t + 0.26, 0.16, 'square', 0.1);
      blip(466.16, t + 0.26, 0.16, 'square', 0.08);
    },
    impact(strength: number) {
      if (!on || !ctx || !master) return;
      const s = Math.min(1, Math.max(0, strength));
      const t = ctx.currentTime + 0.005;
      // Low sine thud plus a short filtered noise burst.
      blip(58 + (1 - s) * 22, t, 0.26 + s * 0.14, 'sine', 0.18 + s * 0.16);
      blip(96, t, 0.16, 'triangle', 0.08 * s);
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 380 + s * 900;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16 * s, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2 + s * 0.12);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        src.start(t);
        src.stop(t + 0.4);
      }
    },
    ui(open = true) {
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.01;
      blip(open ? 660 : 440, t, 0.09, 'sine', 0.07);
      blip(open ? 880 : 330, t + 0.05, 0.11, 'sine', 0.05);
    },
    jump() {
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.01;
      blip(220, t, 0.16, 'triangle', 0.1);
      blip(330, t + 0.05, 0.18, 'triangle', 0.08);
    },
    dispose() {
      try {
        if (musicTimer) window.clearInterval(musicTimer);
        musicTimer = 0;
        for (const osc of musicOscs) osc.stop();
        noiseSrc?.stop();
        humOsc?.stop();
        void ctx?.close();
      } catch {
        /* ignore */
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
      ctx = null;
      master = null;
    },
  };
}
