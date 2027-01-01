// Run after `yarn build`: node --test tests/raid-ways-in.test.cjs
// The ways into the Theatre of Blood, the Tombs of Amascut and the Fractured Archive: from the click on the entrance until the
// raid the player is still outside. Whoever dies there, is taken elsewhere or logs out isn't let in (plugins/world/Landing.js),
// and the death is one like any other outside. Every plugin loaded, real logins and clicks, World ticks.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
const Gravestones = require("../plugins/world/gravestones/Storage.Gravestones");
const TheatreLoot = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
const TheatreStats = require("../plugins/minigames/tob/Stats.TheatreOfBlood");
const TombsLoot = require("../plugins/minigames/toa/Loot.TombsOfAmascut");

const parties = (folder, name) => require(`../plugins/minigames/${folder}/Parties.${name}`);
const raids = (folder, name) => require(`../plugins/minigames/${folder}/RaidState.${name}`);
const VARROCK = [3213, 3424, 0];
const ECTOPHIAL = 4251;
/** Whip, godsword, chestplate, tassets and fury: two more than a death keeps. */
const ITEMS = [4151, 11802, 11832, 11834, 6585];
/** Ticks from the killing blow until the player is up again, with some to spare. */
const DEATH = 12;
let next = 0;

/** The three raids. `door`: the entrance's tile; `fade`: ticks it holds them outside; `ready`: what skips its warnings; `fadeOf`: whether they are in it. */
const RAIDS = {
  "Theatre of Blood": {
    door: [3678, 3216, 0], fade: 1, asks: true,
    ready: { "tob:death-warning": true, "tob:no-crystal-prompt": true },
    Parties: parties("tob", "TheatreOfBlood"), State: raids("tob", "TheatreOfBlood"),
    create: (Parties, player) => Parties.create(player),
  },
  "Tombs of Amascut": {
    door: [3357, 9112, 0], fade: 3,
    ready: { "toa:entry-warned": 1 },
    Parties: parties("toa", "TombsOfAmascut"), State: raids("toa", "TombsOfAmascut"),
    create: (Parties, player) => Parties.createParty(player),
    partyOf: (Parties, player) => Parties.currentParty(player),
    fadeOf: (run, player) => run.players.includes(player) && run.member(player).roomKey !== null,
  },
  "Fractured Archive": {
    door: [4123, 5562, 0], fade: 3,
    ready: { "fractured-archive:skip-entry-warning": true },
    Parties: parties("tfa", "FracturedArchive"), State: raids("tfa", "FracturedArchive"),
    create: (Parties, player) => Parties.create(player),
    fadeOf: (run, player) => run.players.includes(player) && player.getMovementQueue().isMovementBlocked(),
  },
};

before(async () => {
  await cox.start();
  for (const { door } of Object.values(RAIDS)) cox.core.RegionManager.loadMapFiles(door[0], door[1], true);
  cox.core.RegionManager.loadMapFiles(VARROCK[0], VARROCK[1], true);
});

const place = (at) => new cox.core.Location(...at);
const kept = ({ player }) => ITEMS.filter((id) => player.getInventory().getAmount(id) > 0).length;
const raidOf = (raid, { player }) => raid.State.raidOf(player) ?? null;
const partyOf = (raid, { player }) => (raid.partyOf?.(raid.Parties, player) ?? raid.Parties.partyOf?.(player)) ?? null;
const inside = (raid, client, run) => client.player.getArea?.() === run.area;

function door(raid) {
  const object = MapObjects.getObjectsAt(place(raid.door), null).find((found) => cox.core.ObjectDefinition.forId(found.getId())?.getInteractions?.()?.includes("Enter"));
  return { object, beside: cox.beside({ map: null }, object) };
}

const optionsOf = (object) => cox.core.ObjectDefinition.forId(object.getId()).getInteractions().filter(Boolean);
/** The object called `name` within three tiles of `at`. */
function nearby(at, area, name) {
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) {
    const found = MapObjects.getObjectsAt(place(at).transform(x, y), area).find((object) => cox.core.ObjectDefinition.forId(object.getId())?.getName() === name);
    if (found) return found;
  }
  return null;
}

