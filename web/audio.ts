/**
 * Sound for the 3D view: a stadium crowd bed plus one-shot effects, all
 * synthesized with WebAudio so there are no asset files to ship or license.
 *
 * Like the rest of the 3D view this is read-only: cues are derived from the
 * choreography (web/anim.ts) so nothing here parses event-log text or touches
 * the sim. No three.js in here either; buildCues is plain data and testable.
 */
import type { Choreography } from './anim';

export type CueKind =
  | 'snap'
  | 'throw'
  | 'kick'
  | 'handoff'
  | 'catch'
  | 'swat'
  | 'juke'
  | 'truck'
  | 'clash'
  | 'tackle'
  | 'bounce'
  | 'whistle'
  | 'cheer';

export interface Cue {
  t: number;
  kind: CueKind;
  /** 0..1 loudness scale. */
  gain: number;
}

/** Work out when each sound plays, in play seconds. `duration` is the whistle time (last frame). */
export function buildCues(plan: Choreography, duration: number): Cue[] {
  const cues: Cue[] = [{ t: 0.02, kind: 'snap', gain: 0.8 }];
  for (const a of plan.actions) {
    switch (a.kind) {
      case 'throw':
        cues.push({ t: a.t0 + (a.t1 - a.t0) * 0.5, kind: 'throw', gain: 0.6 });
        break;
      case 'kick':
        cues.push({ t: a.t0 + 0.4, kind: 'kick', gain: 1 });
        break;
      case 'handoff':
        cues.push({ t: (a.t0 + a.t1) / 2, kind: 'handoff', gain: 0.5 });
        break;
      case 'catch':
      case 'take':
        cues.push({ t: (a.t0 + a.t1) / 2, kind: 'catch', gain: 0.7 });
        break;
      case 'swat':
        cues.push({ t: (a.t0 + a.t1) / 2, kind: 'swat', gain: 0.7 });
        break;
      case 'juke':
        cues.push({ t: (a.t0 + a.t1) / 2, kind: 'juke', gain: 0.4 });
        break;
      case 'truck':
        cues.push({ t: (a.t0 + a.t1) / 2, kind: 'truck', gain: 0.9 });
        break;
      case 'bull':
        cues.push({ t: a.t0, kind: 'clash', gain: 0.5 });
        break;
    }
  }
  // Big hits (trucks, shoulder tackles) already have their own sound.
  for (const c of plan.clashes) if (!c.big) cues.push({ t: c.t, kind: 'clash', gain: c.won ? 0.45 : 0.3 });
  const downs = [...plan.ragdolls.values()].filter((r) => r.role === 'down');
  for (const r of downs) cues.push({ t: r.t0 + 0.05, kind: 'tackle', gain: 1 });
  if (plan.looseBall) cues.push({ t: plan.looseBall.t0 + 0.25, kind: 'bounce', gain: 0.6 });
  cues.push({ t: duration + 0.1, kind: 'whistle', gain: 0.55 });
  if (plan.actions.some((a) => a.kind === 'celebrate')) cues.push({ t: duration + 0.2, kind: 'cheer', gain: 1 });
  return cues.sort((a, b) => a.t - b.t);
}

export interface GameAudio {
  /** Call from the render loop each frame with the previous and new play time. */
  advance(prev: number, now: number): void;
  setCues(cues: Cue[]): void;
  muted: boolean;
  setMuted(m: boolean): void;
  /** Crowd noise (ambient bed and cheers) on its own switch; effects keep playing when it is off. */
  crowd: boolean;
  setCrowd(on: boolean): void;
  close(): void;
}

const MUTE_KEY = 'fbcrash.muted';
const CROWD_KEY = 'fbcrash.crowd';

