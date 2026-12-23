// Run after `yarn build`: node --test tests/dt2-boss-kill-settled.test.cjs
// A Desert Treasure II boss's kill stands from its last hitpoint: the kill count, the loot and the quest's step all come,
// once, also for a player who leaves during the death animation or is on the way out as it ends (docs/npc-drops.md, "Desert Treasure II's bosses").
// Every plugin is loaded and the world ticks: the fights are really entered, the killing hit and the way out are the
// player's. Supplied, not played: the accounts, their quest progress, where they stand and the killing hit's damage.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Vardorvis = require("../plugins/bosses/vardorvis/Site.Vardorvis");
const Leviathan = require("../plugins/bosses/leviathan/Site.Leviathan");
const Duke = require("../plugins/bosses/dukesucellus/Site.DukeSucellus");
const DukeCommon = require("../plugins/bosses/dukesucellus/Common.DukeSucellus");
const Whisperer = require("../plugins/bosses/whisperer/Site.Whisperer");
const WhispererCommon = require("../plugins/bosses/whisperer/Common.Whisperer");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const TEMPLE_KEY = 28389, ODD_KEY = 28430, LUMBRIDGE = [3222, 3218];

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard files are neither read nor written.
beforeEach((t) => {
  const owns = (file) => typeof file === "string" && /scoreboard.*\.json$/.test(path.basename(file));
  const read = fs.readFileSync, write = fs.writeFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => (owns(file) ? "{}" : read(file, ...args)));
  t.mock.method(fs, "writeFileSync", (file, ...args) => (owns(file) ? undefined : write(file, ...args)));
});

async function visit(t, { at, quest = false, progress = {}, ...setup }) {
  const v = await bossVisit(t, { at, ...setup, quests: quest ? { all: "complete", [QUEST]: CHAPTERS_STAGE } : { all: "complete" } });
  for (const [key, value] of Object.entries(progress)) v.player.setAttribute(PREFIX + key, value);
  v.core.World.refreshActiveRegions();
  v.loot = [];
  v.lootEvents = 0;
  v.PM.createApi(`Dt2BossKill-${v.username}`).onCustomEvent("npc-drops:placed", (event) => {
    if (event.player !== v.player) return;
    v.lootEvents++;
    v.loot.push(...event.items.map((pile) => [pile.getItem().getId(), pile.getItem().getAmount()]));
  });
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  v.operate = (id, at, option) => v.input(() => new ObjectActionPacketListener().executeAction(v.player, id, at.getX(), at.getY(), 1, option));
  v.login = () => v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  v.progress = (key) => v.player.getAttribute(PREFIX + key);
  v.findBoss = (mark, area) => [...v.core.World.getNpcs()].find((npc) => npc?.[mark] && npc.getPrivateArea() === area);
  return v;
}