/** Someone at the entrance, with five items, who has seen its warnings. */
async function visitor(t, raid) {
  const client = cox.login(`raidway${next++}`);
  await new Promise(setImmediate); // a new account's character designer opens after the login
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("account:onboarded", true); // Death has met them: a grave, not his office
  for (const [attribute, value] of Object.entries(raid.ready)) player.setAttribute(attribute, value);
  const skills = player.getSkillManager();
  for (const skill of cox.core.Skill.values()) skills.setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.getInventory().resetItems();
  for (const id of ITEMS) cox.give(client, id);
  cox.place(client, door(raid).beside);
  t.after(() => { if (World.getPlayerByName(client.name)) { player.getForcedLogoutTimer().start(0); client.socket.close(); } cox.ticks(DEATH); });
  return client;
}

/** A party of `size` at the entrance, the first of them leading it. */
async function party(t, raid, size) {
  const clients = [];
  for (let i = 0; i < size; i++) clients.push(await visitor(t, raid));
  const made = raid.create(raid.Parties, clients[0].player) ?? partyOf(raid, clients[0]);
  for (const { player } of clients.slice(1)) {
    if (made.addPlayer) made.addPlayer(player);
    else {
      made.apply(player);
      made.accept(player);
    }
  }
  for (const client of clients) assert.equal(partyOf(raid, client) === made, true);
  return { made, clients };
}

/** The click on the entrance, and the yes that begins the Theatre, until they are on their way in. */
async function enter(raid, client) {
  const asked = raid.asks && !partyOf(raid, client).raid;
  await cox.clickObject(client, door(raid).object, "Enter");
  for (let i = 0; i < 4 && !(asked ? client.player.getDialogueManager().isActive() : onTheWay(raid, client)); i++) cox.ticks(1);
  if (asked) {
    await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
    cox.ticks(1);
  }
  assert.equal(onTheWay(raid, client), true, "on the way in");
  return raidOf(raid, client);
}

/** Let into the fade, and not in the raid yet. */
function onTheWay(raid, client) {
  const run = raidOf(raid, client);
  if (!run || inside(raid, client, run)) return false;
  if (run.entering) return run.entering.has(client.player);
  return raid.fadeOf(run, client.player);
}

function wasLetIn(raid, run, client, ticks = DEATH) {
  let seen = false;
  for (let i = 0; i < ticks; i++) {
    cox.ticks(1);
    seen ||= inside(raid, client, run);
  }
  return seen;
}

/** They died at `at`, outside: a grave there, three items kept, up again somewhere else, and out of the party with its lobby. */
function assertFellOutside(raid, client, at, message) {
  const { player } = client;
  assert.ok(player.getHitpoints() > 0, `${message}: up again`);
  assert.equal(kept(client), 3, `${message}: three items kept`);
  const { x, y, z } = Gravestones.grave(player).deathCoord;
  assert.deepEqual([x, y, z], at, `${message}: the grave stands where they fell`);
  assertOut(raid, client, message);
}

function assertOut(raid, client, message) {
  assert.equal(raidOf(raid, client) === null, true, `${message}: in no raid`);
  assert.equal(partyOf(raid, client) === null, true, `${message}: in no party`);
  assert.equal(client.player.getMovementQueue().isMovementBlocked(), false, `${message}: free to walk`);
}

const died = ({ player }) => player.setHitpoints(0);
const wentToVarrock = {
  moved: ({ player }) => player.moveTo(place(VARROCK)),
  teleported: ({ player }) => TeleportHandler.teleport(player, place(VARROCK), TeleportType.NORMAL, false),
};