export function createAudio(): GameAudio {
  const Ctor: typeof AudioContext | undefined =
    typeof window !== 'undefined' ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext : undefined;
  let cues: Cue[] = [];
  let muted = false;
  let crowd = true;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
    crowd = localStorage.getItem(CROWD_KEY) !== '0';
  } catch {
    /* storage unavailable */
  }
  if (!Ctor) return { advance() {}, setCues() {}, muted, setMuted() {}, crowd, setCrowd() {}, close() {} };

  const ctx = new Ctor();
  const master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);

  // Browsers keep audio suspended until a user gesture.
  const resume = () => {
    if (ctx.state === 'suspended') void ctx.resume();
  };
  window.addEventListener('pointerdown', resume);
  window.addEventListener('keydown', resume);
  resume();

  const noiseBuf = (secs: number) => {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * secs), ctx.sampleRate);
    const d = b.getChannelData(0);
    // Fixed-seed LCG so the sound is the same every run (the view is not part of the seeded sim, so the start offset below may vary).
    let s = 12345;
    for (let i = 0; i < d.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      d[i] = (s / 0x80000000) - 1;
    }
    return b;
  };
  const noise = noiseBuf(2);

  // ---- ambient crowd: looping band-passed noise with a slow swell.
  const crowdSwitch = ctx.createGain();
  crowdSwitch.gain.value = crowd ? 1 : 0;
  crowdSwitch.connect(master);
  const crowdGain = ctx.createGain();
  crowdGain.gain.value = 0.07;
  const crowdSrc = ctx.createBufferSource();
  crowdSrc.buffer = noise;
  crowdSrc.loop = true;
  const crowdBand = ctx.createBiquadFilter();
  crowdBand.type = 'bandpass';
  crowdBand.frequency.value = 650;
  crowdBand.Q.value = 0.5;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.13;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.025;
  lfo.connect(lfoDepth).connect(crowdGain.gain);
  crowdSrc.connect(crowdBand).connect(crowdGain).connect(crowdSwitch);
  crowdSrc.start();
  lfo.start();

  const env = (g: GainNode, t: number, peak: number, attack: number, decay: number) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  const burst = (t: number, gain: number, type: BiquadFilterType, freq: number, q: number, attack: number, decay: number, sweepTo?: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
    f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, gain, attack, decay);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 1.5, attack + decay + 0.05);
  };
  const tone = (t: number, gain: number, type: OscillatorType, from: number, to: number, attack: number, decay: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
    const g = ctx.createGain();
    env(g, t, gain, attack, decay);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  };

  const play = (c: Cue, at: number) => {
    const v = c.gain;
    switch (c.kind) {
      case 'snap':
        burst(at, 0.5 * v, 'highpass', 1800, 0.7, 0.003, 0.07);
        break;
      case 'throw':
        burst(at, 0.35 * v, 'bandpass', 900, 1.5, 0.05, 0.22, 3200);
        break;
      case 'kick':
        // A deep thump off the foot.
        burst(at, 0.8 * v, 'lowpass', 700, 0.8, 0.002, 0.12);
        tone(at, 0.8 * v, 'sine', 150, 50, 0.002, 0.18);
        break;
      case 'handoff':
        burst(at, 0.4 * v, 'bandpass', 500, 1, 0.005, 0.09);
        break;
      case 'catch':
        burst(at, 0.7 * v, 'bandpass', 1200, 1, 0.002, 0.08);
        tone(at, 0.25 * v, 'sine', 180, 90, 0.002, 0.1);
        break;
      case 'swat':
        burst(at, 0.7 * v, 'bandpass', 2200, 1.2, 0.002, 0.07);
        break;
      case 'juke':
        burst(at, 0.35 * v, 'bandpass', 3000, 2, 0.02, 0.1, 1500);
        break;
      case 'truck':
        burst(at, 0.9 * v, 'lowpass', 900, 0.8, 0.003, 0.2);
        tone(at, 0.6 * v, 'sine', 120, 45, 0.003, 0.25);
        break;
      case 'clash':
        burst(at, 0.55 * v, 'bandpass', 700, 1.5, 0.002, 0.07);
        tone(at, 0.15 * v, 'triangle', 220, 110, 0.002, 0.07);
        break;
      case 'tackle':
        burst(at, 0.9 * v, 'lowpass', 1100, 0.8, 0.003, 0.28);
        tone(at, 0.7 * v, 'sine', 110, 40, 0.003, 0.3);
        // Crowd groans/gasps a little after the hit.
        crowdGain.gain.setTargetAtTime(0.11, at, 0.05);
        crowdGain.gain.setTargetAtTime(0.07, at + 0.6, 0.6);
        break;
      case 'bounce':
        tone(at, 0.4 * v, 'sine', 160, 70, 0.002, 0.12);
        tone(at + 0.16, 0.2 * v, 'sine', 140, 70, 0.002, 0.09);
        break;
      case 'whistle': {
        // Pea whistle: a fast-warbling ~2.9 kHz tone.
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = 2900;
        const w = ctx.createOscillator();
        w.frequency.value = 38;
        const wd = ctx.createGain();
        wd.gain.value = 120;
        w.connect(wd).connect(o.frequency);
        const g = ctx.createGain();
        env(g, at, 0.3 * v, 0.02, 0.45);
        o.connect(g).connect(master);
        o.start(at);
        w.start(at);
        o.stop(at + 0.55);
        w.stop(at + 0.55);
        break;
      }
      case 'cheer':
        crowdGain.gain.setTargetAtTime(0.32, at, 0.2);
        crowdBand.frequency.setTargetAtTime(1100, at, 0.2);
        crowdGain.gain.setTargetAtTime(0.07, at + 2.2, 0.8);
        crowdBand.frequency.setTargetAtTime(650, at + 2.2, 0.8);
        break;
    }
  };

  return {
    setCues(c) {
      cues = c;
    },
    advance(prev, now) {
      if (muted || now <= prev || ctx.state !== 'running') return;
      // Only fire on smooth forward play, not after a scrub or restart jump.
      if (now - prev > 0.5) return;
      for (const c of cues) {
        if (c.t > prev && c.t <= now) play(c, ctx.currentTime + 0.005);
      }
    },
    get muted() {
      return muted;
    },
    setMuted(m) {
      muted = m;
      master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
      try {
        localStorage.setItem(MUTE_KEY, m ? '1' : '0');
      } catch {
        /* ignore */
      }
    },
    get crowd() {
      return crowd;
    },
    setCrowd(on) {
      crowd = on;
      crowdSwitch.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.08);
      try {
        localStorage.setItem(CROWD_KEY, on ? '1' : '0');
      } catch {
        /* ignore */
      }
    },
    close() {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      try {
        crowdSrc.stop();
        lfo.stop();
      } catch {
        /* already stopped */
      }
      void ctx.close();
    },
  };
}
