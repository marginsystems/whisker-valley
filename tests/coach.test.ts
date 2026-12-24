import test from 'node:test';
import assert from 'node:assert/strict';

const line = { b: { textContent: '' }, span: { textContent: '' }, on: false };
const stored = new Map<string, string>();
Object.assign(globalThis, {
  document: {
    getElementById: () => ({
      querySelector: (tag: 'b' | 'span') => line[tag],
      classList: { toggle: (_: string, on: boolean) => { line.on = on; }, remove: () => { line.on = false; } },
    }),
  },
});
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); } } });
const { Coach } = await import('../src/coach.ts');
type Style = Parameters<InstanceType<typeof Coach>['start']>[0];

/** One visit. A new one keeps what the browser remembers. */
function visit(style: Style = 'mouse') {
  line.on = false;
  const coach = new Coach();
  coach.start(style);
  const wait = (seconds: number): void => { for (let t = 0; t < seconds; t += 0.05) coach.update(0.05, true); };
  /** The tips of so many seconds, for a player who does what `follow` says. */
  const tips = (seconds: number, follow = (_: string): void => {}): string[] => {
    const seen: string[] = [];
    let was = '';
    for (let t = 0; t < seconds; t += 0.05) {
      coach.update(0.05, true);
      const now = line.on ? line.b.textContent : '';
      if (now && now !== was) { seen.push(now); follow(now); }
      was = now;
    }
    return seen;
  };
  return { coach, wait, tips, says: () => (line.on ? `${line.b.textContent}: ${line.span.textContent}` : '') };
}
const returning = (known: string, hand = ''): void => { stored.clear(); stored.set(`whisker-valley.coached${hand}`, '1'); stored.set(`whisker-valley.known${hand}`, known); };

test('a first visit is told of every spell, one line at a time', () => {
  for (const [style, keys] of [
    ['mouse', ['W A S D', 'Right click', 'Hold left click', '4 or Q', 'Chain', 'Landmarks', '3 or E', '6 or G', 'Hold 5 or F', '7 or B']],
    ['hand', ['Point ☝', 'Pinch 👌', 'Other hand', 'Fist ✊', 'Chain', 'Landmarks', 'Open palm 🖐', 'Horns 🤘', 'Peace ✌', 'Thumbs up 👍']],
    ['touch', ['Left thumb', 'Right thumb', 'Flame', 'Blade', 'Meteor', 'Chain', 'Landmarks', 'Waves', 'Bolt', 'Sun', 'Black hole']],
  ] as [Style, string[]][]) {
    stored.clear();
    assert.deepEqual(visit(style).tips(300).slice(0, keys.length), keys, style);
  }
});

test('later tips leave the screen quiet in between', () => {
  returning('move,fireball,cleave,meteor,chain,landmarks');
  const { coach, wait, says } = visit();
  wait(6);
  assert.match(says(), /^3 or E: Push/);
  assert.equal(coach.spell, 'push');
  coach.did('push');
  wait(2);
  assert.equal(says(), '');
  assert.equal(coach.spell, null);
  wait(10);
  assert.equal(says(), '');
  wait(5);
  assert.match(says(), /^6 or G: Lightning/);
});

test('a spell the player has cast is not suggested again, on this visit or the next', () => {
  returning('move,fireball,cleave,meteor,chain,landmarks,bolt');
  const first = visit();
  first.coach.did('blackhole');
  assert.deepEqual(first.tips(200), ['3 or E', 'Hold 5 or F']);
  // Nobody followed those two, so a later visit may bring them up again.
  const second = visit();
  assert.deepEqual(second.tips(200, () => { second.coach.did('push'); second.coach.did('zenith'); }), ['3 or E']);
  assert.deepEqual(visit().tips(200), []);
});

test('a mouse and a hand are learned separately', () => {
  returning('move,fireball,cleave,meteor,chain,landmarks,push,bolt,zenith,blackhole');
  assert.deepEqual(visit('mouse').tips(100), []);
  assert.deepEqual(visit('hand').tips(10), ['Point ☝']);
});

test('the last three landmarks are named, and the end shows the way on until something stands again', () => {
  returning('move,look,fireball,cleave,meteor,chain,landmarks,push,bolt,zenith,blackhole');
  const { coach, wait, says } = visit('touch');
  coach.stands(['Inn', 'Well', 'Crypt', 'Chapel']);
  wait(5);
  assert.equal(says(), '');
  coach.stands(['Inn', 'Stone tower', 'Crypt']);
  wait(1);
  assert.equal(says(), '3 left: Inn, stone tower, crypt');
  assert.equal(coach.spell, null);
  wait(12);
  assert.equal(says(), '');
  coach.stands([]);
  wait(60);
  assert.equal(says(), 'Black hole: Tap it, then walk in for a new world');
  assert.equal(coach.spell, 'blackhole');
  coach.stands(['Inn', 'Stone tower', 'Crypt', 'Well']);
  wait(1);
  assert.equal(says(), '');
});

test('nothing shows, and no spell is lit, while the game is paused or no hand is in view', () => {
  returning('move');
  const { coach, wait, says } = visit();
  wait(6);
  assert.notEqual(says(), '');
  coach.update(0.05, false);
  assert.equal(says(), '');
  assert.equal(coach.spell, null);
});