/** Each fight, ready for its killing hit: `leave` is its way out, `outside` where the loot of a player who left lies. */
const FIGHTS = {
  "Vardorvis": {
    kills: "vardorvis:kills", outside: [1117, 3428],
    async enter(t) {
      const v = await visit(t, { at: [1117, 3428] });
      Vardorvis.enter(v.player, false);
      v.until(() => Vardorvis.sessionOf(v.player)?.fight, 12, "the fight");
      v.ticks(3);
      return Object.assign(v, { boss: Vardorvis.sessionOf(v.player).fight.boss, leave: () => Vardorvis.leave(v.player) });
    },
  },
  "Vardorvis in the quest": {
    kills: "vardorvis:kills", outside: [1117, 3428], key: TEMPLE_KEY, step: ["vardorvis-progress", 17],
    async enter(t) {
      const v = await visit(t, { at: [1117, 3428], quest: true, progress: { "vardorvis-progress": 16 } });
      const request = { player: v.player };
      v.PM.emitCustomEvent("vardorvis:quest-enter", request);
      v.player.setAttribute(`${PREFIX}vardorvis-area`, request.session.area);
      v.ticks(3);
      return Object.assign(v, { boss: request.session.fight.boss, leave: () => Vardorvis.leave(v.player) });
    },
  },
  "the Leviathan": {
    kills: "leviathan:kills", outside: [2063, 6435],
    async enter(t) {
      const v = await visit(t, { at: [2063, 6435] });
      Leviathan.travel({ player: v.player, objectId: 49212 });
      v.ticks(8);
      const session = Leviathan.sessionOf(v.player);
      session.start();
      v.ticks(6);
      return Object.assign(v, { boss: session.fight.boss, leave: () => Leviathan.leave(v.player) });
    },
  },
  "the Leviathan in the quest": {
    kills: "leviathan:kills", outside: [3610, 9473], inert: true, step: ["scar-leviathan-killed", true],
    async enter(t) {
      const v = await visit(t, { at: [3610, 9473], quest: true, progress: {
        "scar-demons-defeated": true, "scar-boat-tried": true, "scar-boat3-burned": true, "scar-persten-room3-talked": true,
        "scar-leviathan-ready": true, "bosses-started": 255,
      } });
      v.login();
      v.ticks(3);
      const camp = v.progress("scar-area");
      v.player.moveTo(camp.tile(64, 35, 0));
      v.ticks(1);
      v.operate(49212, camp.tile(65, 35, 0), "Travel");
      v.ticks(8);
      const lair = v.progress("leviathan-area");
      v.player.moveTo(lair.tile(13, 32, 0));
      v.ticks(1);
      v.operate(47593, lair.tile(14, 32, 0), "Climb");
      v.ticks(4);
      // Back beside the island's rowboat, for its Quick-escape.
      const boss = v.findBoss("__dt2Leviathan", lair);
      v.player.moveTo(lair.tile(11, 34, 0));
      v.ticks(1);
      const leave = () => v.input(() => v.clickObject(49215, lair.tile(9, 35, 0), "Quick-escape"));
      return Object.assign(v, { boss, leave });
    },
  },
  "Duke Sucellus": {
    kills: "duke-sucellus:kills", outside: [3039, 6432],
    async enter(t) {
      const v = await visit(t, { at: [3039, 6432] });
      Duke.enter(v.player);
      v.ticks(3);
      const session = DukeCommon.sessionOf(v.player);
      session.fight.wake();
      v.ticks(3);
      return Object.assign(v, { boss: session.boss, leave: () => Duke.leave(v.player) });
    },
  },
  "Duke Sucellus in the quest": {
    kills: "duke-sucellus:kills", outside: [2927, 10353], key: ODD_KEY, step: ["sucellus-defeated", true],
    async enter(t) {
      const v = await visit(t, { at: [2927, 10353], quest: true, progress: {
        "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true, "sucellus-prison-complete": true,
      } });
      v.login();
      const area = v.progress("sucellus-area");
      v.player.moveTo(area.tile(167, 96, 0));
      v.ticks(1);
      v.operate(49138, area.tile(167, 97, 0), "Open");
      v.ticks(30);
      area.arena.onWake();
      v.ticks(3);
      return Object.assign(v, { boss: v.findBoss("__dt2Sucellus", area) });
    },
  },
  "the Whisperer": {
    kills: "whisperer:kills", outside: WhispererCommon.data.site.outside, whisperer: true,
    enter: (t) => whisperer(t, false),
  },
  "the Whisperer in the quest": {
    kills: "whisperer:kills", outside: [2655, 6368], whisperer: true, step: ["lassar", true, (state) => state.whispererDefeated],
    enter: (t) => whisperer(t, true),
  },
};

/** Her last stand, in the Shadow Realm. */
async function whisperer(t, quest) {
  const { npcs, items } = WhispererCommon.data;
  const v = await visit(t, { at: [2655, 6372], quest, inventory: [{ item: items.fragment, amount: 1 }],
    progress: quest ? { lassar: { entered: true, cameTo: true, cathedralTentacles: true, cathedralEntered: true, sanity: 100 } } : {} });
  const figure = [...v.core.World.getNpcs()].find((npc) => npc?.getId() === npcs.figure && !npc.getPrivateArea());
  v.input(() => v.clickNpc(figure, "Disturb"));
  v.until(() => WhispererCommon.sessionOf(v.player)?.fight && !WhispererCommon.sessionOf(v.player).fight.waking, 30, "she wakes");
  const { fight } = WhispererCommon.sessionOf(v.player);
  v.until(() => !fight.boss.isNeedsPlacement(), 10, "she is in place");
  v.lethalHit(fight.boss);
  v.until(() => fight.enraged && fight.shadow, 15, "her last stand");
  return Object.assign(v, { boss: fight.boss, leave: () => Whisperer.leave({ player: v.player }) });
}

function kill(v) {
  v.lethalHit(v.boss);
  v.until(() => v.boss.getHitpoints() <= 0, 5, "the killing hit");
}
function teleport(v, [x, y] = LUMBRIDGE) {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  TeleportHandler.teleport(v.player, new v.core.Location(x, y, 0), TeleportType.NORMAL, false);
}
/** The ways out every fight has; null is its own. */
const WAYS = { "a teleport": (v) => teleport(v), "logging out": (v) => v.player.requestLogout(),
  "dying": (v) => v.player.setHitpoints(0), "its own way out": null };
