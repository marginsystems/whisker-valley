import type { SpellKind } from './hand/gestures.ts';
import { SPELL_INFO } from './spells.ts';
import { CHAIN_MIN, type ShatterChain } from './chain.ts';
import { uiSpring } from './util.ts';
import { Words } from './words.ts';
import { REMIX } from './remix.config.ts';

const ICONS: Record<SpellKind, string> = {
  cleave: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 25C11 13 19 7 28 5"/><path d="M9 27c6-9 12-14 19-17" opacity=".55"/></svg>',
  fireball: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M17 3c1 5 6 7 6 14a7 7 0 0 1-14 0c0-4 2-6 3-8 0 3 1 4 2 5 0-4 1-8 3-11z"/></svg>',
  push: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M8 9c3 4 3 10 0 14"/><path d="M14 6c4 6 4 14 0 20"/><path d="M20 3c5 8 5 18 0 26"/></svg>',
  meteor: '<svg viewBox="0 0 32 32" fill="currentColor"><circle cx="20" cy="20" r="6"/><path d="M4 4l11 11M9 3l8 8M3 9l8 8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  zenith: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="16" cy="16" r="6.5" fill="currentColor"/><path d="M16 2.5v4M16 25.5v4M2.5 16h4M25.5 16h4M6.5 6.5l2.8 2.8M22.7 22.7l2.8 2.8M25.5 6.5l-2.8 2.8M9.3 22.7l-2.8 2.8"/></svg>',
  bolt: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M18.5 2L7 17.5h7.5L12.5 30 25 14.5h-7.5L18.5 2z"/></svg>',
  blackhole: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="16" cy="16" r="5" fill="#06020e" stroke="currentColor" stroke-width="2"/><ellipse cx="16" cy="16" rx="13" ry="5.5" transform="rotate(-24 16 16)"/><path d="M7 11c3-5 15-5 18 0" opacity=".65"/></svg>',
};

/** The hand sign of each spell, for the corner where a mouse player sees its key. */
const SIGNS: Record<SpellKind, string> = { cleave: '👌', fireball: '☝️', push: '🖐️', meteor: '✊', zenith: '✌️', bolt: '🤘', blackhole: '👍' };
const ORDER: SpellKind[] = ['cleave', 'fireball', 'push', 'meteor', 'zenith', 'bolt', 'blackhole'];
const RING_CIRCUMFERENCE = 2 * Math.PI * 19;

export class Hud {
  private slots = new Map<SpellKind, { el: HTMLElement; cool: HTMLElement; until: number; total: number; lastClip: string }>();
  private castName = document.getElementById('cast-name')!;
  private comboEl = document.getElementById('combo')!;
  private comboNum = this.comboEl.querySelector<HTMLElement>('.num')!;
  private comboBest = this.comboEl.querySelector<HTMLElement>('.best')!;
  /** Breaks land many times a frame in a big blast; the counter pops once per frame for all of them. */
  private comboPop = false;
  private crosshair = document.getElementById('crosshair')!;
  private bossBar = document.getElementById('boss-bar')!;
  private bossPips = Array.from({ length: REMIX.giantCat.health }, () => document.createElement('i'));
  private planetPill = document.getElementById('planet-pill')!;
  private planetName = new Words(this.planetPill.querySelector('b')!);
  private planetPull = new Words(this.planetPill.querySelector(':scope > span')!);
  private planetLeft = new Words(this.planetPill.querySelector('em')!);
  private popTimer = 0;
  private hinted: SpellKind | null = null;
  private lastBossHp = -1;
  private bossOn = false;
  private lastReadySpell: SpellKind | null = null;
  private chargeRingOn = false;
  private lastChargeColor = '';
  private lastChargeOffset = '';
  private cueOn = false;
  private lastCueColor = '';
  private cutOn = false;
  private lastCutKey = '';
  private stickOn = false;
  private lastKx = '';
  private lastKy = '';
  private chargeRing = document.getElementById('charge-ring')!;
  private chargeFill = this.chargeRing.querySelector<SVGCircleElement>('.fill')!;
  private gestureCue = document.getElementById('gesture-cue')!;
  private cueWords = new Words(this.gestureCue);
  private said: HTMLElement | null = null;
  private saidTimer = 0;
  /** Until then (ms) the line in the middle is not for the name of a spell. */
  private keepUntil = 0;
  private cutSvg = document.getElementById('cut-draw')!;
  private cutPaths = [...this.cutSvg.querySelectorAll('path')];
  private cutDots = [...this.cutSvg.querySelectorAll('circle')];
  private stickEl = document.getElementById('stick')!;
  private knob = this.stickEl.querySelector<HTMLElement>('.knob')!;

