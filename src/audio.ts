import type * as THREE from 'three';
import { REMIX } from './remix.config.ts';

/**
 * Game audio. Sound effects, the meadow ambience and the music are samples
 * (generated with ElevenLabs, in public/assets/audio) played through Web
 * Audio. Every sample is decoded once and played from buffer sources with a
 * little random pitch and gain so repeats do not sound identical.
 *
 * Mixing: sfx, music and ambience buses feed a master gain and a compressor.
 * Each sound has a voice limit and a minimum gap between triggers, so a big
 * collapse does not stack fifty copies of the same crack.
 *
 * If a sound effect has not loaded (yet, or at all) the old WebAudio synthesis
 * plays instead. Music and ambience are sample-only: with no synthesized
 * counterpart they stay silent until their file decodes. Audio never blocks
 * the game.
 */

type SoundName =
  | 'cleave' | 'fireballCast' | 'fireballExplode' | 'forcePush'
  | 'meteorIncoming' | 'meteorImpact' | 'stoneBreak' | 'woodBreak'
  | 'debris' | 'chime' | 'fireLoop' | 'music' | 'ambience';

type Material = 'wood' | 'stone' | 'straw' | 'metal';

interface SoundDef {
  files: string[];
  /** Base gain of this sound on the sfx bus. */
  gain: number;
  /** Concurrent voices; the oldest is faded out when a new one starts. */
  voices: number;
  /** Minimum seconds between two triggers. */
  gap: number;
}

const BANK: Record<SoundName, SoundDef> = {
  cleave:          { files: ['cleave_1', 'cleave_2'],                     gain: 0.75, voices: 3, gap: 0.04 },
  fireballCast:    { files: ['fireball_cast'],                            gain: 0.65, voices: 3, gap: 0.04 },
  fireballExplode: { files: ['fireball_explode_1', 'fireball_explode_2'], gain: 0.95, voices: 3, gap: 0.05 },
  forcePush:       { files: ['force_push'],                               gain: 0.9,  voices: 2, gap: 0.08 },
  meteorIncoming:  { files: ['meteor_incoming'],                          gain: 0.8,  voices: 2, gap: 0.08 },
  meteorImpact:    { files: ['meteor_impact'],                            gain: 1.0,  voices: 2, gap: 0.1 },
  stoneBreak:      { files: ['stone_break_1', 'stone_break_2'],           gain: 0.6,  voices: 3, gap: 0.04 },
  woodBreak:       { files: ['wood_break_1', 'wood_break_2'],             gain: 0.55, voices: 3, gap: 0.04 },
  debris:          { files: ['debris'],                                   gain: 0.45, voices: 3, gap: 0.04 },
  chime:           { files: ['chime'],                                    gain: 0.35, voices: 2, gap: 0.08 },
  fireLoop:        { files: ['fire_loop'],                                gain: 0.24, voices: 4, gap: 0 },
  music:           { files: ['music'],                                    gain: 1,    voices: 1, gap: 0 },
  ambience:        { files: ['ambience'],                                 gain: 1,    voices: 1, gap: 0 },
};

const AUDIO_DIR = `${import.meta.env?.BASE_URL ?? '/'}assets/audio/`;
const MUTE_KEY = 'whisker-valley.muted';
const { master: MASTER_GAIN, music: MUSIC_GAIN, ambience: AMBIENCE_GAIN } = REMIX.sound;
const PITCH_JITTER = 0.06;

interface Voice { src: AudioBufferSourceNode; gain: GainNode; end: number }
interface PlayOptions { gain?: number; rate?: number; at?: THREE.Vector3; delay?: number; minDistanceGain?: number }

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

function writeMuted(m: boolean): void {
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* storage blocked */ }
}