for (const [name, raid] of Object.entries(RAIDS)) {
  /** Between which ticks of the way in something can happen. */
  const waits = Array.from({ length: raid.fade }, (_, i) => i);

  test(`${name}: dying on the way in is a death outside, and a raid with nobody in it ends`, async (t) => {
    for (const wait of waits) {
      const { made, clients: [leader] } = await party(t, raid, 1);
      const run = await enter(raid, leader);
      cox.ticks(wait);
      const at = cox.at(leader);
      died(leader);
      assert.equal(wasLetIn(raid, run, leader), false, `after ${wait}: never inside`);
      assertFellOutside(raid, leader, at, `after ${wait}`);
      assert.equal(run.over, true, "the raid is over");
      assert.equal(made.raid ?? null, null);
    }
  });

  test(`${name}: a member who dies on the way to the others stays out, and the others play on`, async (t) => {
    for (const wait of waits) {
      const { made, clients: [leader, member] } = await party(t, raid, 2);
      const run = await enter(raid, leader);
      assert.equal(wasLetIn(raid, run, leader, raid.fade), true);
      assert.equal(await enter(raid, member) === run, true, "the same raid");
      cox.ticks(wait);
      const at = cox.at(member);
      died(member);
      assert.equal(wasLetIn(raid, run, member), false, `after ${wait}: never inside`);
      assertFellOutside(raid, member, at, `after ${wait}`);
      assert.equal(run.over, false);
      assert.equal(run.players.length, 1);
      assert.equal(inside(raid, leader, run) && raidOf(raid, leader) === run && partyOf(raid, leader) === made, true, "the leader is still in it");
    }
  });

  test(`${name}: whoever is taken elsewhere on the way in stays there`, async (t) => {
    for (const [how, take] of Object.entries(wentToVarrock)) {
      for (const wait of waits) {
        const { clients: [leader] } = await party(t, raid, 1);
        const run = await enter(raid, leader);
        cox.ticks(wait);
        take(leader);
        const message = `${how} after ${wait}`;
        assert.equal(wasLetIn(raid, run, leader), false, `${message}: never inside`);
        assert.deepEqual(cox.at(leader), VARROCK, message);
        assertOut(raid, leader, message);
        assert.equal(kept(leader), ITEMS.length);
        assert.equal(run.over, true, message);
      }
    }
  });

  test(`${name}: an Ectophial emptied with the click takes them away, or stays full`, async (t) => {
    const { clients: [leader] } = await party(t, raid, 1);
    leader.player.setAttribute("quest.ghosts_ahoy.stage", 8);
    cox.give(leader, ECTOPHIAL);
    const run = await enter(raid, leader);
    await leader.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: ECTOPHIAL, slot: leader.player.getInventory().getSlotForItemId(ECTOPHIAL), option: "Empty" }]);
    const letIn = wasLetIn(raid, run, leader, 16);
    assert.equal(inside(raid, leader, run), letIn, "in the raid for good, or never in it");
    assert.equal(cox.amount(leader, ECTOPHIAL) > 0, true);
    if (!letIn) assertOut(raid, leader, "poured");
  });

  test(`${name}: clicking the entrance again on the way in changes nothing`, async (t) => {
    const { clients: [leader] } = await party(t, raid, 1);
    const run = await enter(raid, leader);
    leader.lines.length = 0;
    await cox.clickObject(leader, door(raid).object, "Enter");
    assert.equal(wasLetIn(raid, run, leader), true);
    assert.equal(leader.lines.filter((line) => /^You enter/.test(line)).length, 0, "not twice on the way");
    assert.equal(inside(raid, leader, run) && !leader.player.getMovementQueue().isMovementBlocked(), true);
    // The second click doesn't take a dead player in either.
    const { clients: [other] } = await party(t, raid, 1);
    const second = await enter(raid, other);
    await cox.clickObject(other, door(raid).object, "Enter");
    const at = cox.at(other);
    died(other);
    assert.equal(wasLetIn(raid, second, other), false);
    assertFellOutside(raid, other, at, "clicked twice");
  });

  // The Theatre holds them for a single tick, and a logout is handled after its landing: they were in.
  if (raid.fade > 1) test(`${name}: a logout on the way in ends their part in the raid`, async (t) => {
    const { clients: [leader, member] } = await party(t, raid, 2);
    const run = await enter(raid, leader);
    wasLetIn(raid, run, leader, raid.fade);
    await enter(raid, member);
    member.player.getForcedLogoutTimer().start(0);
    member.socket.close();
    cox.until(() => !World.getPlayerByName(member.name));
    assert.equal(run.players.length, 1);
    const back = cox.login(member.name);
    t.after(() => { if (World.getPlayerByName(back.name)) back.socket.close(); cox.ticks(DEATH); });
    assert.equal(wasLetIn(raid, run, back), false);
    assertOut(raid, back, "back");
    assert.equal(kept(back), ITEMS.length);
  });
}