  constructor(private chain: ShatterChain) {
    this.setBest();
    const { name, pull, colour } = REMIX.worlds.meadow;
    this.planetPill.style.setProperty('--world', colour);
    this.planetName.set(name);
    this.planetPull.set(pull);
    this.bossBar.querySelector('.boss-title')!.textContent = REMIX.giantCat.name;
    this.bossBar.querySelector('.boss-pips')!.replaceChildren(...this.bossPips);
    const bar = document.getElementById('spellbar')!;
    bar.innerHTML = '';
    ORDER.forEach((k, i) => {
      const el = document.createElement('div');
      el.className = 'spell';
      el.dataset['spell'] = k;
      el.style.color = SPELL_INFO[k].colour;
      el.innerHTML = `${ICONS[k]}<span class="key">${i + 1}</span><span class="name">${SPELL_INFO[k].name}</span><i class="cool"></i>`;
      bar.appendChild(el);
      this.slots.set(k, { el, cool: el.querySelector('.cool')!, until: 0, total: 1, lastClip: '' });
    });
    // Phones have no space bar: the last button jumps. It only shows with the touch controls.
    const jump = document.createElement('div');
    jump.className = 'spell jump';
    jump.dataset['spell'] = 'jump';
    jump.innerHTML = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17l9-9 9 9"/><path d="M7 25l9-9 9 9"/></svg><span class="name">Jump</span>';
    bar.appendChild(jump);
    this.chargeFill.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
    this.chargeFill.style.strokeDashoffset = `${RING_CIRCUMFERENCE}`;
  }

  ready(k: SpellKind, now: number): boolean {
    return now >= this.slots.get(k)!.until;
  }

  cast(k: SpellKind, now: number): void {
    const s = this.slots.get(k)!;
    s.total = SPELL_INFO[k].cooldown;
    s.until = now + s.total;
    s.el.classList.remove('cast');
    void s.el.offsetWidth;
    s.el.classList.add('cast');
    setTimeout(() => s.el.classList.remove('cast'), 280);
    if (performance.now() >= this.keepUntil) this.say(SPELL_INFO[k].name, SPELL_INFO[k].colour, 720);
    this.crosshair.classList.add('pulse');
    setTimeout(() => this.crosshair.classList.remove('pulse'), 140);
  }

  /** Highlight whichever spell medallion the tracked hand pose is priming, plus charge ring around reticle. */
  setPoseFeedback(readySpell: SpellKind | null, charge: number, cueText: string | null): void {
    if (readySpell !== this.lastReadySpell) {
      this.lastReadySpell = readySpell;
      for (const [k, s] of this.slots) {
        s.el.classList.toggle('primed', k === readySpell);
      }
    }
    const showRing = charge > 0.02;
    if (showRing !== this.chargeRingOn) {
      this.chargeRingOn = showRing;
      this.chargeRing.classList.toggle('on', showRing);
    }
    if (showRing) {
      const col = readySpell ? SPELL_INFO[readySpell].colour : '#ffe066';
      if (col !== this.lastChargeColor) {
        this.lastChargeColor = col;
        this.chargeRing.style.color = col;
      }
      const offset = `${RING_CIRCUMFERENCE * (1 - Math.min(1, charge))}`;
      if (offset !== this.lastChargeOffset) {
        this.lastChargeOffset = offset;
        this.chargeFill.style.strokeDashoffset = offset;
      }
    }
    if (cueText) {
      this.cueWords.follow(cueText);
      const col = readySpell ? SPELL_INFO[readySpell].colour : '#f4efff';
      if (col !== this.lastCueColor) {
        this.lastCueColor = col;
        this.gestureCue.style.color = col;
      }
      if (!this.cueOn) {
        this.cueOn = true;
        this.gestureCue.classList.add('on');
      }
    } else if (this.cueOn) {
      this.cueOn = false;
      this.gestureCue.classList.remove('on');
    }
  }