/** Skip the encoder's silent priming and padding so loops are gapless. */
function loopBounds(buf: AudioBuffer): [number, number] {
  const limit = Math.min(buf.length >> 2, Math.round(buf.sampleRate * 0.1));
  const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const loud = (i: number): boolean => chans.some((c) => Math.abs(c[i] ?? 0) > 1e-4);
  let s = 0;
  while (s < limit && !loud(s)) s++;
  let e = buf.length - 1;
  while (buf.length - 1 - e < limit && !loud(e)) e--;
  return [s / buf.sampleRate, (e + 1) / buf.sampleRate];
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private ambienceBus!: GainNode;
  private noise!: AudioBuffer;
  private listener: THREE.Vector3 | null = null;
  private _muted = readMuted();
  private disposed = false;
  private fetchAbort = new AbortController();

  /** Raw file bytes, fetched at construction (no AudioContext needed). */
  private raw = new Map<string, Promise<ArrayBuffer | null>>();
  private buffers = new Map<SoundName, AudioBuffer[]>();
  private voices = new Map<SoundName, Voice[]>();
  private lastAt = new Map<SoundName, number>();
  private lastVariant = new Map<SoundName, number>();
  private loopsStarted = false;

  constructor() {
    for (const def of Object.values(BANK)) {
      for (const f of def.files) {
        if (this.raw.has(f)) continue;
        this.raw.set(f, fetch(`${AUDIO_DIR}${f}.mp3`, { signal: this.fetchAbort.signal })
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null));
      }
    }
  }

  /** Sound is on by default; M toggles it and the choice is remembered. */
  get muted(): boolean { return this._muted; }
  set muted(m: boolean) {
    this._muted = m;
    writeMuted(m);
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(m ? 0 : MASTER_GAIN, t, 0.04);
    }
  }

  toggleMute(): void { this.muted = !this._muted; }

  /** Call from a user gesture: creates the AudioContext, decodes, starts loops. */
  unlock(): void {
    if (this.disposed) return;
    if (this.ctx) { this.resume(); return; }
    let ctx: AudioContext;
    try { ctx = new AudioContext(); } catch { return; }
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 6;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    this.comp = comp;
    this.master = ctx.createGain();
    this.master.gain.value = this._muted ? 0 : MASTER_GAIN;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = MUSIC_GAIN;
    this.musicBus.connect(this.master);
    this.ambienceBus = ctx.createGain();
    this.ambienceBus.gain.value = AMBIENCE_GAIN;
    this.ambienceBus.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    void ctx.resume();
    void this.decodeAll();
  }

  /** Suspend audio while hidden/backgrounded (saves mobile battery and keeps iOS audio clean). */
  suspend(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state !== 'running') return;
    if (typeof ctx.suspend === 'function') {
      try { void ctx.suspend()?.catch(() => {}); } catch { /* ignore */ }
    }
  }

  /** Resume audio when returning to foreground or on a user gesture (handles iOS 'interrupted'). */
  resume(): void {
    const ctx = this.ctx;
    if (this.disposed || !ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    if (typeof ctx.resume === 'function') {
      try { void ctx.resume()?.catch(() => {}); } catch { /* ignore */ }
    }
  }

  private async decodeAll(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    const decode = async (file: string): Promise<AudioBuffer | null> => {
      try {
        const pending = this.raw.get(file);
        this.raw.delete(file);
        const bytes = await pending;
        if (!bytes || this.disposed || this.ctx !== ctx) return null;
        // Pass raw bytes directly without copying; decodeAll runs once per AudioContext.
        const decoded = await ctx.decodeAudioData(bytes);
        if (this.disposed || this.ctx !== ctx) return null;
        return decoded;
      } catch {
        return null;
      }
    };
    await Promise.all((Object.keys(BANK) as SoundName[]).map(async (name) => {
      const decoded = await Promise.all(BANK[name].files.map(decode));
      if (this.disposed || this.ctx !== ctx) return;
      const ok = decoded.filter((b): b is AudioBuffer => b !== null);
      if (ok.length) this.buffers.set(name, ok);
      if (name === 'music' || name === 'ambience') this.startLoops();
    }));
  }

  /** Music and ambience loop forever from the first gesture on. */
  private startLoops(): void {
    if (this.disposed || !this.ctx) return;
    const start = (name: 'music' | 'ambience', bus: GainNode, fade: number): boolean => {
      const buf = this.buffers.get(name)?.[0];
      if (!buf || this.voices.get(name)?.length) return !!buf;
      const ctx = this.ctx!;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const [a, b] = loopBounds(buf);
      src.loopStart = a;
      src.loopEnd = b;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + fade);
      src.connect(g).connect(bus);
      src.start(t, a);
      this.voices.set(name, [{ src, gain: g, end: Infinity }]);
      return true;
    };
    const m = start('music', this.musicBus, 4);
    const a = start('ambience', this.ambienceBus, 2.5);
    this.loopsStarted = m && a;
  }

  setListener(p: THREE.Vector3): void { this.listener = p; }

  /** Music bus level, 0..1 (default 0.22). */
  setMusicVolume(v: number): void {
    if (this.ctx) this.musicBus.gain.setTargetAtTime(Math.max(0, v), this.ctx.currentTime, 0.1);
  }

  /** Ambience bus level, 0..1 (default 0.3). */
  setAmbienceVolume(v: number): void {
    if (this.ctx) this.ambienceBus.gain.setTargetAtTime(Math.max(0, v), this.ctx.currentTime, 0.1);
  }

  /** True once samples are decoded (before that, synthesis is the fallback). */
  get samplesReady(): boolean { return this.loopsStarted || this.buffers.size > 0; }

  private distanceGain(at?: THREE.Vector3, floor = 0): number {
    if (!at || !this.listener) return 1;
    const d = at.distanceTo(this.listener);
    return Math.max(floor, 1 / (1 + d * d * 0.004));
  }

  /** Briefly lowers the music under a huge hit. */
  private duckMusic(depth: number, hold: number): void {
    if (!this.ctx) return;
    const g = this.musicBus.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(MUSIC_GAIN * depth, t, 0.03);
    g.setTargetAtTime(MUSIC_GAIN, t + hold, 0.6);
  }

  /** Plays one sample; returns false when it cannot (not loaded, or limited). */
  private play(name: SoundName, o: PlayOptions = {}): boolean {
    const ctx = this.ctx;
    const bufs = this.buffers.get(name);
    if (!ctx || !bufs?.length) return false;
    const def = BANK[name];
    const now = ctx.currentTime;
    const t = now + (o.delay ?? 0);
    const last = this.lastAt.get(name) ?? -Infinity;
    // Dropped because a twin just played: report it as handled, not missing.
    if (Math.abs(t - last) < def.gap) return true;
    this.lastAt.set(name, t);

    const list = (this.voices.get(name) ?? []).filter((v) => v.end > now);
    while (list.length >= def.voices) {
      const old = list.shift()!;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setTargetAtTime(0, now, 0.015);
      try { old.src.stop(now + 0.1); } catch { /* already stopped */ }
    }

    let i = Math.floor(Math.random() * bufs.length);
    if (bufs.length > 1 && i === this.lastVariant.get(name)) i = (i + 1) % bufs.length;
    this.lastVariant.set(name, i);
    const buf = bufs[i]!;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * PITCH_JITTER);
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const level = def.gain * (o.gain ?? 1) * (0.9 + Math.random() * 0.2) * this.distanceGain(o.at, o.minDistanceGain);
    g.gain.value = Math.max(0.0001, level);
    src.connect(g).connect(this.sfxBus);
    src.start(t);
    const voice: Voice = { src, gain: g, end: t + buf.duration / rate };
    src.onended = () => {
      const cur = this.voices.get(name);
      if (cur) { const k = cur.indexOf(voice); if (k >= 0) cur.splice(k, 1); }
      src.disconnect(); g.disconnect();
    };
    list.push(voice);
    this.voices.set(name, list);
    return true;
  }

  // ---- Spell sounds ---------------------------------------------------------

  /** Magic blade slash. */
  cleave(at?: THREE.Vector3): void {
    if (!this.play('cleave', { at, minDistanceGain: 0.5 })) {
      this.synthWhoosh(0.45, 2400, 380, 0.9, 1.2);
      this.synthShimmer(660, 0.08, 0.5);
    }
  }

  /** Fireball leaves the hand. */
  fireballCast(at?: THREE.Vector3): void {
    if (!this.play('fireballCast', { at, minDistanceGain: 0.5 })) this.synthWhoosh(0.35, 500, 1800, 0.7, 0.9);
  }

  /** Fiery explosion; size ~0.5 (small) to ~1.5 (huge). */
  explosion(size: number, at?: THREE.Vector3): void {
    const ok = this.play('fireballExplode', {
      at, minDistanceGain: 0.25,
      gain: Math.min(1.25, 0.55 + size * 0.5),
      rate: Math.max(0.8, Math.min(1.15, 1.25 - size * 0.3)),
    });
    if (!ok) { this.synthBoom(size, at); return; }
    this.debris(at, 0.6, 0.35 + Math.random() * 0.2);
  }

  /** Force push shockwave. */
  forcePush(): void {
    if (!this.play('forcePush')) {
      this.synthWhoosh(0.7, 180, 900, 1, 0.6);
      this.synthBoom(0.45);
    }
  }

  /** Meteor roaring down from the sky (lasts ~1.5 s). */
  meteorIncoming(at?: THREE.Vector3): void {
    if (!this.play('meteorIncoming', { at, minDistanceGain: 0.6 })) {
      this.synthWhoosh(0.8, 300, 90, 1, 0.5);
      this.synthShimmer(220, 0.1, 0.8);
    }
  }

  /** Meteor hits the ground: huge boom, rumble and falling debris. */
  meteorImpact(at?: THREE.Vector3): void {
    if (!this.play('meteorImpact', { at, minDistanceGain: 0.55 })) { this.synthBoom(1.6, at); return; }
    this.duckMusic(0.35, 1.4);
    this.debris(at, 0.9, 0.5);
    this.debris(at, 0.7, 1.0);
  }

  /** Soft magical "ready" chime for UI moments. */
  chime(rate = 1): void {
    if (!this.play('chime', { rate })) this.synthShimmer(660 * rate, 0.1, 0.7);
  }

  /** Rising solar chord when charging Zenith. */
  zenithCharge(): void {
    this.play('chime', { rate: 0.75, gain: 0.85 });
    this.synthShimmer(290, 0.14, 1.3);
  }

  /** Cataclysmic solar detonation for Zenith impact. */
  zenithImpact(at?: THREE.Vector3): void {
    this.meteorImpact(at);
    this.play('fireballExplode', { at, minDistanceGain: 0.65, gain: 1.25, rate: 0.72 });
    this.synthBoom(2.2, at);
    this.duckMusic(0.2, 2.2);
  }

  /** Rising electric harmonic zap & thunder clap. */
  lightning(at?: THREE.Vector3): void {
    this.play('cleave', { at, minDistanceGain: 0.6, gain: 0.75, rate: 1.42 });
    this.play('fireballExplode', { at, minDistanceGain: 0.45, gain: 0.75, rate: 1.32, delay: 0.03 });
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.45);
    // Sharp electric crackle burst
    const src = this.noiseSource();
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, t);
    const g = this.ctx.createGain();
    this.env(g, t, 0.7 * dg, 0.002, 0.24);
    src.connect(hp).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.35);
    // Rising electric harmonic zap
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.16);
    const og = this.ctx.createGain();
    this.env(og, t, 0.26 * dg, 0.002, 0.18);
    osc.connect(og).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  // ---- Living creature & surprise twist sounds ------------------------------

  /**
   * The voice of a cat: a buzzing note through a mouth that opens and closes. Each step is when it is reached (0 to 1),
   * the pitch in hertz, and the two resonances of the mouth.
   */
  private voice(steps: readonly (readonly [at: number, pitch: number, low: number, high: number])[], o: { seconds: number; gain: number; at?: THREE.Vector3; floor?: number; rough?: number; breath?: number; delay?: number }): void {
    if (!this.ctx) return;
    const { ctx } = this, t = ctx.currentTime + (o.delay ?? 0), end = t + o.seconds;
    const out = ctx.createGain(), level = o.gain * this.distanceGain(o.at, o.floor ?? 0.2);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(level, t + o.seconds * 0.16);
    out.gain.setValueAtTime(level, t + o.seconds * 0.55);
    out.gain.exponentialRampToValueAtTime(0.0001, end);
    const osc = ctx.createOscillator(), thin = ctx.createOscillator(), thinG = ctx.createGain();
    osc.type = 'sawtooth'; thin.type = 'triangle'; thinG.gain.value = 0.7;
    const low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter(), highG = ctx.createGain();
    low.type = high.type = 'bandpass'; low.Q.value = 3.2; high.Q.value = 5.5; highG.gain.value = 0.75;
    steps.forEach(([when, pitch, f1, f2], i) => {
      const at = t + when * o.seconds;
      for (const [p, v] of [[osc.frequency, pitch], [thin.frequency, pitch], [low.frequency, f1], [high.frequency, f2]] as const) if (i) p.linearRampToValueAtTime(v, at); else p.setValueAtTime(v, at);
    });
    const wobble = ctx.createOscillator(), depth = ctx.createGain();
    wobble.frequency.value = o.rough ? 31 : 6.5;
    depth.gain.value = steps[0]![1] * (o.rough ?? 0.018);
    wobble.connect(depth); depth.connect(osc.frequency); depth.connect(thin.frequency);
    const mix = ctx.createGain();
    osc.connect(mix); thin.connect(thinG).connect(mix);
    mix.connect(low).connect(out); mix.connect(high).connect(highG).connect(out);
    if (o.breath) {
      const air = this.noiseSource(), airG = ctx.createGain();
      airG.gain.value = o.breath;
      air.connect(airG).connect(high);
      air.start(t); air.stop(end + 0.05);
    }
    out.connect(this.sfxBus);
    for (const n of [osc, thin, wobble]) { n.start(t); n.stop(end + 0.05); }
    osc.onended = () => out.disconnect();
  }

  /** Meow: "mi" goes up, "aow" comes down. Frightened, it is short, high and all "aow". */
  meow(panicked = false, at?: THREE.Vector3, pitch = 1): void {
    const p = pitch * (0.95 + Math.random() * 0.1);
    if (panicked) this.voice([[0, 640 * p, 900, 2300], [0.2, 930 * p, 1250, 2500], [0.6, 820 * p, 1150, 2000], [1, 480 * p, 700, 1300]], { seconds: 0.42, gain: 0.6, at, breath: 0.1 });
    else this.voice([[0, 420 * p, 420, 2500], [0.28, 620 * p, 700, 2350], [0.5, 640 * p, 1050, 1750], [1, 390 * p, 520, 950]], { seconds: 0.62, gain: 0.34, at, breath: 0.05 });
  }

  /** Snip, and a cat that did not ask for it. */
  shearPoof(at?: THREE.Vector3): void {
    this.meow(true, at, 1.1);
    this.synthWhoosh(0.24, 2800, 900, 0.5, 2.2);
  }

  /** Air through teeth. */
  private hiss(seconds: number, gain: number, at?: THREE.Vector3, delay = 0): void {
    if (!this.ctx) return;
    const { ctx } = this, t = ctx.currentTime + delay, src = this.noiseSource(), g = ctx.createGain(), level = gain * this.distanceGain(at, 0.4);
    const sharp = ctx.createBiquadFilter(), body = ctx.createBiquadFilter(), bodyG = ctx.createGain();
    sharp.type = body.type = 'bandpass'; sharp.frequency.value = 5200; sharp.Q.value = 0.8; bodyG.gain.value = 0.8;
    body.Q.value = 0.9;
    body.frequency.setValueAtTime(1500, t); body.frequency.linearRampToValueAtTime(2300, t + seconds * 0.3); body.frequency.linearRampToValueAtTime(1300, t + seconds);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(level, t + 0.05); g.gain.setValueAtTime(level * 0.8, t + seconds * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    src.connect(sharp).connect(g); src.connect(body).connect(bodyG).connect(g); g.connect(this.sfxBus);
    src.start(t); src.stop(t + seconds + 0.05);
    src.onended = () => g.disconnect();
  }

  /** The giant cat wakes: a hiss with a growl under it. */
  giantHiss(at?: THREE.Vector3): void {
    this.hiss(1.0, 0.5, at, 0.22);
    this.voice([[0, 95, 330, 900], [0.4, 150, 520, 1200], [1, 80, 300, 800]], { seconds: 1.2, gain: 0.7, at, floor: 0.4, rough: 0.3, breath: 0.2 });
  }
  /** Before a swipe: the note rises with the paw. */
  giantGrowl(at?: THREE.Vector3): void {
    this.voice([[0, 85, 300, 800], [0.6, 150, 480, 1150], [1, 235, 720, 1500]], { seconds: 0.8, gain: 0.65, at, floor: 0.4, rough: 0.24, breath: 0.25 });
  }
  giantHurt(at?: THREE.Vector3): void {
    this.voice([[0, 230, 620, 1500], [0.2, 330, 900, 1800], [1, 150, 420, 1000]], { seconds: 0.5, gain: 0.8, at, floor: 0.4, rough: 0.1, breath: 0.2 });
    this.synthBoom(0.4, at);
  }
  /** Beaten: a long yowl that gives up on the way down. */
  giantYowl(at?: THREE.Vector3): void {
    this.voice([[0, 200, 420, 1400], [0.18, 340, 850, 1750], [0.45, 310, 900, 1600], [0.7, 210, 640, 1200], [1, 105, 330, 800]], { seconds: 1.9, gain: 0.9, at, floor: 0.5, rough: 0.05, breath: 0.12 });
  }
  /** A paw the size of a cart. */
  giantStomp(at?: THREE.Vector3): void {
    this.play('debris', { at, minDistanceGain: 0.3, gain: 0.7, rate: 0.7 });
    this.synthBoom(0.85, at);
  }
  /** One soft step of it. */
  giantStep(at?: THREE.Vector3): void { this.synthBoom(0.2, at); }

  private purring: { gain: GainNode; sources: AudioScheduledSourceNode[]; now: number } | null = null;
  /** The purr of the giant cat: 0 is none, 1 is loud. It goes on until it is told otherwise. */
  purr(level: number, at?: THREE.Vector3): void {
    if (!this.ctx) return;
    const { ctx } = this, loud = level * Math.max(0, this.distanceGain(at) - 0.12) * 0.62;
    if (!this.purring) {
      if (loud < 0.01) return;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      // Twenty-five soft beats a second, louder on the breath in than on the breath out.
      const air = this.noiseSource(), tone = ctx.createOscillator(), dark = ctx.createBiquadFilter(), beat = ctx.createGain(), breath = ctx.createGain();
      air.loop = true;
      tone.type = 'sawtooth'; tone.frequency.value = 25;
      dark.type = 'lowpass'; dark.frequency.value = 330; dark.Q.value = 1.4;
      beat.gain.value = 0.35; breath.gain.value = 0.7;
      const flutter = ctx.createOscillator(), flutterG = ctx.createGain(), lungs = ctx.createOscillator(), lungsG = ctx.createGain();
      flutter.frequency.value = 25; flutterG.gain.value = 0.35; lungs.frequency.value = 0.36; lungsG.gain.value = 0.3;
      flutter.connect(flutterG).connect(beat.gain); lungs.connect(lungsG).connect(breath.gain);
      const toneG = ctx.createGain(); toneG.gain.value = 0.55;
      air.connect(beat); tone.connect(toneG).connect(beat);
      beat.connect(dark).connect(breath).connect(gain).connect(this.sfxBus);
      const sources: AudioScheduledSourceNode[] = [air, tone, flutter, lungs];
      for (const n of sources) n.start();
      this.purring = { gain, sources, now: 0 };
    }
    if (Math.abs(loud - this.purring.now) < 0.008 && (loud > 0 || this.purring.now === 0)) return;
    this.purring.now = loud;
    this.purring.gain.gain.setTargetAtTime(loud, ctx.currentTime, 0.35);
  }

  /** Panicked chicken cluck-squawk + feather flutter. */
  chickenCluck(panicked = false, at?: THREE.Vector3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.18);
    const notes = panicked ? 3 : 1;
    for (let i = 0; i < notes; i++) {
      const nt = t + i * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      const f0 = (panicked ? 740 : 520) + Math.random() * 140;
      osc.frequency.setValueAtTime(f0, nt);
      osc.frequency.exponentialRampToValueAtTime(f0 * (panicked ? 1.45 : 0.72), nt + 0.065);
      const g = this.ctx.createGain();
      this.env(g, nt, (panicked ? 0.3 : 0.14) * dg, 0.005, 0.075);
      osc.connect(g).connect(this.sfxBus);
      osc.start(nt);
      osc.stop(nt + 0.09);
    }
  }

  /** Sparkling magical fanfare chord: the golden cat, the giant cat beaten, the whole valley down. */
  fanfare(): void {
    this.play('chime', { rate: 1.15, gain: 0.9 });
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const o = this.ctx!.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      const g = this.ctx!.createGain();
      this.env(g, t + i * 0.07, 0.16, 0.012, 0.75);
      o.connect(g).connect(this.sfxBus);
      o.start(t + i * 0.07);
      o.stop(t + i * 0.07 + 0.85);
    });
  }

  /** Elastic cartoon BOING for bouncing off giant fairy toadstools! */
  boing(at?: THREE.Vector3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.5);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.14);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.34);
    osc.frequency.exponentialRampToValueAtTime(380, t + 0.48);
    const vib = this.ctx.createOscillator();
    vib.frequency.value = 18;
    const vg = this.ctx.createGain();
    vg.gain.setValueAtTime(42, t);
    vg.gain.exponentialRampToValueAtTime(2, t + 0.52);
    vib.connect(vg).connect(osc.frequency);
    const g = this.ctx.createGain();
    this.env(g, t, 0.45 * dg, 0.008, 0.52);
    osc.connect(g).connect(this.sfxBus);
    osc.start(t); vib.start(t);
    osc.stop(t + 0.58); vib.stop(t + 0.58);
    this.play('chime', { rate: 1.32, gain: 0.45 });
  }

  /** Crisp stream water splash when wading, landing, or blasting into the creek. */
  splash(strength = 0.7, at?: THREE.Vector3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.25);
    const s = Math.max(0.2, Math.min(1.4, strength));
    const src = this.noiseSource();
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(1600, t);
    bp.frequency.exponentialRampToValueAtTime(520, t + 0.22 * s);
    const g = this.ctx.createGain();
    this.env(g, t, 0.32 * s * dg, 0.006, 0.24 * s);
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.32 * s);
    // Tiny bubble plop
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(320 + Math.random() * 140, t);
    o.frequency.exponentialRampToValueAtTime(760 + Math.random() * 180, t + 0.08);
    const og = this.ctx.createGain();
    this.env(og, t, 0.12 * s * dg, 0.004, 0.09);
    o.connect(og).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.11);
  }

  /** Crystalline chain-reaction nova when shattering a volatile Arcane Crystal. */
  crystalNova(at?: THREE.Vector3): void {
    this.play('fireballExplode', { at, minDistanceGain: 0.5, gain: 0.95, rate: 1.24 });
    this.play('chime', { rate: 1.45, gain: 0.95 });
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.45);
    [740, 1108.7, 1480, 2217.5].forEach((freq, i) => {
      const o = this.ctx!.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t + i * 0.025);
      o.frequency.exponentialRampToValueAtTime(freq * 1.08, t + 0.55);
      const g = this.ctx!.createGain();
      this.env(g, t + i * 0.025, 0.16 * dg, 0.004, 0.52);
      o.connect(g).connect(this.sfxBus);
      o.start(t + i * 0.025);
      o.stop(t + 0.65);
    });
  }

  /** Subtle arcane time-warp hush on entering or exiting Cleave precision slow-mo. */
  timeSlow(enter: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(enter ? 440 : 190, t);
    o.frequency.exponentialRampToValueAtTime(enter ? 165 : 520, t + 0.16);
    const g = this.ctx.createGain();
    this.env(g, t, enter ? 0.14 : 0.1, 0.01, 0.17);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.22);
  }

  /** Deep resonant gravitational bass drop + cosmic ring when opening a Black Hole. */
  blackHoleOpen(at?: THREE.Vector3): void {
    this.play('chime', { rate: 0.62, gain: 0.9 });
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.55);
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, t);
    sub.frequency.exponentialRampToValueAtTime(38, t + 0.85);
    const sg = this.ctx.createGain();
    this.env(sg, t, 0.65 * dg, 0.04, 0.95);
    sub.connect(sg).connect(this.sfxBus);
    sub.start(t); sub.stop(t + 1.05);
    // Ethereal swirling harmonics
    for (const freq of [293.66, 440, 659.25]) {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(freq * 1.12, t + 0.9);
      const g = this.ctx.createGain();
      this.env(g, t, 0.11 * dg, 0.08, 0.88);
      o.connect(g).connect(this.sfxBus);
      o.start(t); o.stop(t + 1.0);
    }
  }

  /** Relativistic interplanetary wormhole warp whoosh -> crystalline arrival bloom! */
  planetWarp(): void {
    this.play('forcePush', { gain: 0.9, rate: 0.85 });
    this.play('chime', { rate: 1.35, gain: 1.0, delay: 0.35 });
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Reverse-sweep tunnel suction -> emergence boom
    const sweep = this.ctx.createOscillator();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(120, t);
    sweep.frequency.exponentialRampToValueAtTime(1250, t + 0.42);
    sweep.frequency.exponentialRampToValueAtTime(220, t + 0.9);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(3800, t + 0.42);
    lp.frequency.exponentialRampToValueAtTime(800, t + 0.9);
    const g = this.ctx.createGain();
    this.env(g, t, 0.28, 0.12, 0.82);
    sweep.connect(lp).connect(g).connect(this.sfxBus);
    sweep.start(t); sweep.stop(t + 1.0);
    // Shimmering arrival chord on the new planet!
    [523.25, 783.99, 987.77, 1318.5].forEach((freq, i) => {
      const o = this.ctx!.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const cg = this.ctx!.createGain();
      this.env(cg, t + 0.38 + i * 0.055, 0.15, 0.02, 0.9);
      o.connect(cg).connect(this.sfxBus);
      o.start(t + 0.38 + i * 0.055);
      o.stop(t + 1.45);
    });
  }

  /** Squishy alien slime / cosmic jellyfish bloop! */
  slimeBloop(at?: THREE.Vector3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at, 0.25);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    const base = 240 + Math.random() * 140;
    o.frequency.setValueAtTime(base, t);
    o.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(base * 1.4, t + 0.22);
    const g = this.ctx.createGain();
    this.env(g, t, 0.26 * dg, 0.008, 0.24);
    o.connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + 0.28);
  }

  // ---- Destruction sounds ---------------------------------------------------

  /**
   * A building, wall or prop breaks apart (bigger than a crack): the material's
   * break sound plus a trailing clatter of pieces.
   */
  breakBuilding(material: Material, strength: number, at?: THREE.Vector3): void {
    const s = Math.max(0, Math.min(1, strength));
    const name = material === 'stone' ? 'stoneBreak' : 'woodBreak';
    const ok = material !== 'metal' && this.play(name, { at, minDistanceGain: 0.2, gain: 0.8 + s * 0.4, rate: material === 'straw' ? 1.25 : 0.92 });
    if (!ok) { this.synthCrack(material, s, at); return; }
    this.debris(at, 0.5 + s * 0.4, 0.25 + Math.random() * 0.25);
  }

  /** A cleave blade lands on something and cuts it. */
  slashHit(material: Material, at?: THREE.Vector3): void {
    const name = material === 'stone' ? 'stoneBreak' : 'woodBreak';
    if (material === 'metal' || !this.play(name, { at, minDistanceGain: 0.2, gain: 0.7, rate: 1.12 })) this.synthCrack(material, 0.7, at);
  }

  /** Pieces clattering on the ground; delay in seconds. */
  debris(at?: THREE.Vector3, strength = 0.6, delay = 0, material?: Material): void {
    const rate = material === 'wood' || material === 'straw' ? 1.15 : material === 'metal' ? 1.4 : 1;
    if (!this.play('debris', { at, delay, rate, minDistanceGain: 0.1, gain: 0.4 + Math.min(1, strength) * 0.7 })) {
      this.synthCrack(material ?? 'stone', strength * 0.4, at, delay);
    }
  }

  // ---- Original API (kept for existing call sites) ---------------------------

  /**
   * Original synthesized whoosh. Each existing call site has a distinct sweep,
   * so the sweep picks the matching sample: high falling = cleave, rising from
   * mid = fireball cast, rising from low = force push, low falling = meteor.
   */
  whoosh(duration: number, fromHz: number, toHz: number, gain = 0.6, q = 1.4): void {
    let name: SoundName;
    if (fromHz > toHz) name = fromHz >= 1200 ? 'cleave' : 'meteorIncoming';
    else name = fromHz >= 400 ? 'fireballCast' : 'forcePush';
    if (!this.play(name, { minDistanceGain: 0.5, gain: Math.min(1.2, 0.4 + gain * 0.6) })) this.synthWhoosh(duration, fromHz, toHz, gain, q);
  }

  /** Magic shimmer: a soft pitched chime when samples are loaded. */
  shimmer(baseHz: number, gain = 0.12, duration = 0.7): void {
    const rate = Math.max(0.5, Math.min(1.5, baseHz / 660));
    if (!this.play('chime', { rate, gain: Math.min(1, gain * 6) })) this.synthShimmer(baseHz, gain, duration);
  }

  /**
   * Original boom. Sizes at the existing call sites: 0.45 without a position is
   * the force push thump, >= 1.2 is the meteor impact, the rest are fireballs.
   */
  boom(size: number, at?: THREE.Vector3): void {
    if (size >= 1.2) { this.meteorImpact(at); return; }
    if (!at && size < 0.6) {
      // The force push sample already contains its thump.
      const last = this.lastAt.get('forcePush') ?? -Infinity;
      if (this.ctx && this.ctx.currentTime - last < 0.25) return;
      if (!this.play('forcePush', { gain: 0.8 })) this.synthBoom(size, at);
      return;
    }
    this.explosion(size, at);
  }

  /** Material crack when something breaks or is cut. */
  crack(material: Material, strength: number, at?: THREE.Vector3): void {
    if (material === 'metal') { this.synthCrack(material, strength, at); return; }
    const s = Math.max(0, Math.min(1, strength));
    const name = material === 'stone' ? 'stoneBreak' : 'woodBreak';
    const ok = this.play(name, {
      at, minDistanceGain: 0.15,
      gain: 0.45 + s * 0.55 * (material === 'straw' ? 0.6 : 1),
      rate: material === 'straw' ? 1.3 : 1,
    });
    if (!ok) { this.synthCrack(material, strength, at); return; }
    if (s > 0.6) this.debris(at, s * 0.6, 0.2 + Math.random() * 0.3, material);
  }

  /** A looping fire hiss; returns a stop function. */
  fireLoop(): () => void {
    const ctx = this.ctx;
    if (!ctx) return () => {};
    const t = ctx.currentTime;
    const list = this.voices.get('fireLoop') ?? [];
    while (list.length >= BANK.fireLoop.voices) {
      const old = list.shift()!;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, 0.015);
      try { old.src.stop(t + 0.1); } catch { /* already stopped */ }
    }
    this.voices.set('fireLoop', list);
    const buf = this.buffers.get('fireLoop')?.[0];
    if (!buf) return this.synthFireLoop(list);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const [a, b] = loopBounds(buf);
    src.loopStart = a;
    src.loopEnd = b;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * PITCH_JITTER;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(BANK.fireLoop.gain, t + 0.06);
    src.connect(g).connect(this.sfxBus);
    src.start(t, a + Math.random() * Math.max(0, b - a - 0.1));
    const voice: Voice = { src, gain: g, end: Infinity };
    src.onended = () => {
      const cur = this.voices.get('fireLoop');
      if (cur) { const k = cur.indexOf(voice); if (k >= 0) cur.splice(k, 1); }
      src.disconnect(); g.disconnect();
    };
    list.push(voice);
    let stopped = false;
    return () => {
      if (stopped || this.disposed || this.ctx !== ctx) return;
      stopped = true;
      const n = ctx.currentTime;
      g.gain.cancelScheduledValues(n);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), n);
      g.gain.exponentialRampToValueAtTime(0.0001, n + 0.12);
      try { src.stop(n + 0.15); } catch { /* already stopped */ }
    };
  }

  /** Stops all active voices, disconnects buses, cancels fetches, and closes the AudioContext. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.fetchAbort.abort();
    for (const list of this.voices.values()) {
      for (const v of list) {
        v.src.onended = null;
        try { v.src.stop(); } catch { /* already stopped */ }
        try { v.src.disconnect(); } catch { /* ignore */ }
        try { v.gain.disconnect(); } catch { /* ignore */ }
      }
    }
    this.voices.clear();
    if (this.purring) {
      for (const s of this.purring.sources) {
        try { s.stop(); } catch { /* already stopped */ }
        try { s.disconnect(); } catch { /* ignore */ }
      }
      try { this.purring.gain.disconnect(); } catch { /* ignore */ }
      this.purring = null;
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.loopsStarted = false;
    this.buffers.clear();
    this.raw.clear();
    this.lastAt.clear();
    this.lastVariant.clear();
    this.listener = null;
    if (ctx) {
      for (const node of [this.sfxBus, this.musicBus, this.ambienceBus, this.master, this.comp]) {
        try { node?.disconnect(); } catch { /* ignore */ }
      }
      this.comp = null;
      if (ctx.state !== 'closed') {
        try { void ctx.close()?.catch(() => {}); } catch { /* ignore */ }
      }
    }
  }

  // ---- Synthesis fallback (used until or unless samples load) ---------------

  private noiseSource(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private synthWhoosh(duration: number, fromHz: number, toHz: number, gain = 0.6, q = 1.4): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.noiseSource();
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(fromHz, t);
    bp.frequency.exponentialRampToValueAtTime(toHz, t + duration);
    const g = this.ctx.createGain();
    this.env(g, t, gain, duration * 0.25, duration * 0.75);
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.start(t, Math.random());
    src.stop(t + duration + 0.05);
  }

  private synthShimmer(baseHz: number, gain = 0.12, duration = 0.7): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const mul of [1, 1.5, 2, 3.01]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(baseHz * mul, t);
      o.frequency.exponentialRampToValueAtTime(baseHz * mul * 1.06, t + duration);
      const g = this.ctx.createGain();
      this.env(g, t, gain / mul, 0.01, duration);
      o.connect(g).connect(this.sfxBus);
      o.start(t);
      o.stop(t + duration + 0.05);
    }
  }

  private synthBoom(size: number, at?: THREE.Vector3): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dg = this.distanceGain(at);
    const src = this.noiseSource();
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800 * size, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.9 * size);
    const g = this.ctx.createGain();
    this.env(g, t, 1.1 * dg * Math.min(1.5, size), 0.005, 0.9 + size * 0.6);
    src.connect(lp).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 2.5);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.6 + size * 0.3);
    const og = this.ctx.createGain();
    this.env(og, t, 0.9 * dg * Math.min(1.4, size), 0.005, 0.8 + size * 0.4);
    o.connect(og).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 2);
  }

  private synthCrack(material: Material, strength: number, at?: THREE.Vector3, delay = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const dg = this.distanceGain(at);
    const src = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = material === 'straw' ? 'lowpass' : 'bandpass';
    f.frequency.value = material === 'wood' ? 900 + Math.random() * 600 : material === 'stone' ? 2200 : material === 'metal' ? 3800 : 1400;
    f.Q.value = material === 'metal' ? 9 : 1.2;
    const g = this.ctx.createGain();
    this.env(g, t, (0.5 + strength * 0.6) * dg, 0.002, material === 'metal' ? 0.6 : material === 'straw' ? 0.35 : 0.18);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.8);
    if (material === 'wood' || material === 'stone') {
      // A second, lower knock gives the break some body.
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(material === 'wood' ? 180 : 120, t);
      o.frequency.exponentialRampToValueAtTime(60, t + 0.15);
      const og = this.ctx.createGain();
      this.env(og, t, 0.35 * dg, 0.002, 0.15);
      o.connect(og).connect(this.sfxBus);
      o.start(t);
      o.stop(t + 0.3);
    }
  }

  private synthFireLoop(list: Voice[]): () => void {
    if (!this.ctx) return () => {};
    const t = this.ctx.currentTime;
    const src = this.noiseSource();
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700;
    bp.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.05);
    src.connect(bp).connect(g).connect(this.sfxBus);
    src.start(t);
    const voice: Voice = { src, gain: g, end: Infinity };
    src.onended = () => {
      const k = list.indexOf(voice);
      if (k >= 0) list.splice(k, 1);
    };
    list.push(voice);
    const ctx = this.ctx;
    let stopped = false;
    return () => {
      if (stopped || this.disposed || this.ctx !== ctx) return;
      stopped = true;
      const n = ctx.currentTime;
      g.gain.cancelScheduledValues(n);
      g.gain.setValueAtTime(g.gain.value, n);
      g.gain.exponentialRampToValueAtTime(0.0001, n + 0.08);
      try { src.stop(n + 0.1); } catch { /* already stopped */ }
    };
  }
}