test("Theatre of Blood: only a raid somebody got into counts as an attempt, and ends their claim on the last one's loot", async (t) => {
  const raid = RAIDS["Theatre of Blood"];
  for (const dies of [true, false]) {
    const { clients: [leader] } = await party(t, raid, 1);
    const { player } = leader;
    TheatreLoot.setLoot(player, [{ id: ITEMS[0], amount: 1 }]);
    await enter(raid, leader);
    if (dies) died(leader);
    cox.ticks(DEATH);
    assert.equal(TheatreLoot.lootOf(player).length, dies ? 1 : 0);
    assert.equal(TheatreStats.statsOf(player, "normal").attempts, dies ? 0 : 1);
  }
});

test("Tombs of Amascut: the last raid's loot goes when they get in, and stays theirs if they don't", async (t) => {
  const raid = RAIDS["Tombs of Amascut"];
  for (const dies of [true, false]) {
    const { clients: [leader] } = await party(t, raid, 1);
    const { player } = leader;
    TombsLoot.setLoot(player, [{ id: ITEMS[0], amount: 1 }]);
    player.__toaWarnedOfRewards = true;
    await enter(raid, leader);
    if (dies) died(leader);
    cox.ticks(DEATH);
    assert.equal(TombsLoot.hasRewards(player), dies);
  }
});

test("Tombs of Amascut: who teleports to their house in a fade sees its whole loading screen, as from the lobby", async (t) => {
  const raid = RAIDS["Tombs of Amascut"];
  const LAYER = (161 << 16) | 1, LOADING = 71, FADE = 174, TABLET = 8013, PATH_DOOR = [3541, 5155, 0], NEXUS = [3544, 5154, 0];
  const { createDefaultHouseSave } = require("../plugins/skills/construction/Instance.Construction");
  const spell = cox.core.CacheDefinitions.getSpellByName("Teleport to House").widgetId;
  const trips = {
    spell: (client) => client.connection.dispatch([{ type: "widget_action", widgetId: spell, groupId: spell >>> 16, childId: spell & 0xffff, slot: -1, buttonNum: 1 }]),
    tablet: (client) => client.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: TABLET, slot: client.player.getInventory().getSlotForItemId(TABLET), option: "Inside" }]),
  };
  for (const [name, go] of Object.entries(trips)) {
    /** The ticks for which the loading screen is up on a trip begun once `first` has been done, given the client. */
    const loading = async (first) => {
      const { clients: [leader] } = await party(t, raid, 1);
      leader.player.setAttribute("construction:house", createDefaultHouseSave());
      leader.player.setSpellbook(cox.core.MagicSpellbook.NORMAL);
      for (const id of [563, 556, 557, TABLET]) cox.give(leader, id);
      const layer = () => leader.player.getPacketSender().getSubInterfaceAt(LAYER)?.groupId ?? null;
      await first(leader, layer);
      await go(leader);
      let ticks = 0;
      for (let i = 0; i < DEATH; i++) {
        cox.ticks(1);
        if (layer() === LOADING) ticks++;
      }
      assert.equal(layer(), null, `${name}: nothing stays over the screen`);
      assertOut(raid, leader, name);
      return ticks;
    };
    const plain = await loading(() => {});
    assert.equal(plain > 0, true, name);
    assert.equal(await loading((leader) => enter(raid, leader)), plain, `${name}, with the click on the entrance`);
    assert.equal(await loading(async (leader) => { await enter(raid, leader); cox.ticks(1); }), plain, `${name}, a tick after it`);
    // From the raid: the quick way through one of the Nexus' doors, with the trip begun as the screen goes black or up to two ticks later.
    for (const later of [0, 1, 2]) assert.equal(await loading(async (leader, layer) => {
      const run = await enter(raid, leader);
      cox.until(() => inside(raid, leader, run) && layer() !== FADE);
      leader.player.moveTo(place(NEXUS));
      cox.ticks(1);
      const path = nearby(PATH_DOOR, run.area, "Path of Crondis");
      await cox.clickObject(leader, path, optionsOf(path).find((option) => /quick/i.test(option)));
      cox.until(() => layer() === FADE);
      cox.ticks(later);
    }), plain, `${name}, ${later} ticks after a door's black`);
  }
});

