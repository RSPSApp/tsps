// Run after `yarn build`: node --test tests/boss-loot-after-leaving.test.cjs
// A player who leaves a boss's private room alive before its loot falls finds the loot outside, where the room's way out
// leads (docs/npc-drops.md, "Leaving a private room"). Every plugin is loaded, the ways out are clicked or cast and the
// world ticks. Supplied, not played: the accounts, the ways in, each boss's last phase and the last hits.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const FALADOR = [2957, 3214], WHIP = 4151, BRIMSTONE_KEY = 23083;
/** Longer than any of the deaths, and than a hit holds a player who logs out. */
const SETTLED = 24;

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

const Muspah = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
const giantLair = (index) => (v) => {
  const { lairs } = require("../plugins/bosses/giantlairs/Common.GiantLairs");
  require("../plugins/bosses/giantlairs/Lair.GiantLairs").enter(v.player, lairs[index], false);
  v.ticks(8);
};
/** Each room, ready for its boss's last hit; `outside` is where its way out leads. */
const ROOMS = {
  "the Phantom Muspah": { at: [2909, 10317], outside: [2909, 10317, 0], enter(v) {
    Muspah.enter(v.player);
    v.until(() => Muspah.sessionOf(v.player)?.fight, 30, "the Muspah appears");
    v.session = Muspah.sessionOf(v.player);
    v.session.fight.shieldDone = true;
    v.ticks(3);
  } },
  Vorkath: { at: [2272, 4052], outside: [2272, 4052, 0], enter(v) {
    v.player.moveTo(new v.core.Location(2272, 4054, 0));
    v.ticks(3);
    require("../plugins/bosses/vorkath/Wake.Vorkath").pokeVorkath({ player: v.player, npc: strongest(v) });
    v.ticks(10); // Awake, and before her first attack: her fireball kills now and then.
  } },
  Skotizo: { at: [1665, 10048], outside: [1662, 10049, 0], enter(v) {
    require("../plugins/bosses/skotizo/Lair.Skotizo").arrive(v.player);
    v.ticks(8);
  } },
  Obor: { at: [3095, 9833], outside: [3095, 9833, 0], enter: giantLair(0) },
  Bryophyta: { at: [3174, 9900], outside: [3174, 9900, 0], enter: giantLair(1) },
  "the Grotesque Guardians": { at: [3426, 3540], outside: [3426, 3541, 2], enter(v) {
    const Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");
    Roof.goUp(v.player);
    v.ticks(12);
    const roof = Roof.roofOf(v.player);
    roof.standGuardians();
    roof.start(require("../plugins/bosses/data/grotesque-guardians.json").bell.quick);
    v.ticks(20);
    roof.fight.dawnDied();
    roof.fight.enraging = null;
    roof.fight.changeForm(roof.dusk, "duskPhase4");
    roof.fight.shelter();
    v.player.getEquipment().set(v.core.Equipment.WEAPON_SLOT, new v.core.Item(21742, 1)); // A granite hammer.
    v.boss = roof.dusk;
  } },
};

/** The room's NPC with the most hitpoints. */
function strongest(v) {
  const room = v.player.getPrivateArea();
  return [...v.core.World.getNpcs()].filter((npc) => npc?.getPrivateArea() === room)
    .reduce((best, npc) => (npc.getHitpoints() > best.getHitpoints() ? npc : best));
}

async function visit(t, { at, enter }) {
  const v = await bossVisit(t, { at, quests: { all: "complete" } });
  enter(v);
  v.room = v.player.getPrivateArea();
  v.boss ??= strongest(v);
  v.rolls = 0;
  v.PM.createApi(`LootAfterLeaving-${v.username}`).onCustomEvent("npc-drops:add", (event) => {
    if (event.player !== v.player) return;
    v.rolls++;
    // Whatever the tables gave, this is among it.
    event.drops.push({ itemId: WHIP, amount: 1 });
  });
  const lastHit = (mobile, damage) => mobile.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(damage, v.core.HitMask.RED)]);
  v.killBoss = () => {
    v.boss.getCombat().addDamage(v.player, Math.max(1, v.boss.getHitpoints() - 1));
    lastHit(v.boss, v.boss.getHitpoints());
  };
  v.die = () => {
    v.survives = false;
    v.player.setHitpoints(99);
    lastHit(v.player, 99);
  };
  v.whips = () => [...v.core.World.getItems()].filter((item) => item.getItem().getId() === WHIP
    && item.getOwner() === v.player.getUsername() && !item.isPendingRemoval());
  v.waiting = () => (v.player.getAttribute("inventory:window-items") ?? []).filter(({ id }) => id === WHIP).length;
  return v;
}

function teleport(v) {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  TeleportHandler.teleport(v.player, new v.core.Location(...FALADOR, 0), TeleportType.NORMAL, false);
}

