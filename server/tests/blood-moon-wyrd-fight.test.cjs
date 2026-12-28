// Run after `yarn build`: node --test tests/blood-moon-wyrd-fight.test.cjs
//
// The Blood Moon Rises: the Wyrd fight with the real quest plugin, Player, Npc, cache and map, in the server's order:
// tasks, then NPCs, then the player. No client ran. Live: rsprox 239/4288 ticks 27784-28016 (normal world).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const PAGE = "The Blood Moon Rises";
let api;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3541, 3257], [2972, 7455]], { definitions: true });
  api = h.PM.createApi("BloodMoonWyrdFight");
});
after(() => h.teardown());

const text = (f) => h.shown(f)?.text ?? null;
const mine = (f) => [...h.core.World.getNpcs()].filter((n) => n?.isRegistered?.() && n.getOwner?.() === f.player);

/**
 * One server tick: the cycle count, the tasks, the NPCs, then the player. The player is kept alive: only the Wyrd is
 * watched. With `f.landHits` the hits due land at the start of the player's turn, as in Player.process.
 */
function turn(f, count = 1) {
  const { TaskManager, World } = h.core;
  for (let i = 0; i < count; i++) {
    World.processCycle++; // World.process counts the cycle before its tasks and NPCs
    TaskManager.process();
    for (const npc of mine(f)) npc.process(); // the NPC's own tick: its steps, then its area
    if (f.landHits) f.player.getCombat().getHitQueue().process(World.getProcessCycle());
    h.PM.emitPlayerProcess({ player: f.player });
    const process = TaskManager.process;
    TaskManager.process = () => {};
    World.processCycle--; // h.tick counts it again for the player's turn
    try { h.tick(f); } finally { TaskManager.process = process; }
    f.player.setNeedsPlacement(false);
    f.player.setHitpoints(99);
    f.turns = (f.turns ?? 0) + 1;
  }
}

