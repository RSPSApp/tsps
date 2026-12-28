// Run after `yarn build`: node --test tests/pickpocket-leaving.test.cjs
// A pickpocket whose player is taken away, or walks, before it ends: real players, real packets, every plugin, tick by
// tick. A walk stops nothing: on live an attempt resolves whatever walk is clicked meanwhile (rsprox.com
// 3bff7d1d321e45c3ad668aed1297a52e ticks 1608-1611 and 1831-1834; it also holds the player, which this server does not).
// No public recording found shows a teleport, a death or a forced move in between: that nothing comes of the attempt
// then is ours.
const assert = require("node:assert/strict");
const { after, afterEach, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");
const { unconscious } = require("../plugins/skills/thieving/Blackjacking.Thieving")._test;
const { PM } = h;

const MAN = 3106;
const START = [3222, 3222, 0];
const FAR = [3240, 3240, 0];
const SUCCEED = 0.5; // at level 99, and too high for a pet or a rare
const FAIL = 0.999;
const EVENTS = /^(thieving:(loot|looted|success|failure|done|stun-outcome|struck)|loot-tracker:add-npc)$/;
const PICKED = "You pick the man's pocket.";
const FAILED = "You fail to pick the man's pocket.";
const STUNNED = "You've been stunned!";
const realRandom = Math.random;
let core;

before(async () => {
  // These may run for more ticks than a star's first landing takes: none of it goes to the world's save.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([START, FAR]);
  core = h.core;
});
afterEach(() => { Math.random = realRandom; });
after(h.teardown);

const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const xp = ({ player }) => player.getSkillManager().getExperience(core.Skill.THIEVING);
const stun = ({ player }) => player.getTimers().getTicks(core.TimerKey.STUN);
const texts = (f) => f.messages.map(({ text }) => text);
const said = (f, line) => texts(f).includes(line);

function thief(t, { npcId = MAN, items = [] } = {}) {
  const f = h.actor(t, { at: START, done: [], items });
  const { player } = f;
  for (const skill of [core.Skill.THIEVING, core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    player.getSkillManager().setMaxLevels(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  f.events = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (EVENTS.test(name) && event?.player === player) f.events.push(name);
    return emit(name, event);
  });
  f.hits = [];
  const queue = player.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  t.mock.method(queue, "addPendingDamage", (hits) => { f.hits.push(...hits); return add(hits); });
  f.npc = h.spawn(f, npcId, [START[0] + 1, START[1], 0]);
  // It stays put unless a test moves it.
  f.npc.setScriptedMovement(true);
  f.option = f.npc.getCurrentDefinition(player).getActions().findIndex((option) => /^(Pickpocket|Steal-from)$/.test(option)) + 1;
  assert.ok(f.option > 0);
  player.getClickDelay().reset(0);
  h.tick(f);
  return f;
}

/** Clicks the NPC's Pickpocket, with `more` packets on the same tick, and ticks until the attempt is made. `f.before`: what the player had then. */
async function attempt(f, random, ...more) {
  Math.random = () => random;
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: f.option }, ...more]);
  f.before = { xp: xp(f) };
  for (let i = 0; i < 10 && !texts(f).some((text) => text.startsWith("You attempt")); i++) h.tick(f);
  assert.ok(texts(f).some((text) => text.startsWith("You attempt")), `the attempt was made: ${texts(f)}`);
  assert.deepEqual(f.events, [], "its outcome is still to come");
  f.messages.length = f.animations.length = f.calls.length = 0;
}

const walkTo = (x, y, run = false) => ({ type: "move", worldX: x, worldY: y, modifierFlags: 0, run });

/** Handles the packet at once, as one that came in the same tick as the attempt. */
async function now(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
/** The ways a player is taken away; both teleports are still winding up when the outcome is due. */
const LEAVE = {
  "moved away": { go: (f) => f.player.moveTo(new core.Location(...FAR)) },
  "a teleport spell": {
    items: ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"],
    go: async (f) => {
      const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
      await now(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
      assert.equal(f.player.isTeleportingReturn(), true, "the cast began");
    },
  },
  "a teleport tablet": {
    items: ["VARROCK_TELEPORT"],
    go: async (f) => {
      const itemId = core.ItemIdentifiers.VARROCK_TELEPORT;
      await now(f, { type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option: "Break" });
      assert.equal(f.player.isTeleportingReturn(), true, "the tablet broke");
    },
  },
};
const itemsOf = ({ items = [] }) => items.map((name) => core.ItemIdentifiers[name]);

/** Nothing of the attempt came, or will: no roll's result, line, sound, blow or stun, and the player is free. */
function assertNothing(f, label) {
  assert.deepEqual(f.events, [], `${label}: no event`);
  assert.deepEqual(texts(f).filter((text) => /pocket|stunned|necklace/i.test(text)), [], `${label}: no line`);
  assert.equal(xp(f), f.before.xp, `${label}: no experience`);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COIN_POUCH), 0, `${label}: no loot`);
  assert.equal(f.animations.some(({ id }) => id === 881 || id === f.player.getBlockAnim()), false, `${label}: no animation`);
  assert.deepEqual([stun(f), f.hits.length], [0, 0], `${label}: no stun or damage`);
}