test("Tombs of Amascut: a click too many on the way in asks nothing, and the next raid warns of waiting loot again", async (t) => {
  const raid = RAIDS["Tombs of Amascut"];
  const { clients: [leader] } = await party(t, raid, 1);
  const { player } = leader;
  const click = () => cox.clickObject(leader, door(raid).object, "Enter");
  const warnings = () => leader.lines.filter((line) => /without retrieving them/.test(line)).length;
  for (const nth of [1, 2]) {
    if (nth > 1) raid.create(raid.Parties, player);
    TombsLoot.setLoot(player, [{ id: ITEMS[0], amount: 1 }]);
    leader.lines.length = 0;
    await click();
    cox.until(() => warnings() > 0);
    assert.deepEqual([warnings(), raidOf(raid, leader) === null, TombsLoot.hasRewards(player)], [1, true, true], `raid ${nth}: warned first`);
    const run = await enter(raid, leader);
    for (let tick = 0; tick < raid.fade; tick++) {
      await click();
      cox.ticks(1);
    }
    cox.ticks(raid.fade);
    assert.deepEqual([warnings(), inside(raid, leader, run), TombsLoot.hasRewards(player)], [1, true, false], `raid ${nth}: in`);
    run.leave(player);
    cox.ticks(DEATH);
    cox.place(leader, door(raid).beside);
  }
});

test("Fractured Archive: the Guardian is begun with everyone in who is coming, and scales for them", async (t) => {
  const raid = RAIDS["Fractured Archive"];
  for (const dies of [true, false]) {
    const { clients: [leader, member, third] } = await party(t, raid, 3);
    const run = await enter(raid, leader);
    await enter(raid, member);
    cox.ticks(raid.fade);
    const begin = async () => {
      run.room.touch(leader.player);
      await leader.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
      cox.ticks(1);
      return run.room.isStarted();
    };
    await enter(raid, third);
    leader.lines.length = 0;
    assert.equal(await begin(), false);
    assert.equal(leader.lines.filter((line) => /is still on their way in/.test(line)).length, 1);
    if (dies) died(third);
    cox.ticks(raid.fade);
    assert.equal(await begin(), true);
    assert.deepEqual([run.players.length, run.room.size], dies ? [2, 2] : [3, 3]);
  }
});

test("Tombs of Amascut: a challenge begun meanwhile goes on without a member who dies on the way in", async (t) => {
  const raid = RAIDS["Tombs of Amascut"];
  const { clients: [leader, member] } = await party(t, raid, 2);
  const run = await enter(raid, leader);
  cox.ticks(DEATH);
  assert.equal(run.enterRoom(leader.player, "CRONDIS_PUZZLE"), true);
  cox.ticks(DEATH);
  await enter(raid, member);
  run.room.start();
  const at = cox.at(member);
  died(member);
  cox.ticks(raid.fade);
  assert.equal(run.players.length, 1, "off the raid's list as soon as they would have been let in");
  cox.ticks(DEATH);
  assertFellOutside(raid, member, at, "left behind");
  assert.equal(run.over, false);
  assert.equal(raidOf(raid, leader) === run && run.room.isStarted(), true, "the leader's challenge goes on");
});