/** The fight, started the way the quest starts it, with every page of the Wyrd breaking free read. */
async function fight(t) {
  const f = h.actor(t, { at: [3541, 3257, 0], stage: 80, items: [h.core.ItemIdentifiers.HALLOWED_FLAIL],
    attributes: { [`${Q}theatre-native-stage`]: 142, [`${Q}tob-challenge`]: { started: true, completed: true } } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
  f.player.setHitpoints(99);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  turn(f, 2);
  h.QuestRuntime.startTranscript(api, f.player, h.core.NpcIdentifiers.VELIAF_HURTZ, PAGE, "fighting-wyrds-talking-to-veliaf-outside-the-ruins");
  for (let i = 0; i < 300 && (h.stage(f) !== 90 || text(f)); i++) { if (text(f)) await h.continueLine(f); else turn(f); }
  assert.equal(h.stage(f), 90);
  const wyrd = mine(f).find((n) => n.getId() === h.core.NpcIdentifiers.WYRD_8);
  assert.ok(wyrd, "the Wyrd is spawned");
  const animations = [];
  const perform = wyrd.performAnimation.bind(wyrd);
  wyrd.performAnimation = (animation) => { animations.push([f.turns, animation.getId()]); return perform(animation); };
  return { f, wyrd, animations };
}

const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
/** Tiles between the player and the Wyrd's 3x3; 1 is in reach. */
const reach = (f, wyrd) => {
  const [px, py] = tile(f.player), [bx, by] = tile(wyrd);
  return Math.max(0, bx - px, px - (bx + 2), by - py, py - (by + 2));
};
const put = (f, x, y) => { f.player.moveTo(new h.core.Location(x, y, 0)); f.player.getMovementQueue().reset(); };

test("the Wyrd starts on live's tiles and walks round the block in the middle of the room to reach the player", async (t) => {
  const { f, wyrd } = await fight(t);
  // rsprox 239/4288 tick 27784: the Wyrd at (2972, 7455), the player at (2968, 7455).
  assert.deepEqual(tile(wyrd), [2972, 7455]);
  assert.deepEqual(tile(f.player), [2968, 7455]);

  // East of the block (2976-2979, 7455-7457): the Wyrd has to go round it.
  for (const [x, y] of [[2982, 7456], [2972, 7450], [2982, 7456]]) {
    put(f, x, y);
    let i = 0;
    for (; i < 40 && reach(f, wyrd) > 1; i++) { put(f, x, y); turn(f); }
    assert.ok(reach(f, wyrd) <= 1, `reaches the player at (${x}, ${y}) from (${tile(wyrd)}) in ${i} ticks`);
    turn(f, 3);
  }
});

test("in the fight the Wyrd takes damage from the Hallowed flail and none from a whip", async (t) => {
  const { f, wyrd } = await fight(t);
  const whip = h.swing(f, wyrd, h.core.ItemIdentifiers.ABYSSAL_WHIP);
  assert.ok(whip.length, "the whip swung");
  assert.deepEqual(whip.filter((damage) => damage > 0), []);
  assert.ok(h.swing(f, wyrd, h.core.ItemIdentifiers.HALLOWED_FLAIL).some((damage) => damage > 0));
});

test("the Wyrd stands for 7 ticks after its 14024 screech, then walks after the player again", async (t) => {
  const { f, wyrd, animations } = await fight(t);
  for (let i = 0; i < 80 && !animations.some(([, id]) => id === 14024); i++) turn(f);
  const screech = animations.find(([, id]) => id === 14024);
  assert.ok(screech, `14024 seen: ${animations.map(([, id]) => id)}`);
  const from = tile(wyrd).join();
  // Across the room from it: the Wyrd's first step is 7 ticks after the screech (rsprox 239/4288 ticks 27801-27808).
  const [bx] = tile(wyrd);
  const away = bx < 2975 ? [2984, 7452] : [2966, 7452];
  const steps = [];
  while (f.turns - 1 - screech[0] < 9) {
    put(f, ...away);
    turn(f);
    steps.push([f.turns - 1 - screech[0], tile(wyrd).join() !== from]); // ticks after the screech
  }
  assert.deepEqual(steps.filter(([, moved]) => moved).map(([after]) => after)[0], 7, `first step: ${JSON.stringify(steps)}`);
});

test("the lightning hits a tick after the strike, however far away the player stands", async (t) => {
  const { f, wyrd } = await fight(t);
  const { CombatFactory, CombatType } = h.core;
  const strikes = [], landed = [];
  const graphic = wyrd.performGraphicInSlot.bind(wyrd);
  wyrd.performGraphicInSlot = (slot, g) => {
    if (g.getId() === 3852) strikes.push([f.turns, reach(f, wyrd)]);
    return graphic(slot, g);
  };
  const execute = CombatFactory.executeHit;
  CombatFactory.executeHit = (hit) => {
    if (hit?.getAttacker?.() === wyrd && hit.getCombatType() === CombatType.MAGIC) landed.push(f.turns);
    return execute.call(CombatFactory, hit);
  };
  t.after(() => { CombatFactory.executeHit = execute; });
  f.landHits = true;
  // Kited: the player stands on whichever corner of the room is furthest from the Wyrd.
  const corners = [[2964, 7449], [2985, 7449], [2964, 7461], [2985, 7461]];
  const furthest = () => {
    const [bx, by] = tile(wyrd);
    return corners.reduce((a, b) => Math.max(Math.abs(b[0] - bx - 1), Math.abs(b[1] - by - 1))
      > Math.max(Math.abs(a[0] - bx - 1), Math.abs(a[1] - by - 1)) ? b : a);
  };
  for (let i = 0; i < 120 && strikes.length < 4; i++) {
    const spot = furthest();
    if (tile(f.player).join() !== spot.join()) { put(f, ...spot); f.player.setNeedsPlacement(false); }
    turn(f);
  }
  turn(f, 2);
  assert.ok(strikes.length >= 4, `lightning strikes: ${JSON.stringify(strikes)}`);
  assert.ok(strikes.some(([, tiles]) => tiles >= 8), `struck from 8 tiles or more: ${JSON.stringify(strikes)}`);
  // rsprox 239/4288: the hitsplat is on the next tick for all 65 strikes, at 2-6 tiles (ticks 27860-27861, 29216-29217).
  assert.deepEqual(landed, strikes.map(([turnNo]) => turnNo + 1), `strikes ${JSON.stringify(strikes)}, landed ${landed}`);
});

/** A punch's push, checked against where the player stood before it: one tile straight out from the Wyrd's 3x3. */
function assertPushed(f, wyrd, before, after, why) {
  const [bx, by] = tile(wyrd);
  const out = ([x, y]) => Math.max(0, bx - x, x - (bx + 2), by - y, y - (by + 2));
  assert.equal(Math.abs(after[0] - before[0]) + Math.abs(after[1] - before[1]), 1, `one straight tile from ${before} to ${after}: ${why}`);
  assert.equal(out(after), out(before) + 1, `away from the Wyrd at ${tile(wyrd)}, from ${before} to ${after}: ${why}`);
}
const punches = (animations) => animations.filter(([, id]) => id === 14018 || id === 14019).length;

test("a punch pushes a walking player on its own tick, and their route goes on from the new tile", async (t) => {
  const { f, wyrd, animations } = await fight(t);
  const queue = f.player.getMovementQueue();
  // Back and forth along the column west of the Wyrd, in its reach, until a punch lands with a route still queued.
  let pushed = null;
  for (let i = 0; i < 200 && !pushed; i++) {
    const [bx, by] = tile(wyrd);
    if (!queue.getDestination()) queue.requestWalk(new h.core.Location(bx - 1, tile(f.player)[1] <= by + 1 ? by + 3 : by - 1, 0));
    const before = tile(f.player), destination = queue.getDestination(), count = punches(animations);
    turn(f);
    const [wx, wy] = tile(wyrd);
    const inReach = Math.max(wx - before[0], before[0] - (wx + 2), wy - before[1], before[1] - (wy + 2)) === 1;
    if (punches(animations) > count && inReach && destination
      && Math.max(Math.abs(destination.getX() - before[0]), Math.abs(destination.getY() - before[1])) >= 2) {
      pushed = { before, destination: [destination.getX(), destination.getY()], after: tile(f.player) };
    }
  }
  assert.ok(pushed, "a punch landed on a walking player");
  const { before, destination, after } = pushed;
  // On the punch's tick the player only takes the push, no step of their route (rsprox 239/4288 tick 29006: pushed
  // from (2976, 7454) to (2977, 7454); on 29007 they run on to (2979, 7453) with no new click).
  assertPushed(f, wyrd, before, after, `walking to ${destination}`);
  // Then the route goes on from the pushed tile and ends where they clicked: nobody walks them back.
  const walked = [];
  for (let i = 0; i < 20 && queue.getDestination(); i++) { turn(f); walked.push(tile(f.player).join(" ")); }
  assert.equal(walked.at(-1), destination.join(" "), `walked ${walked.join(", ")}`);
});

test("a click on the punch's tick does not cancel the push", async (t) => {
  const { f, wyrd, animations } = await fight(t);
  const queue = f.player.getMovementQueue();
  let pushed = null;
  for (let i = 0; i < 150 && !pushed; i++) {
    const before = tile(f.player), count = punches(animations);
    const tick = h.tick;
    h.tick = (fixture) => {
      if (punches(animations) > count) {
        // The player's turn of the punch's tick starts with a walk click (rsprox 239/4288 tick 29011), across the
        // way they are pushed so that a step of it cannot pass for the push.
        const [bx, by] = tile(wyrd);
        const rx = before[0] - (bx + 1), ry = before[1] - (by + 1);
        const to = Math.abs(rx) >= Math.abs(ry) ? [before[0], before[1] + (before[1] < 7455 ? 3 : -3)]
          : [before[0] + (before[0] < 2974 ? 3 : -3), before[1]];
        queue.requestWalk(new h.core.Location(to[0], to[1], 0));
        pushed = { before, to };
      }
      tick(fixture);
      if (pushed) pushed.at = tile(f.player);
    };
    try { turn(f); } finally { h.tick = tick; }
  }
  assert.ok(pushed, "a punch landed");
  assertPushed(f, wyrd, pushed.before, pushed.at, `clicked ${pushed.to} on the punch's tick`);
  // The click is walked from the pushed tile on the next tick.
  turn(f);
  assert.ok(tile(f.player).join() !== pushed.at.join(), `walks on to ${pushed.to} from ${pushed.at}`);
});