for (const [way, exit] of Object.entries(LEAVE)) {
  for (const [roll, random] of [["success", SUCCEED], ["failure", FAIL]]) {
    test(`${way} during the attempt: nothing comes of a ${roll}`, async (t) => {
      const f = thief(t, { items: itemsOf(exit) });
      await attempt(f, random);
      await exit.go(f);
      for (let i = 0; i < 12; i++) {
        h.tick(f);
        assertNothing(f, `${way}, tick ${i + 1}`);
      }
      assert.notDeepEqual(at(f), START, "they are somewhere else");
    });
  }

  test(`${way} between the failure and the blow: no blow, stun or damage`, async (t) => {
    const f = thief(t, { items: itemsOf(exit) });
    await attempt(f, FAIL);
    h.tick(f);
    assert.ok(said(f, FAILED));
    await exit.go(f);
    h.ticks(f, 12);
    assert.deepEqual(f.events, ["thieving:failure", "thieving:done"]);
    assert.equal(said(f, STUNNED), false);
    assert.deepEqual([stun(f), f.hits.length], [0, 0]);
  });
}

// The Digsite workman's success takes three ticks.
test("a workman's pocket: a player taken away on any of its ticks gets nothing", async (t) => {
  for (const [way, exit] of Object.entries(LEAVE)) {
    for (const wait of [0, 1, 2]) {
      const f = thief(t, { npcId: core.NpcIdentifiers.DIGSITE_WORKMAN_2, items: itemsOf(exit) });
      await attempt(f, SUCCEED);
      h.ticks(f, wait);
      await exit.go(f);
      h.ticks(f, 12);
      assertNothing(f, `${way} after ${wait} ticks`);
      assert.notDeepEqual(at(f), START);
    }
  }
});

test("back beside him, a player who left can pickpocket again: the lost attempt adds no wait to the click cooldown", async (t) => {
  for (const random of [SUCCEED, FAIL]) {
    const f = thief(t);
    await attempt(f, random);
    LEAVE["moved away"].go(f);
    h.tick(f);
    f.player.moveTo(new core.Location(...START));
    h.tick(f);
    await attempt(f, SUCCEED);
    h.tick(f);
    assert.ok(said(f, PICKED));
  }
});

test("a player who stays: a success and a failure are as they were", async (t) => {
  const lucky = thief(t);
  await attempt(lucky, SUCCEED);
  h.tick(lucky);
  assert.ok(said(lucky, PICKED));
  assert.deepEqual(lucky.events, ["thieving:loot", "thieving:looted", "loot-tracker:add-npc", "thieving:success", "thieving:done"]);
  assert.equal(xp(lucky) - lucky.before.xp, 8);
  assert.equal(lucky.player.getInventory().getAmount(core.ItemIdentifiers.COIN_POUCH), 1);

  const caught = thief(t);
  await attempt(caught, FAIL);
  h.tick(caught);
  assert.ok(said(caught, FAILED));
  assert.equal(stun(caught), 0);
  h.tick(caught);
  assert.ok(stun(caught) > 0, "the blow, a tick later");
  h.ticks(caught, 2);
  assert.ok(said(caught, STUNNED));
  assert.equal(caught.hits.length, 1);
});

test("the NPC wandering off changes nothing (3bff7d1d ticks 1419-1420)", async (t) => {
  const f = thief(t);
  await attempt(f, SUCCEED);
  f.npc.setLocation(new core.Location(START[0] + 3, START[1], 0));
  h.tick(f);
  assert.ok(said(f, PICKED));
});

// What follows passes without the check too, and guards what it must leave alone.
const WALKS = { "a step": walkTo(START[0] - 1, START[1]), "a run": walkTo(START[0] - 5, START[1], true) };

