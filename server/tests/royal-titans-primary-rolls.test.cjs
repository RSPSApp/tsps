// Run after `yarn build`: node --test tests/royal-titans-primary-rolls.test.cjs
// Wiki: Branda and Eldric roll their table twice per kill (rolls=2 on the repeated rows, their Pre-roll uniques once).
// The table carries `rolls: 2` (a world's own whole-table copy without it gets 2 from the Wiki corrections), the claim's
// own roll makes both, and the claim asks for no extra primary roll. Real engine as in
// royal-titans-pet-at-claim.test.cjs: every plugin loaded, a real encounter, real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, Shared, Area, Corpse, Drops;
const asked = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
  Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  Corpse = require("../plugins/bosses/royaltitans/Corpse.RoyalTitans");
  Drops = require("../plugins/npcs/NpcDrops.plugin");
  Drops.__internals.loadDrops();
  PM.createApi("TitanPrimaryWatch").onCustomEvent("npc-drops:extra-rolls", (request) => asked.push(request.rolls));
});
after(() => PM.emitServerShutdown({}));

let next = 9900;
function player(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("primary" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

function encounter(t, players) {
  const session = {
    area: { isDestroyed: () => false, add() {}, remove() {}, getPlayers: () => players },
    owner: players[0], players, branda: null, eldric: null, spawnedAt: 0, over: false, respawnAt: 0,
    claimedBy: null, corpses: [], rows: new Set(), minions: new Set(), staticLocs: [], tileLocs: new Map(), pendingRows: [],
  };
  Area.spawnEncounter(session);
  for (const npc of [session.branda, session.eldric]) {
    const queue = core.World.getAddNPCQueue();
    if (queue.includes(npc)) queue.splice(queue.indexOf(npc), 1);
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
  }
  for (const p of players) p.setLocation(session.branda.getLocation().clone());
  return session;
}

function die(session, npc, killer) {
  const at = npc.getLocation();
  PM.emitNpcDeath({ killer, damagers: session.players, npc, npcId: npc.getId(), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
}

function loot(p, corpse) {
  const actions = (corpse.getCurrentDefinition?.(p) ?? corpse.getDefinition()).getActions();
  const clickType = actions.indexOf("Loot") + 1;
  assert.ok(clickType > 0, `the corpse has Loot: ${JSON.stringify(actions)}`);
  assert.equal(PM.emitNpcInteraction({ player: p, npc: corpse, npcId: corpse.getId(), clickType, handled: false }), true);
  for (let tick = 0; tick < 8; tick++) core.TaskManager.process();
}

/** One claim of `titan`'s corpse; the extra primary rolls it asked NpcDrops for. */
function extraRollsOf(t, titan) {
  t.mock.method(Math, "random", () => 0.99); // no Bran, no clue
  const p = player(t);
  const session = encounter(t, [p]);
  die(session, session.branda, p);
  die(session, session.eldric, p);
  asked.length = 0;
  loot(p, titan === "branda" ? session.branda : session.eldric);
  return [...asked];
}

for (const [titan, id] of [["branda", () => Shared.BRANDA_ID], ["eldric", () => Shared.ELDRIC_ID]]) {
  test(`${titan}: the export's rolls=2 is the two primary rolls, so a claim asks for no extra roll`, (t) => {
    const table = Drops.__internals.tablesByNpc.get(id())[0];
    assert.equal(table.rolls, 2, "the dump carries the Wiki's rolls=2");
    assert.deepEqual(extraRollsOf(t, titan), []);
  });

  test(`${titan}: a saved table without a roll count gets two, a saved count is kept, and a claim asks for no extra roll`, (t) => {
    const table = Drops.__internals.tablesByNpc.get(id())[0];
    const copy = (rolls) => {
      const saved = JSON.parse(JSON.stringify(table));
      delete saved.rolls;
      if (rolls !== undefined) saved.rolls = rolls;
      const byId = { [titan === "branda" ? "branda_the_fire_queen" : "eldric_the_ice_king"]: saved };
      Drops.__internals.applyWikiCorrections(byId);
      return saved;
    };
    assert.equal(copy().rolls, 2, "missing: the Wiki's two rolls");
    assert.equal(copy(3).rolls, 3, "a world's own count stays");
    assert.equal(copy().pre_roll_replaces_rolls, true);
    // A whole table saved without once_per_kill on its uniques: each is tried once per kill, as on the standard table.
    const key = titan === "branda" ? "branda_the_fire_queen" : "eldric_the_ice_king";
    const uniques = (saved) => saved.entries.filter((entry) => entry.pre_roll);
    assert.ok(uniques(table).length > 0 && uniques(table).every((entry) => entry.once_per_kill === true), "the standard table's uniques are once per kill");
    const withoutFlag = () => {
      const saved = JSON.parse(JSON.stringify(table));
      delete saved.rolls;
      for (const entry of uniques(saved)) delete entry.once_per_kill;
      return saved;
    };
    const filled = withoutFlag();
    Drops.__internals.applyWikiCorrections({ [key]: filled });
    assert.ok(uniques(filled).every((entry) => entry.once_per_kill === true), "missing: once per kill");
    const own = withoutFlag();
    uniques(own)[0].once_per_kill = false;
    Drops.__internals.applyWikiCorrections({ [key]: own });
    assert.equal(uniques(own)[0].once_per_kill, false, "a value the world saved stays");
    assert.ok(uniques(own).slice(1).every((entry) => entry.once_per_kill === true));
    const rolls = table.rolls;
    delete table.rolls;
    t.after(() => { table.rolls = rolls; });
    assert.deepEqual(extraRollsOf(t, titan), [], "and no extra roll is made beside the table's own");
  });

  test(`${titan}: the table-rolls answer is the exported count`, () => {
    const request = { npcId: id(), rolls: 0 };
    PM.emitCustomEvent("npc-drops:table-rolls", request);
    assert.equal(request.rolls, 2);
  });
}

// Wiki, both titans' Pre-roll: the prayer scroll is "No longer dropped after reading the scroll".
for (const [titan, id, scroll, unlocked] of [["branda", () => Shared.BRANDA_ID, "MYSTIC_VIGOUR_PRAYER_SCROLL", "MYSTIC_VIGOUR_UNLOCKED_ATTRIBUTE"],
  ["eldric", () => Shared.ELDRIC_ID, "DEADEYE_PRAYER_SCROLL", "DEADEYE_UNLOCKED_ATTRIBUTE"]]) {
  test(`${titan}: the prayer scroll drops until it is read, for each claimant on their own`, (t) => {
    const scrollId = core.ItemIdentifiers[scroll];
    const row = Drops.__internals.tablesByNpc.get(id())[0].entries.find((entry) => entry.item_id === scrollId);
    const outOf = row.out_of;
    row.out_of = 1; // every pre-roll that is made hits
    t.after(() => { row.out_of = outOf; });
    t.mock.method(Math, "random", () => 0.4); // each has half the damage, so half the scroll's chance
    const read = player(t), unread = player(t);
    read.setAttribute(core.PrayerHandler[unlocked], true);
    unread.getInventory().adds(scrollId, 1);
    const session = encounter(t, [read, unread]);
    die(session, session.branda, read);
    die(session, session.eldric, read);
    for (const npc of [session.branda, session.eldric]) {
      npc.setAttribute(Shared.DAMAGE_DEALT_ATTRIBUTE, Object.fromEntries([read, unread].map((p) => [p.getUsername(), 300])));
    }
    for (const p of [read, unread]) loot(p, session[titan]);
    assert.equal(read.getInventory().getAmount(scrollId), 0, "read: no other one");
    assert.equal(unread.getInventory().getAmount(scrollId), 2, "carried, not read: another one");
  });
}

// A seeded, statistical check that the own roll really repeats the table: without it every assertion above would still
// pass if rollTable ignored `rolls`. The claim's own roll is `npc-drops:roll-table` with this filter (ownRoll()).
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

for (const [titan, id] of [["branda", () => Shared.BRANDA_ID], ["eldric", () => Shared.ELDRIC_ID]]) {
  test(`${titan}: the own roll makes two main-table rolls (a common row's rate is twice its single-roll rate)`, (t) => {
    const table = Drops.__internals.tablesByNpc.get(id())[0];
    // The most common plain main row: not a pre-roll, an independent roll, a shared-table access or an empty slot.
    const row = table.entries.filter((e) => Number.isInteger(e.item_id) && !e.always && !e.pre_roll && !e.separate_roll && !e.shared_table && !e.nothing)
      .sort((a, b) => b.weight / b.out_of - a.weight / a.out_of)[0];
    const trials = 40000;
    const rate = (rolls) => {
      const saved = table.rolls;
      if (rolls === 1) delete table.rolls; else table.rolls = rolls;
      t.mock.method(Math, "random", seeded(7 + rolls));
      let hits = 0;
      for (let i = 0; i < trials; i++) {
        const request = { npcId: id(), drops: [], entryFilter: (entry) => entry.item_id !== 30622 };
        PM.emitCustomEvent("npc-drops:roll-table", request);
        hits += request.drops.filter((drop) => drop.itemId === row.item_id).length;
      }
      table.rolls = saved;
      t.mock.reset();
      return hits / trials;
    };
    const single = rate(1), double = rate(2);
    const p = row.weight / table.main_max_roll;
    assert.ok(Math.abs(single - p) < Math.max(0.01, p * 0.1), `single roll ${single} vs ${p}`);
    assert.ok(Math.abs(double / single - 2) < 0.2, `two rolls ${double} vs one ${single}`);
  });
}


// Wiki, both titans' Pre-roll: "If no unique item is received, then two standard drops are rolled instead."
for (const [titan, id, unique] of [["branda", () => Shared.BRANDA_ID, "Fire element staff crown"], ["eldric", () => Shared.ELDRIC_ID, "Ice element staff crown"]]) {
  test(`${titan}: a unique takes the place of both standard drops`, (t) => {
    const row = Drops.__internals.tablesByNpc.get(id())[0].entries.find((entry) => entry.name === unique);
    const outOf = row.out_of;
    t.after(() => { row.out_of = outOf; });
    const claimed = () => {
      const p = player(t), session = encounter(t, [p]);
      die(session, session.branda, p);
      die(session, session.eldric, p);
      session[titan].setAttribute(Shared.DAMAGE_DEALT_ATTRIBUTE, { [p.getUsername()]: 600 });
      loot(p, session[titan]);
      return p.getInventory().getValidItems().map((item) => item.getId());
    };
    t.mock.method(Math, "random", () => 0.5); // no pre-roll, clue or Bran; a row of the main table every time
    assert.ok(claimed().length > 0 && !claimed().includes(row.item_id), "no unique: standard drops");
    row.out_of = 1;
    assert.deepEqual(claimed(), [row.item_id], "the unique alone");
  });
}

// Wiki, Royal Titans (Rewards): unique rates scale with the whole-percent share of the damage: the staff crown is 1/75 at
// 100% and 1/150 at 50%. Below 1% it gives no unique rate; ours is the plain share.
for (const [titan, id] of [["branda", () => Shared.BRANDA_ID], ["eldric", () => Shared.ELDRIC_ID]]) {
  test(`${titan}: a unique's chance follows the share of the damage`, (t) => {
    const uniques = Drops.__internals.tablesByNpc.get(id())[0].entries.filter((entry) => entry.pre_roll);
    assert.equal(uniques.length, 3);
    const outOf = uniques.map((row) => row.out_of);
    const restore = () => uniques.forEach((row, index) => { row.out_of = outOf[index]; });
    t.after(restore);
    const p = player(t), session = encounter(t, [p]);
    const trials = 4000;
    // Each unique alone, its roll always hitting: how often it comes is the share itself.
    const chance = (row, mine, total) => {
      uniques.forEach((other) => { other.out_of = other === row ? 1 : 1e12; });
      session[titan].setAttribute(Shared.DAMAGE_DEALT_ATTRIBUTE, { [p.getUsername()]: mine, partner: total - mine });
      assert.equal(Corpse._test.uniqueShareOf(session, p), mine >= 12 ? Math.floor(mine * 100 / total) / 100 : mine / total);
      t.mock.method(Math, "random", seeded(11));
      let hits = 0;
      for (let i = 0; i < trials; i++) hits += Corpse._test.ownRoll(p, session[titan], id()).some((drop) => drop.itemId === row.item_id) ? 1 : 0;
      t.mock.reset();
      return hits / trials;
    };
    for (const row of uniques) {
      assert.equal(chance(row, 1200, 1200), 1, `${row.name}: alone, the full rate`);
      for (const [mine, share] of [[600, 0.5], [12, 0.01], [23, 0.01], [6, 0.005]]) {
        const got = chance(row, mine, 1200);
        assert.ok(Math.abs(got - share) < 4 * Math.sqrt(share * (1 - share) / trials), `${row.name}: ${mine} of 1200 gives ${got}, not ${share}`);
      }
      assert.equal(chance(row, 0, 1200), 0, `${row.name}: no damage, no unique`);
    }
  });
}