  /** The cut being drawn with a pinch or mouse drag, in screen pixels (null hides it with a fade). */
  drawCut(a: { x: number; y: number } | null, b?: { x: number; y: number }): void {
    if (!a || !b) {
      if (this.cutOn) {
        this.cutOn = false;
        this.lastCutKey = '';
        this.cutSvg.classList.remove('on');
      }
      return;
    }
    const ax = a.x.toFixed(1), ay = a.y.toFixed(1), bx = b.x.toFixed(1), by = b.y.toFixed(1);
    const key = `${ax},${ay},${bx},${by}`;
    if (key !== this.lastCutKey) {
      this.lastCutKey = key;
      const d = `M${ax} ${ay} L${bx} ${by}`;
      for (const p of this.cutPaths) p.setAttribute('d', d);
      this.cutDots[0]!.setAttribute('cx', ax); this.cutDots[0]!.setAttribute('cy', ay);
      this.cutDots[1]!.setAttribute('cx', bx); this.cutDots[1]!.setAttribute('cy', by);
    }
    if (!this.cutOn) {
      this.cutOn = true;
      this.cutSvg.classList.add('on');
    }
  }

  /** The movement joystick: shown while the other hand pinches; x, y in -1..1. */
  stick(on: boolean, x = 0, y = 0): void {
    if (on !== this.stickOn) {
      this.stickOn = on;
      this.stickEl.classList.toggle('on', on);
    }
    if (!on) return;
    const kx = `${(x * 36).toFixed(1)}px`;
    const ky = `${(y * 36).toFixed(1)}px`;
    if (kx !== this.lastKx) { this.lastKx = kx; this.knob.style.setProperty('--kx', kx); }
    if (ky !== this.lastKy) { this.lastKy = ky; this.knob.style.setProperty('--ky', ky); }
  }

  /** Flash a short message where spell names appear. */
  banner(text: string, colour = '#8fd8ff'): void { this.say(text, colour, 1100); }

  /** The same for news of the valley, which the next spell does not wipe away. */
  news(text: string, seconds: number): void {
    this.keepUntil = performance.now() + seconds * 1000;
    this.say(text, '#ffe066', seconds * 1000);
  }

  /** What a spell is cast with, in its corner: the hand sign, or the number key. */
  showSigns(hand: boolean): void {
    ORDER.forEach((k, i) => { this.slots.get(k)!.el.querySelector('.key')!.textContent = hand ? SIGNS[k] : `${i + 1}`; });
  }

  /** Light up the spell that a tip is about. */
  hint(spell: SpellKind | null): void {
    if (spell === this.hinted) return;
    this.hinted = spell;
    for (const [k, s] of this.slots) s.el.classList.toggle('hint', k === spell);
  }

  /** One big line in the middle. Each is its own element: a new one comes in while the one before it leaves. */
  private say(text: string, colour: string, ms: number): void {
    clearTimeout(this.saidTimer);
    if (this.said?.textContent !== text) {
      this.hush();
      const el = this.said = document.createElement('b');
      el.textContent = text;
      el.style.setProperty('--glow', colour);
      this.castName.append(el);
      el.animate([{ opacity: 0, transform: 'translateY(16px) scale(0.92)' }, { opacity: 1, transform: 'none' }], uiSpring());
    }
    this.saidTimer = window.setTimeout(() => this.hush(), ms);
  }