for (const [way, move] of Object.entries(WALKS)) {
  test(`${way} clicked with the attempt: a success pays (3bff7d1d tick 1831)`, async (t) => {
    const f = thief(t);
    await attempt(f, SUCCEED, move);
    assert.ok(f.player.calculateDistance(f.npc) > 1, "off his side before the outcome");
    h.tick(f);
    assert.ok(said(f, PICKED));
    assert.deepEqual(f.events, ["thieving:loot", "thieving:looted", "loot-tracker:add-npc", "thieving:success", "thieving:done"]);
    assert.equal(xp(f) - f.before.xp, 8);
    assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COIN_POUCH), 1);
  });

  test(`${way} clicked with the attempt: a failure still stuns and hits (3bff7d1d ticks 1831-1834)`, async (t) => {
    const f = thief(t);
    await attempt(f, FAIL, move);
    assert.ok(f.player.calculateDistance(f.npc) > 1, "off his side before the outcome");
    h.tick(f);
    assert.ok(said(f, FAILED));
    h.tick(f);
    assert.ok(stun(f) > 0, "the blow, a tick later");
    h.ticks(f, 2);
    assert.ok(said(f, STUNNED));
    assert.equal(f.hits.length, 1);
  });
}

test("walking away after the failure is no way out of the stun", async (t) => {
  const f = thief(t);
  await attempt(f, FAIL);
  h.tick(f);
  assert.ok(said(f, FAILED));
  await now(f, WALKS["a run"]);
  f.player.getMovementQueue().process();
  assert.notDeepEqual(at(f), START, "off before the blow");
  h.ticks(f, 3);
  assert.ok(said(f, STUNNED));
  assert.ok(stun(f) > 0);
  assert.equal(f.hits.length, 1);
});

test("a workman's pocket: walking off changes neither a success nor a failure", async (t) => {
  const { DIGSITE_WORKMAN_2: npcId } = core.NpcIdentifiers;
  const away = walkTo(START[0] - 4, START[1]);
  for (const wait of [0, 1, 2]) {
    const f = thief(t, { npcId });
    await attempt(f, SUCCEED, ...(wait ? [] : [away]));
    for (let i = 1; i <= 8; i++) {
      if (i === wait) await f.connection.dispatch([away]);
      h.tick(f);
    }
    assert.deepEqual(at(f), [START[0] - 4, START[1], 0]);
    assert.ok(f.events.includes("thieving:success"), `walked after ${wait} ticks`);
    assert.ok(xp(f) > f.before.xp);
  }
  const f = thief(t, { npcId });
  await attempt(f, FAIL, away);
  h.ticks(f, 4);
  assert.deepEqual(f.events.slice(0, 2), ["thieving:failure", "thieving:done"]);
  assert.ok(stun(f) > 0);
  assert.equal(f.hits.length, 1);
});

test("an unconscious bandit: each attempt takes one of the two and pays, walked away from or not", async (t) => {
  for (const more of [[], [WALKS["a step"]]]) {
    const f = thief(t, { npcId: core.NpcIdentifiers.BANDIT_7 });
    const state = { remaining: 2 };
    unconscious.set(f.npc, state);
    for (const left of [1, 0]) {
      f.events.length = 0;
      f.player.moveTo(new core.Location(...START));
      f.player.getClickDelay().reset(0);
      h.tick(f);
      await attempt(f, SUCCEED, ...more);
      assert.equal(state.remaining, left);
      h.tick(f);
      assert.ok(f.events.includes("thieving:success"), `${left} left`);
      assert.ok(xp(f) > f.before.xp);
      h.ticks(f, 3);
      f.messages.length = 0;
    }
  }
});

for (const [way, go] of Object.entries({
  "a logout": (f) => { f.player.onLogout(); core.World.getPlayers().remove(f.player); },
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
})) {
  test(`${way} ends the attempt and the blow, as before`, async (t) => {
    for (const random of [SUCCEED, FAIL]) {
      const f = thief(t);
      await attempt(f, random);
      go(f);
      h.ticks(f, 12);
      assertNothing(f, way);
    }
    const f = thief(t);
    await attempt(f, FAIL);
    h.tick(f);
    assert.ok(said(f, FAILED));
    go(f);
    h.ticks(f, 12);
    assert.deepEqual(f.events, ["thieving:failure", "thieving:done"]);
    assert.deepEqual([said(f, STUNNED), stun(f), f.hits.length], [false, 0, 0]);
  });
}