const counted = (v) => v.messages.some((text) => /kill count is/.test(text));
const at = (v) => [v.player.getLocation().getX(), v.player.getLocation().getY()];

/**
 * The kill count, the loot and the quest's step, each once. `outside`: the loot lies there, in the open world, for a
 * player who left the room; for one who left the world it waits.
 */
function assertSettled(v, { kills, outside, key, step }, what, left = true) {
  assert.equal(v.lootEvents, 1, `${what}: one roll of the loot`);
  assert.equal(v.player.getAttribute(kills), 1, `${what}: the kill count`);
  assert.equal(v.messages.filter((text) => /kill count is/.test(text)).length, 1, `${what}: the kill count is told once`);
  // By id: the quest's Whisperer loot is laid again as her cathedral opens. The odd key is placed beside the roll.
  const rolled = new Set([...v.loot.map(([id]) => id), key]);
  const placed = [...v.core.World.getItems()].filter((item) => item.getOwner() === v.player.getUsername());
  const loot = placed.filter((item) => rolled.has(item.getItem().getId()));
  const waiting = (v.player.getAttribute("inventory:window-items") ?? []).filter(({ id }) => rolled.has(id));
  if (!v.player.isRegistered()) {
    // Out of the world: all of it waits for the next login, once, and none of theirs lies anywhere.
    assert.deepEqual(placed, [], `${what}: nothing lies on a floor`);
    const total = (rows) => rows.reduce((sum, [id, amount]) => ({ ...sum, [id]: (sum[id] ?? 0) + amount }), {});
    const expected = total(v.loot);
    if (key) expected[key] = 1;
    assert.deepEqual(total(waiting.map(({ id, amount }) => [id, amount])), expected, `${what}: what waits`);
  } else {
    assert.deepEqual(waiting, [], `${what}: nothing waits`);
    assert.ok(loot.length > 0, `${what}: loot`);
    if (left) for (const item of loot) {
      const tile = item.getPosition();
      assert.deepEqual([tile.getX(), tile.getY(), item.getPrivateArea() === null], [outside[0], outside[1], true], `${what}: where ${item.getItem().getId()} lies`);
    }
    if (key) assert.equal(loot.filter((item) => item.getItem().getId() === key).length, 1, `${what}: the quest's key`);
  }
  // The quest's own kill counts for no Combat Achievement, wherever its player is by then.
  const quests = Object.values(v.player.getAttribute("combat-achievements:quest-kills") ?? {});
  assert.deepEqual(quests, step ? [1] : [], `${what}: the quest's kills`);
  if (step) {
    const [name, expected, read = (value) => value] = step;
    // The Temple key waiting for its player counts as one picked up.
    const now = key === TEMPLE_KEY && !v.player.isRegistered() ? 18 : expected;
    assert.equal(read(v.progress(name)), now, `${what}: the quest's step`);
  }
}

for (const [name, fight] of Object.entries(FIGHTS)) {
  test(`${name}: the kill, its loot and the quest's step come once for a player who stays`, async (t) => {
    const v = await fight.enter(t);
    kill(v);
    v.ticks(14);
    assertSettled(v, fight, "stayed", false);
  });
  // Every tick up to the kill count, and the ones after it on which a player already on the way out is still there.
  for (const [way, go] of Object.entries(WAYS)) test(`${name}: and for one who leaves by ${way}, on any tick`, async (t) => {
    let left = 0;
    for (let ticks = way === "a teleport" ? -3 : 0; ticks <= 12; ticks++) {
      const v = await fight.enter(t);
      if (!go && !v.leave) return t.skip("no way out of its own");
      const leave = () => (go ? go(v) : v.leave());
      const from = v.boss.getPrivateArea();
      const what = `${way}, ${ticks} ticks after the killing hit`;
      if (ticks < 0) {
        leave();
        v.ticks(-3 - ticks);
        kill(v);
      } else {
        kill(v);
        v.ticks(ticks);
        if (counted(v)) break;
        leave();
      }
      v.ticks(way === "logging out" ? 24 : 16); // a hit just before the kill holds them for 16 ticks
      // The quest's island boat is inert from the kill count: a click on that very tick leaves nothing to test.
      if (!go && fight.inert && v.player.getPrivateArea() === from) break;
      assert.ok(v.player.getPrivateArea() !== from, `${what}: gone`);
      if (way === "a teleport") assert.deepEqual(at(v), LUMBRIDGE, what);
      if (way === "logging out") assert.equal(v.player.isRegistered(), false, what);
      assertSettled(v, fight, what);
      left++;
    }
    assert.ok(left > 0);
  });
}