/** One pile in the open world on the tile outside, with its owner's time to run. */
function assertOutside(v, outside, what) {
  assert.ok(v.room.isDestroyed() && v.player.getPrivateArea() !== v.room, `${what}: the room is gone`);
  assert.equal(v.rolls, 1, `${what}: one roll`);
  const whips = v.whips();
  assert.equal(whips.length, 1, `${what}: the loot, once`);
  assert.ok(whips[0].getPrivateArea() === null, `${what}: in the open world`);
  assert.ok(whips[0].getPosition().equals(new v.core.Location(...outside)), `${what}: at ${whips[0].getPosition()}`);
  assert.equal(whips[0].getState(), 0, `${what}: its owner's to see`);
  assert.equal(v.waiting(), 0, `${what}: none waits as well`);
}

for (const [name, room] of Object.entries(ROOMS)) {
  test(`${name}: the loot of a player who teleports out first lies outside`, async (t) => {
    const v = await visit(t, room);
    v.killBoss();
    v.tick();
    teleport(v);
    v.until(() => v.player.getPrivateArea() !== v.room, 5, "gone");
    assert.equal(v.rolls, 0, "before the loot");
    v.ticks(SETTLED);
    assertOutside(v, room.outside, "a teleport");
  });

  test(`${name}: the loot of a player who dies with it does not come outside`, async (t) => {
    const v = await visit(t, room);
    v.die();
    v.killBoss();
    v.ticks(SETTLED);
    assert.ok(v.room.isDestroyed());
    assert.equal(v.whips().length, 0);
    assert.equal(v.waiting(), 0);
  });
}

// The crevice's fade takes some ticks, so the loot falls before and after they are out, and at most 5 ticks before.
for (const option of ["Escape", "Quick-escape"]) test(`the Phantom Muspah: ${option} on any tick`, async (t) => {
  const room = ROOMS["the Phantom Muspah"];
  for (let ticks = 1; ticks <= 6; ticks++) {
    const v = await visit(t, room);
    v.killBoss();
    v.ticks(ticks);
    const { escape } = v.session;
    v.stand(escape.getLocation().clone().add(-1, 0));
    v.input(() => v.clickObject(escape.getId(), escape.getLocation(), option));
    v.ticks(SETTLED);
    // A spike's knock-back can take the click: then they are still in there, with the loot.
    if (v.player.getPrivateArea() === v.room) continue;
    assertOutside(v, room.outside, `${ticks} ticks after the last hit`);
  }
});

test("the Phantom Muspah: a player who logs out in those ticks has the loot at the next login", async (t) => {
  for (const ticks of [1, 4, 7, 9]) {
    const v = await visit(t, ROOMS["the Phantom Muspah"]);
    v.killBoss();
    v.ticks(ticks);
    v.player.requestLogout();
    v.ticks(SETTLED);
    assert.equal(v.player.isRegistered(), false, `${ticks} ticks after it: gone`);
    assert.equal(v.rolls, 1, `${ticks} ticks after it: one roll`);
    assert.equal(v.waiting(), 1, `${ticks} ticks after it`);
    assert.equal(v.whips().length, 0, "none of it lies anywhere as well");
  }
});

/** Every kill counts for a Konar task and has her key, as Raging Echoes' Slayer Master relic lets it. */
function everyKillHasAKey(t, v) {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const api = v.PM.createApi(`LootAfterLeavingKey-${v.username}`);
  const on = (name, run) => api.onCustomEvent(name, (event) => { if (event.player === v.player) run(event); });
  on("slayer:always-on-task", (event) => { event.onTask = true; });
  // The key's roll is taken between these two: it always comes up.
  on("slayer:target-eligible", () => { if (v.boss.getHitpoints() <= 0) Math.random = () => 0; });
  on("slayer:keys-anywhere", (event) => { Math.random = random; event.masters.push(8); });
}
const piles = (v, id) => [...v.core.World.getItems()].filter((item) => item.getItem().getId() === id
  && item.getOwner() === v.player.getUsername() && !item.isPendingRemoval());
const placeOf = (pile) => `${pile.getPrivateArea() === null ? "open world" : "a room"} ${pile.getPosition().toString()}`;

// The Muspah is no Slayer monster.
for (const [name, room] of Object.entries(ROOMS).filter(([boss]) => boss !== "the Phantom Muspah")) {
  test(`${name}: a Slayer key lies with the kill's loot, for a player who stays, leaves or dies`, async (t) => {
    for (const leaving of ["stays", 1, 2, "dies"]) {
      const v = await visit(t, room);
      everyKillHasAKey(t, v);
      if (leaving === "dies") v.die();
      v.killBoss();
      if (Number.isInteger(leaving)) {
        v.ticks(leaving);
        teleport(v);
      }
      let keyFell = false;
      for (let tick = 0; tick < SETTLED; tick++) {
        v.tick();
        keyFell ||= piles(v, BRIMSTONE_KEY).length > 0;
        if (keyFell) assert.equal(v.rolls, 1, `${leaving}: no key before the loot`);
      }
      const keys = piles(v, BRIMSTONE_KEY).map(placeOf);
      assert.deepEqual(keys, v.whips().map(placeOf), `${leaving}: where the loot is`);
      assert.equal(keys.length, leaving === "dies" ? 0 : 1, `${leaving}`);
      if (Number.isInteger(leaving)) assertOutside(v, room.outside, `${leaving} ticks after the last hit`);
    }
  });
}