  private hush(): void {
    const el = this.said;
    if (!el) return;
    this.said = null;
    const { opacity, transform } = getComputedStyle(el);
    el.animate([{ opacity, transform }, { opacity: 0, transform: 'translateY(-12px) scale(0.96)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' })
      .onfinish = () => el.remove();
  }

  /** Update the Liquid Glass planet indicator pill with an iOS-spring bounce! */
  setPlanet(name: string, grav: string, colour: string): void {
    this.planetPill.style.setProperty('--world', colour);
    this.planetName.set(name);
    this.planetPull.set(grav);
    this.popPlanet();
  }

  /** How many landmarks of this world still stand. */
  setLandmarks(left: number): void {
    this.planetLeft.set(left ? `${left} standing` : 'All down');
    this.popPlanet();
  }

  private popPlanet(): void {
    this.planetPill.classList.remove('pop');
    void this.planetPill.offsetWidth;
    this.planetPill.classList.add('pop');
    clearTimeout(this.popTimer);
    this.popTimer = window.setTimeout(() => this.planetPill.classList.remove('pop'), 420);
  }

  /** Update reactive crosshair tint/shape based on what the player is aiming at. */
  setTarget(kind: 'boss' | 'crystal' | 'creature' | 'hit' | ''): void {
    if (this.crosshair.dataset.target !== kind) this.crosshair.dataset.target = kind;
  }

  /** Show and animate the health of the giant cat while it is awake. */
  setBoss(awake: boolean, hp: number): void {
    const on = awake && hp > 0;
    if (on !== this.bossOn) {
      this.bossOn = on;
      this.bossBar.classList.toggle('on', on);
    }
    if (hp !== this.lastBossHp) {
      if (this.lastBossHp > 0 && hp < this.lastBossHp && awake) {
        this.bossBar.classList.remove('hit');
        void this.bossBar.offsetWidth;
        this.bossBar.classList.add('hit');
        setTimeout(() => this.bossBar.classList.remove('hit'), 260);
      }
      this.lastBossHp = hp;
      this.bossPips.forEach((pip, i) => pip.classList.toggle('full', i < hp));
    }
  }

  /** Increment the destruction chain counter when structures or props shatter! */
  addBreak(pieces: number, now: number): void {
    if (this.chain.expired(now)) this.setBest();
    this.chain.add(pieces, now);
    if (this.chain.count >= CHAIN_MIN) this.comboPop = true;
  }

  private setBest(): void {
    this.comboBest.textContent = this.chain.best > 0 ? `Best ${this.chain.best}` : '';
  }

  update(now: number): void {
    if (this.comboPop) {
      this.comboPop = false;
      this.comboNum.textContent = `${this.chain.count}`;
      this.comboEl.classList.toggle('record', this.chain.isBest);
      this.comboEl.classList.add('on');
      this.comboEl.classList.remove('pop');
      void this.comboEl.offsetWidth;
      this.comboEl.classList.add('pop');
    }
    for (const s of this.slots.values()) {
      const k = Math.max(0, (s.until - now) / s.total);
      // Drain the shade down the medallion; scaling the circle itself squashed it into an oval.
      const clip = `inset(${((1 - k) * 100).toFixed(1)}% 0 0 0)`;
      if (clip !== s.lastClip) {
        s.lastClip = clip;
        s.cool.style.clipPath = clip;
      }
    }
    const record = this.chain.isBest;
    if (this.chain.update(now) >= CHAIN_MIN) {
      this.comboEl.classList.remove('on', 'pop');
      // The readout is fading out: change the best line only once it is gone.
      if (record) setTimeout(() => { this.setBest(); this.comboEl.classList.remove('record'); }, 600);
    }
  }
}