test("a player who leaves the world after the room itself: the loot waits for them", async (t) => {
  for (const ticks of [0, 1, 2]) {
    const v = await FIGHTS["Vardorvis"].enter(t);
    const from = v.boss.getPrivateArea();
    kill(v);
    v.until(() => v.lootEvents === 1, 15, "the loot");
    v.player.getCombat().markHeldHit(v.boss);
    teleport(v);
    v.ticks(ticks);
    v.player.requestLogout();
    v.until(() => from.isDestroyed(), 10, "the room closes");
    assert.ok(v.player.isRegistered(), "held by the hit");
    v.ticks(24);
    assertSettled(v, FIGHTS["Vardorvis"], `a logout ${ticks} ticks into a teleport`);
  }
});

test("the Temple key counts for the quest wherever it is picked up", async (t) => {
  const v = await FIGHTS["Vardorvis in the quest"].enter(t);
  kill(v);
  v.ticks(1);
  v.leave();
  v.ticks(10);
  const key = [...v.core.World.getItems()].find((item) => item.getOwner() === v.player.getUsername() && item.getItem().getId() === TEMPLE_KEY);
  v.player.moveTo(key.getPosition().clone());
  v.ticks(1);
  const { PickupItemPacketListener } = require("../dist/net/packet/impl/PickupItemPacketListener");
  v.input(() => PickupItemPacketListener.pickup(v.player, TEMPLE_KEY, key.getPosition().getX(), key.getPosition().getY()));
  v.ticks(3);
  assert.equal(v.player.getInventory().contains(TEMPLE_KEY), true);
  assert.equal(v.progress("vardorvis-progress"), 18);
});

for (const [name, quest] of [["a post-quest kill", false], ["the quest's kill", true]]) {
  test(`the Shadow Realm's end moves only a player who is still in it: ${name}`, async (t) => {
    for (let ticks = 0; ticks < 9; ticks++) {
      const v = await whisperer(t, quest);
      kill(v);
      v.ticks(ticks);
      teleport(v);
      v.ticks(14);
      assert.deepEqual(at(v), LUMBRIDGE, `a teleport ${ticks} ticks after the killing hit`);
      assert.equal(WhispererCommon.sessionOf(v.player), undefined);
    }
  });
}

test("Vardorvis's way out moves only a player who is still at the site", async (t) => {
  let teleported = 0;
  for (let ticks = 0; ticks < 5; ticks++) {
    const v = await FIGHTS.Vardorvis.enter(t);
    teleport(v);
    v.ticks(ticks);
    Vardorvis.leave(v.player);
    let landed = false;
    for (let i = 0; i < 8; i++) {
      v.ticks(1);
      landed ||= at(v)[0] === LUMBRIDGE[0];
      if (landed) assert.deepEqual(at(v), LUMBRIDGE, `the way out taken ${ticks} ticks into a teleport`);
    }
    teleported += landed;
    assert.ok(Vardorvis.sessionOf(v.player) == null, "the site is gone");
  }
  assert.ok(teleported > 0);
});

for (const [name, tile] of [["Vardorvis", [1117, 3428]], ["the Leviathan", [2063, 6435]], ["Duke Sucellus", [3039, 6432]], ["the Whisperer", WhispererCommon.data.site.outside]]) {
  test(`logging out of ${name}'s instance leaves the player outside it`, async (t) => {
    const v = await FIGHTS[name].enter(t);
    v.player.requestLogout();
    v.ticks(2);
    assert.equal(v.player.isRegistered(), false);
    assert.deepEqual(at(v), tile.slice(0, 2));
  });
}

test("a Slayer key lies with the loot, also for a player in another instance by then", async (t) => {
  const Keys = require("../plugins/skills/slayer/Keys.Slayer");
  const KONAR = 8;
  const v = await FIGHTS.Vardorvis.enter(t);
  v.PM.createApi(`Dt2BossKey-${v.username}`).onCustomEvent("slayer:keys-anywhere", (query) => {
    if (query.player === v.player) query.masters.push(KONAR);
  });
  kill(v);
  teleport(v);
  v.until(() => at(v)[0] === LUMBRIDGE[0], 8, "the teleport");
  Vardorvis.enter(v.player, false);
  v.until(() => Vardorvis.sessionOf(v.player)?.fight && v.player.getPrivateArea(), 12, "a new fight");
  Keys.taskKill({ player: v.player, npc: v.boss, npcId: v.boss.getId() }, () => 0);
  const keys = [...v.core.World.getItems()].filter((item) => item.getOwner() === v.player.getUsername() && /key/i.test(item.getItem().getDefinition().getName()));
  assert.deepEqual(keys.map((item) => [item.getPosition().getX(), item.getPosition().getY(), item.getPrivateArea() === null]), [[1117, 3428, true]]);
});