/** On the roof with Dusk (Echo), through the Echo's own Yes, in a league; their next Echo kill gives the Lithic sceptre for sure. */
async function echoVisit(t) {
  const { GameConstants } = require("../dist/game/GameConstants");
  const Common = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
  const Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");
  const profile = GameConstants.WORLD_PROFILE;
  GameConstants.setWorldProfile("league");
  t.after(() => GameConstants.setWorldProfile(profile));
  const v = await visit(t, { at: [3426, 3540, 2], enter(visiting) {
    const { player, core } = visiting;
    player.setProfile("league");
    player.setAttribute("league:type", 6);
    player.setAttribute("league:areas", [...require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks").areas.keys()]);
    player.setAttribute(Common.UNLOCKED_ATTRIBUTE, true);
    player.setAttribute("echo-boss:loot", { version: 1, kills: { "grotesque-guardians": 49 }, received: {} });
    player.getInventory().add(new core.Item(core.ItemIdentifiers.MORYTANIA_ECHO_ORB, 1));
    visiting.PM.emitCustomEvent("echo-boss:start", { player, boss: "grotesque-guardians", handled: false });
    visiting.until(() => Roof.roofOf(player)?.dusk, 10, "Dusk (Echo) waits on the roof");
    visiting.ticks(2);
    visiting.boss = Roof.roofOf(player).dusk;
    // The Guardians' own table, beside the Echo's equipment.
    visiting.PM.createApi(`LootAfterLeavingEcho-${visiting.username}`).onCustomEvent("npc-drops:roll", (event) => {
      if (event.player === player && !event.echo) event.drops.push({ itemId: WHIP, amount: 1 });
    });
  } });
  v.escape = () => v.input(() => Roof.escape({ player: v.player, objectId: Common.ids.locs.exit }));
  v.sceptre = v.core.CacheDefinitions.getObjId("lithic_sceptre_uncharged");
  v.kills = () => v.player.getAttribute("echo-boss:loot").kills["grotesque-guardians"];
  v.killBoss();
  return v;
}

test("the Echo Guardians: a player who leaves as Dusk (Echo) dies has the kill and all its loot, outside", async (t) => {
  for (const way of ["teleport", "escape"]) for (const ticks of [1, 2, 3]) {
    const what = `${way}, ${ticks} ticks after the last hit`;
    const v = await echoVisit(t);
    v.ticks(ticks);
    if (way === "teleport") teleport(v);
    else v.escape();
    v.until(() => v.player.getPrivateArea() !== v.room, 6, what);
    v.ticks(SETTLED);
    assert.equal(v.kills(), 50, what);
    for (const id of [v.sceptre, WHIP]) assert.deepEqual(piles(v, id).map(placeOf), ["open world [3426, 3541, 2]"], `${what}: ${id}`);
  }
});

test("the Echo Guardians: a player who logs out as Dusk (Echo) dies has the loot at the next login", async (t) => {
  for (const ticks of [1, 3, 5]) {
    const v = await echoVisit(t);
    v.ticks(ticks);
    v.player.requestLogout();
    v.until(() => !v.player.isRegistered(), SETTLED, "gone");
    assert.equal(v.kills(), 50);
    const waiting = v.player.getAttribute("inventory:window-items").map(({ id }) => id);
    for (const id of [v.sceptre, WHIP]) {
      assert.equal(waiting.filter((kept) => kept === id).length, 1, `${ticks} ticks after the last hit: ${id} waits`);
      assert.equal(piles(v, id).length, 0, "none of it lies anywhere as well");
    }
  }
});

test("the Echo Guardians: a player who stays has the loot on the roof, one who dies with Dusk (Echo) has none", async (t) => {
  const v = await echoVisit(t);
  v.ticks(12);
  assert.equal(v.kills(), 50);
  for (const id of [v.sceptre, WHIP]) assert.ok(piles(v, id).length === 1 && piles(v, id)[0].getPrivateArea() === v.room, `${id}`);
  const dying = await echoVisit(t);
  dying.die();
  dying.ticks(SETTLED);
  for (const id of [dying.sceptre, WHIP]) {
    assert.equal(piles(dying, id).filter((pile) => pile.getPrivateArea() === null).length, 0, `${id}`);
  }
  assert.ok(!dying.player.getAttribute("inventory:window-items")?.length);
});
