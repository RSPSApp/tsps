// Run after `yarn build`: node --test tests/wilderness-escape-death.test.cjs
// A player whom another player hit in the Wilderness, and who then left it. Wiki, Items Kept on Death (revision
// 15433911), "Player versus Player death outside the Wilderness": dying "within 30 seconds after without banking,
// healing, or logging out either to a monster or poison" is "a PvP death under 20 Wilderness"; after "more than 30
// seconds" it is "a normal PvM death".
// And one who stayed in it. Official post, Changes to Sailing & LMS Rewards Eligibility (27 May 2026): "if a player dies
// without having been in combat with another player within the last 30 seconds, their death will now be treated as a PvM
// death instead of a PvP death - even if they were attacked by another player earlier".
// Real logins, world ticks, hits, steps, teleports, food, banks and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("wilderness-escape-death");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
const Pool = require("../plugins/areas/ferox/Pool.FeroxEnclave");
const Keys = require("../plugins/items/LootKeys.plugin");
const Revenants = require("../plugins/areas/RevenantCaves.plugin")._test;
const Lairs = require("../plugins/bosses/wildernessbosses/Common.WildernessBosses");

const LUMBRIDGE = [3222, 3218, 0], EDGEVILLE = [3100, 3500, 0], KARAMJA = [2850, 2980, 0], DEEP = [3100, 3750, 0], FEROX = [3137, 3627, 0], ARENA = [3446, 4005, 0];
const LOW = [3100, 3560, 0], REVENANTS = [3240, 10170, 0]; // levels 6 and 32
const WINDOW = 50; // 30 seconds
/** Just inside the Wilderness, with the first safe tile south of it one step away; found from the map. */
let edge, outside;
let core, I;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [[3100, 3520], EDGEVILLE, LUMBRIDGE, DEEP, FEROX, ARENA, LOW, REVENANTS]) core.RegionManager.loadMapFiles(x, y, true);
  const wild = (x, y) => core.Wilderness.isInLocation(new core.Location(x, y, 0));
  for (let x = 3060; x < 3130 && !edge; x++) for (let y = 3518; y < 3530 && !edge; y++) {
    if (wild(x, y) && !wild(x, y - 1) && core.RegionManager.canMove(x, y, x, y - 1, 0, 1, 1, null)) {
      edge = [x, y, 0];
      outside = [x, y - 1, 0];
    }
  }
  assert.ok(edge, "a walkable tile at the edge of the Wilderness");
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

async function enter(t, at, { skulled = true, name = `escape${next++}`, save = null } = {}) {
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: !save, profile: "main", passwordHash: "x",
    save, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval(); // the character creator, which holds a new player's timers still
  if (!save) {
    player.getInventory().resetItems();
    player.getEquipment().resetItems();
  }
  if (skulled) {
    player.setSkullType(core.SkullType.WHITE_SKULL);
    player.setSkullTimer(5000); // nothing kept
  }
  t.after(() => { socket.close(); ticks(1); });
  return { name, socket, connection, player };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const nameOf = (id) => core.CacheDefinitions.getItem(id).name;
const floor = (name) => World.getItems().filter((entry) => entry.getOwner() === name && !entry.isPendingRemoval()).map((entry) => entry.getItem());

/** A hit of `attacker`'s that lands on the next tick. */
function hit(attacker, victim, damage) {
  const hitpoints = victim.player.getHitpoints();
  victim.player.getCombat().getHitQueue().addPendingHit(new PendingHit(attacker.player ?? attacker, victim.player,
    CombatFactory.MELEE_COMBAT, { delay: 0, damage, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  assert.equal(victim.player.getHitpoints(), Math.max(0, hitpoints - damage), "landed");
}

function goblin(at) {
  const npc = core.NPC.create(3029, new core.Location(...at));
  npc.__skipDefaultRespawn = true;
  World.getAddNPCQueue().push(npc);
  ticks(1);
  return npc;
}

/** Two players in the Wilderness, the victim with items that break, come apart or drop. */
async function fight(t, { at = edge, ...options } = {}) {
  const killer = await enter(t, at);
  const victim = await enter(t, at, options);
  for (const id of [I.FIRE_CAPE, I.INFERNAL_CAPE, I.INFERNAL_CAPE_L_, I.DHAROKS_HELM, I.ABYSSAL_WHIP]) {
    victim.player.getInventory().addItem(new core.Item(id, 1));
  }
  return { killer, victim };
}

/** What the victim still has, what lies there for the killer, and what is in the victim's grave. */
function settle({ killer, victim }) {
  ticks(9);
  const { player } = victim;
  assert.equal(player.isFinishingDeath(), false, "the death is over");
  return {
    held: [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()].map((item) => nameOf(item.getId())).sort(),
    killer: floor(killer.name).map((item) => [nameOf(item.getId()), item.getAmount()]).sort(),
    grave: (player.getAttribute("gravestones:grave")?.items ?? []).map((item) => nameOf(item.id)).sort(),
    victim: floor(victim.name).map((item) => nameOf(item.getId())).sort(),
  };
}

function die(f) {
  f.victim.player.setHitpoints(0);
  return settle(f);
}

const leave = ({ victim }, to = EDGEVILLE) => {
  victim.player.moveTo(new core.Location(...to));
  assert.equal(core.Wilderness.isIn(victim.player), false, "out of the Wilderness");
};

/** A PvP death below level 20: the breakable items break, for their repair costs to the killer. */
const PVP = {
  held: ["Fire cape (broken)", "Infernal cape (broken)", "Infernal cape (l) (broken)"],
  killer: [["Abyssal whip", 1], ["Bones", 1], ["Coins", 600000], ["Dharok's helm 0", 1]],
  grave: [], victim: [],
};
/** A PvM death: everything to the grave, but for the locked cape. The bones stay with who the server credits. */
const PVM = {
  held: ["Infernal cape (l)"], killer: [["Bones", 1]],
  grave: ["Abyssal whip", "Dharok's helm", "Fire cape", "Infernal cape"], victim: [],
};

test("the comparison: a player's kill in the Wilderness up to level 20", async (t) => {
  const f = await fight(t);
  hit(f.killer, f.victim, 99);
  assert.deepEqual(settle(f), PVP);
});

const CAUSES = {
  "poison"({ victim }) {
    victim.player.setHitpoints(1);
    assert.equal(CombatFactory.poisonEntity(victim.player, 30), true);
    for (let i = 0; i < WINDOW - 5 && victim.player.getHitpoints() > 0; i++) ticks(1);
  },
  "a monster"({ victim }) {
    const at = victim.player.getLocation();
    ticks(10);
    hit(goblin([at.getX(), at.getY(), at.getZ()]), victim, 99);
  },
};
const WAYS = {
  async "steps over the edge"(f) {
    await f.victim.connection.dispatch([{ type: "move", worldX: outside[0], worldY: outside[1], modifierFlags: 0, run: false }]);
    ticks(2);
    const at = f.victim.player.getLocation();
    assert.deepEqual([at.getX(), at.getY()], outside.slice(0, 2));
  },
  async "teleports out"({ victim }) {
    TeleportHandler.teleport(victim.player, new core.Location(...LUMBRIDGE), TeleportType.NORMAL, false);
    ticks(5);
  },
};
for (const [cause, kill] of Object.entries(CAUSES)) for (const [way, go] of Object.entries(WAYS)) {
  test(`a hit player who ${way} and dies to ${cause} within 30 seconds has a PvP death below level 20`, async (t) => {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    await go(f);
    assert.equal(core.Wilderness.isIn(f.victim.player), false, "out of the Wilderness");
    kill(f);
    assert.equal(f.victim.player.isDyingReturn(), true, "dying");
    assert.deepEqual(settle(f), PVP);
  });
}

test("the 30 seconds run from the last hit; after them the death is a PvM one", async (t) => {
  for (const [after, expected] of [[0, PVP], [WINDOW, PVP], [WINDOW + 1, PVM], [95, PVM]]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    leave(f);
    ticks(after);
    assert.deepEqual(die(f), expected, `${after} ticks after the hit`);
  }
  // A second hit starts them again, one for no damage as well.
  for (const damage of [10, 0]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    ticks(30);
    hit(f.killer, f.victim, damage);
    ticks(30);
    leave(f);
    assert.deepEqual(die(f), PVP, `61 ticks after the first hit and 30 after one for ${damage}`);
  }
});

test("the level is below 20 wherever the hit was: an unlocked infernal cape breaks and is not lost", async (t) => {
  const f = await fight(t, { at: DEEP });
  assert.ok(core.Wilderness.levelAt(...DEEP) > 20);
  hit(f.killer, f.victim, 40);
  leave(f);
  assert.deepEqual(die(f), PVP);
});

test("the items the death protects come back whole", async (t) => {
  const f = await fight(t, { skulled: false });
  hit(f.killer, f.victim, 40);
  leave(f);
  const { held, killer, grave } = die(f);
  assert.equal(held.filter((name) => !name.endsWith("(broken)")).length, 3, held.join(", "));
  assert.equal(held.length + killer.filter(([name]) => !["Bones", "Coins"].includes(name)).length, 5);
  assert.deepEqual(grave, []);
});

const eat = async ({ victim }) => {
  const { player, connection } = victim;
  player.getInventory().addItem(new core.Item(I.SHARK, 1));
  const slot = player.getInventory().getItems().findIndex((item) => item.getId() === I.SHARK);
  const op = [2, 3, 4, 5, 6, 7].find((button) => ItemActionPacketListener.resolveInventoryWidgetAction(I.SHARK, button)?.option === "Eat");
  const hitpoints = player.getHitpoints();
  await connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId: I.SHARK }]);
  ticks(1);
  assert.ok(player.getHitpoints() > hitpoints, "healed");
  assert.equal(player.getInventory().getAmount(I.SHARK), 0);
};
const ENDS = {
  "eats": eat,
  async "opens a bank"({ victim }) {
    victim.player.getBank(0).open();
    ticks(1);
  },
  async "uses a deposit box"({ victim }) {
    const { player, connection } = victim;
    player.getInventory().addItem(new core.Item(I.COINS, 1));
    PM.emitCustomEvent("bank:open-deposit-box", { player });
    const slot = player.getInventory().getItems().findIndex((item) => item.getId() === I.COINS);
    const group = core.Bank.DEPOSIT_BOX_INTERFACE_ID;
    await connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | 24, groupId: group, childId: 24, buttonNum: 1, slot, itemId: I.COINS }]);
    ticks(1);
    assert.equal(player.getInventory().getAmount(I.COINS), 0, "deposited");
  },
};
/** Asks an Edgeville Monastery monk for healing. They set the hitpoints themselves, as no food does. */
ENDS["is healed by a monk"] = async ({ victim }) => {
  const { player, connection } = victim;
  const hitpoints = player.getHitpoints();
  player.moveTo(new core.Location(3052, 3490, 0));
  PM.emitNpcInteraction({ player, npc: core.NPC.create(2579, new core.Location(3053, 3490, 0)), npcId: 2579, action: "Talk-to", clickType: 1, handled: false });
  const options = () => core.MultiChatboxPrompt.getPending(player)?.options ?? [];
  for (let i = 0; i < 15 && (options().length || player.getDialogueManager().getCurrent()); i++) {
    const group = player.getPacketSender().getChatboxGroupId();
    const choice = options().findIndex((text) => /heal/i.test(text));
    const widgetId = choice >= 0 ? core.OptionDialogue.OPTIONS_WIDGET_ID : (group << 16) | ([231, 217].includes(group) ? 5 : 0);
    await connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice >= 0 ? choice + 1 : -1 }]);
    connection.processTurnPackets();
  }
  assert.ok(player.getHitpoints() > hitpoints + 1, "healed");
};
for (const [what, act] of Object.entries(ENDS)) {
  test(`a player who left and then ${what} has a PvM death`, async (t) => {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    leave(f);
    await act(f);
    assert.deepEqual(die(f), PVM);
  });
}

test("healing in Ferox Enclave ends it too, with its pool or with food", async (t) => {
  for (const heal of [({ victim }) => Pool.drink({ player: victim.player }), eat]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    f.victim.player.moveTo(new core.Location(...FEROX));
    await heal(f);
    leave(f);
    assert.deepEqual(die(f), PVM);
  }
});

test("loot keys work as after a Wilderness kill", async (t) => {
  const keyed = async (after) => {
    const f = await fight(t);
    Keys.setLootKeysEnabled(f.killer.player, true);
    f.victim.player.getInventory().addItem(Keys.createKey([new core.Item(I.DRAGON_SCIMITAR, 1)], 0));
    hit(f.killer, f.victim, 40);
    leave(f);
    ticks(after);
    const { killer } = die(f);
    const keys = f.killer.player.getInventory().getValidItems().filter(Keys.isLootKey);
    return { floor: killer, keys: keys.map((key) => Keys.keyItems(key).map((item) => nameOf(item.id)).sort()).sort() };
  };
  assert.deepEqual(await keyed(5), { floor: [["Bones", 1], ["Coins", 600000]], keys: [["Abyssal whip", "Dharok's helm 0"], ["Dragon scimitar"]] });
  // A killer who last attacked more than 18 seconds ago gets no key, as in the Wilderness; the loot is on the floor.
  assert.deepEqual(await keyed(40), { floor: PVP.killer, keys: [] });
  // After them, "a PvM death with loot keys in the inventory": "they are removed instead" (Wiki, Loot key).
  assert.deepEqual(await keyed(WINDOW + 1), { floor: [["Bones", 1]], keys: [] });
});

test("eating before leaving the Wilderness changes nothing", async (t) => {
  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  await eat(f);
  leave(f);
  assert.deepEqual(die(f), PVP);
});

for (const [what, amount, bracelet] of [["a hitpoint", 1], ["two hitpoints with a regen bracelet", 2, true]]) {
  test(`regenerating ${what} after leaving is no healing`, async (t) => {
    const f = await fight(t);
    const { player } = f.victim;
    if (bracelet) player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(I.REGEN_BRACELET, 1)).refreshItems();
    player.setHitpoints(50);
    for (let i = 0; i <= 200 && player.getHitpoints() < 50 + amount; i++) ticks(1);
    assert.equal(player.getHitpoints(), 50 + amount, "regenerated: the next comes in 100 ticks");
    ticks(60);
    hit(f.killer, f.victim, 20);
    leave(f);
    ticks(WINDOW - 5);
    assert.equal(player.getHitpoints(), 30 + 2 * amount, "regenerated outside");
    player.getEquipment().resetItems(); // the same losses for both
    assert.deepEqual(die(f), PVP);
  });
}

test("gaining Hitpoints levels after leaving is no healing", async (t) => {
  const { SkillManager } = require("../dist/game/content/skill/SkillManager");
  for (const levels of [1, 2]) {
    const f = await fight(t);
    const skills = f.victim.player.getSkillManager(), { HITPOINTS } = core.Skill;
    const experience = (level) => SkillManager.getExperienceForLevel(level);
    skills.setMaxLevel(HITPOINTS, 50).setExperience(HITPOINTS, experience(50)).setCurrentLevel(HITPOINTS, 50, true);
    hit(f.killer, f.victim, 20);
    leave(f);
    skills.addExperience(HITPOINTS, experience(50 + levels) - experience(50), false);
    assert.equal(f.victim.player.getHitpoints(), 30 + levels, "the levels gained, and no more");
    assert.deepEqual(die(f), PVP, `${levels} gained`);
  }
});

test("a player who left, logged out and came back has a PvM death", async (t) => {
  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  leave(f);
  ticks(17);
  await f.victim.connection.dispatch([{ type: "logout" }]);
  ticks(2);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(World.getPlayerByName(f.victim.name) ?? null, null, "gone");
  const { name } = f.victim;
  const back = await enter(t, EDGEVILLE, { name, save: GameConstants.PLAYER_PERSISTENCE.load(name) });
  assert.equal(back.player.getInventory().getAmount(I.FIRE_CAPE), 1, "with their items");
  assert.deepEqual(die({ killer: f.killer, victim: back }), { ...PVM, killer: [], victim: ["Bones"] });
});

test("deaths the rule says nothing about are as before", async (t) => {
  const whole = ["Fire cape", "Infernal cape", "Infernal cape (l)"];

  // Hit by a monster alone in the Wilderness.
  const alone = await fight(t);
  hit(goblin(edge), alone.victim, 40);
  leave(alone);
  assert.deepEqual(die(alone), { ...PVM, killer: [], victim: ["Bones"] });

  // A player's hit that lands outside, on someone never hit in the Wilderness, or long after it: not the Wiki's case.
  for (const first of [false, true]) {
    const late = await fight(t);
    if (first) hit(late.killer, late.victim, 40);
    leave(late);
    ticks(WINDOW + 10);
    hit(late.killer, late.victim, 99);
    assert.deepEqual(settle(late), { held: whole, killer: [["Abyssal whip", 1], ["Bones", 1], ["Dharok's helm", 1]], grave: [], victim: [] },
      `hit in the Wilderness first: ${first}`);
  }

  // In Bounty Hunter's arena the ground decides, also after 30 seconds.
  const stayed = await fight(t);
  hit(stayed.killer, stayed.victim, 40);
  stayed.victim.player.moveTo(new core.Location(...ARENA));
  ticks(WINDOW + 10);
  assert.deepEqual(die(stayed), PVP);
});

// ---------------------------------------------------------------- a death in the Wilderness itself

/** Ends the fight there: the victim goes elsewhere in the Wilderness, and neither hits back. */
function part(f, to = LOW) {
  for (const { player } of [f.killer, f.victim]) {
    player.setAutoRetaliate(false);
    player.getCombat().reset();
  }
  f.victim.player.moveTo(new core.Location(...to));
  assert.equal(core.Wilderness.isGeographicPvp(f.victim.player.getLocation()), true, "still in the Wilderness");
}

test("in the Wilderness a death is a PvM one once 30 seconds have gone by since the last hit from a player", async (t) => {
  for (const [after, expected] of [[0, PVP], [WINDOW, PVP], [WINDOW + 1, PVM], [95, PVM]]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    part(f);
    ticks(after);
    assert.deepEqual(die(f), expected, `${after} ticks after the hit`);
  }
  // A second hit starts them again, one for no damage as well.
  for (const damage of [10, 0]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    part(f);
    ticks(30);
    hit(f.killer, f.victim, damage);
    ticks(30);
    assert.deepEqual(die(f), PVP, `61 ticks after the first hit and 30 after one for ${damage}`);
  }
});

test("a monster's kill there after 30 seconds is a PvM death, and another hit from a player makes it a PvP one", async (t) => {
  const monster = await fight(t);
  hit(monster.killer, monster.victim, 40);
  part(monster);
  ticks(WINDOW + 5);
  hit(goblin(LOW), monster.victim, 99);
  assert.deepEqual(settle(monster), PVM);

  const player = await fight(t);
  hit(player.killer, player.victim, 40);
  part(player);
  ticks(WINDOW + 5);
  hit(player.killer, player.victim, 99);
  assert.deepEqual(settle(player), PVP);
});

test("a player who attacks another is in combat too, whoever hit them and however long ago", async (t) => {
  for (const [since, expected] of [[WINDOW - 5, PVP], [WINDOW + 5, PVM]]) {
    const f = await fight(t);
    const other = await enter(t, LOW);
    other.player.setAutoRetaliate(false);
    hit(f.killer, f.victim, 40);
    part(f);
    ticks(30);
    const { player } = f.victim;
    player.getCombat().attack(other.player);
    for (let i = 0; i < 10 && player.getCombat().ticksSinceSwingAtPlayer() > 1; i++) ticks(1);
    player.getCombat().reset();
    ticks(since - player.getCombat().ticksSinceSwingAtPlayer());
    assert.ok(player.getCombat().ticksSinceAttackedByPlayer() > WINDOW, "hit long ago");
    assert.deepEqual(die(f), expected, `${since} ticks after their own attack`);
  }
});

test("a player's damage counts without an attack, and a kill by it is a PvP one", async (t) => {
  for (const [after, expected] of [[0, PVP], [WINDOW, PVP], [WINDOW + 1, PVM]]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    part(f);
    ticks(WINDOW + 5);
    const { player } = f.victim;
    const kills = after === 0;
    // Reflected damage, as Vengeance and a ring of recoil deal it.
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(kills ? 99 : 10, core.HitMask.RED).markReflected().setSource(f.killer.player)]);
    for (let i = 0; i < 5 && player.getCombat().ticksSinceHurtByPlayer() > WINDOW; i++) ticks(1);
    assert.ok(player.getCombat().ticksSinceHurtByPlayer() <= 1 && player.getCombat().ticksSinceAttackedByPlayer() > WINDOW);
    if (kills) assert.equal(player.isDyingReturn(), true, "killed by it");
    ticks(after - player.getCombat().ticksSinceHurtByPlayer());
    assert.deepEqual(kills ? settle(f) : die(f), expected, `${after} ticks after it`);
  }
});

test("poison that runs on is no combat: dying to it after 30 seconds is a PvM death", async (t) => {
  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  part(f);
  ticks(WINDOW - 20);
  const { player } = f.victim;
  player.setHitpoints(1);
  assert.equal(CombatFactory.poisonEntity(player, 30), true);
  for (let i = 0; i < 60 && player.getHitpoints() > 0; i++) ticks(1);
  assert.equal(player.isDyingReturn(), true, "dying");
  assert.ok(player.getCombat().ticksSinceAttackedByPlayer() > WINDOW, "after the 30 seconds");
  assert.deepEqual(settle(f), PVM);
});

test("in the Wilderness only the time counts: healing and banking on the way change nothing", async (t) => {
  for (const act of [ENDS["opens a bank"], eat]) for (const [after, expected] of [[WINDOW - 5, PVP], [WINDOW + 1, PVM]]) {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    part(f, FEROX);
    await act(f);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    f.victim.player.moveTo(new core.Location(...LOW));
    ticks(after - f.victim.player.getCombat().ticksSinceAttackedByPlayer());
    assert.deepEqual(die(f), expected, `${after} ticks after the hit`);
  }
});

test("above level 20 a PvM death destroys nothing", async (t) => {
  const death = async (after) => {
    const f = await fight(t, { at: DEEP });
    hit(f.killer, f.victim, 40);
    part(f, DEEP);
    ticks(after);
    return die(f);
  };
  assert.deepEqual((await death(WINDOW)).held, ["Fire cape (broken)", "Infernal cape (l) (mangled)"], "the unlocked infernal cape is lost");
  assert.deepEqual(await death(WINDOW + 1), PVM);
});

test("the player who hit them long before gets no loot key, and theirs are gone", async (t) => {
  const f = await fight(t);
  Keys.setLootKeysEnabled(f.killer.player, true);
  f.victim.player.getInventory().addItem(Keys.createKey([new core.Item(I.DRAGON_SCIMITAR, 1)], 0));
  hit(f.killer, f.victim, 40);
  part(f);
  ticks(WINDOW + 1);
  assert.deepEqual(die(f), PVM);
  assert.equal(f.killer.player.getInventory().getValidItems().filter(Keys.isLootKey).length, 0);
});

test("nor do they get the entry fee of the Revenant Caves or of a Wilderness boss's lair", async (t) => {
  const FEE = 100_000, LAIR_FEE = 50_000;
  const death = async (at, after) => {
    const f = await fight(t);
    const { player } = f.victim;
    hit(f.killer, f.victim, 40);
    part(f, at);
    for (const [key, value] of [[Revenants.FEE_PAID_ATTRIBUTE, true], [Lairs.FEE_PAID_ATTRIBUTE, true], [Lairs.FEE_AMOUNT_ATTRIBUTE, LAIR_FEE],
      [Lairs.VISITED_ATTRIBUTE, true]]) player.setAttribute(key, value);
    ticks(after);
    const { killer, grave } = die(f);
    assert.deepEqual(grave, after > WINDOW ? PVM.grave : []);
    return { coins: killer.filter(([name]) => name === "Coins").reduce((sum, [, amount]) => sum + amount, 0),
      paid: [Revenants, Lairs].map((plugin) => player.getAttribute(plugin.FEE_PAID_ATTRIBUTE)) };
  };
  const repairs = PVP.killer.find(([name]) => name === "Coins")[1];
  assert.deepEqual(await death(LOW, WINDOW), { coins: repairs + FEE + LAIR_FEE, paid: [false, false] });
  assert.deepEqual(await death(LOW, WINDOW + 1), { coins: 0, paid: [true, true] }, "as a monster's kill: both stay paid");
  // "Upon dying to anything inside the caves (including monsters) ... the fee will be lost" (Wiki, Revenant Caves).
  assert.deepEqual(await death(REVENANTS, WINDOW + 1), { coins: 0, paid: [false, true] });
});

test("a PvP world's ground keeps its own rule, and its safe ground follows the Wilderness's", async (t) => {
  const everywhere = [0, 1, 2, 3].map((z) => new core.Boundary(0, 0x3fff, 0, 0x3fff, z));
  WORLD_ZONE_BOUNDARIES.pvp.push(...everywhere);
  t.after(() => { WORLD_ZONE_BOUNDARIES.pvp.splice(WORLD_ZONE_BOUNDARIES.pvp.indexOf(everywhere[0]), everywhere.length); });
  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  f.victim.player.moveTo(new core.Location(...outside));
  assert.equal(core.Wilderness.isIn(f.victim.player), true, "a PvP world's ground");
  ticks(WINDOW + 10);
  assert.deepEqual(die(f), PVP, "still a PvP death after 30 seconds");

  const inside = await fight(t);
  hit(inside.killer, inside.victim, 40);
  part(inside);
  ticks(WINDOW + 1);
  assert.deepEqual(die(inside), PVM, "its Wilderness has the Wilderness's rule");

  const safe = new core.Boundary(EDGEVILLE[0] - 1, EDGEVILLE[0] + 1, EDGEVILLE[1] - 1, EDGEVILLE[1] + 1, 0);
  WORLD_ZONE_BOUNDARIES.safe.push(safe);
  t.after(() => { WORLD_ZONE_BOUNDARIES.safe.splice(WORLD_ZONE_BOUNDARIES.safe.indexOf(safe), 1); });
  for (const [after, expected] of [[WINDOW, PVP], [WINDOW + 1, PVM]]) {
    const g = await fight(t);
    hit(g.killer, g.victim, 40);
    leave(g);
    ticks(after);
    assert.deepEqual(die(g), expected, `${after} ticks after the hit, on safe ground`);
  }
});

test("a bonecrusher and an ash sanctifier, always kept on a PvM death, stay with the player", async (t) => {
  const always = [I.BONECRUSHER, I.ASH_SANCTIFIER];
  const death = async ({ after, out = false, type = 0 }) => {
    const f = await fight(t);
    if (type) league(f, type);
    for (const id of always) f.victim.player.getInventory().addItem(new core.Item(id, 1));
    hit(f.killer, f.victim, 40);
    if (out) leave(f); else part(f);
    ticks(after);
    const { held, grave, killer } = die(f);
    return { held, grave, killer };
  };
  const names = always.map(nameOf);
  const { held, grave, killer } = PVM;
  const kept = { held: [...held, ...names].sort(), grave, killer };
  assert.deepEqual(await death({ after: WINDOW + 1 }), kept, "in the Wilderness");
  assert.deepEqual(await death({ after: WINDOW + 1, out: true }), kept, "after leaving it");
  assert.deepEqual(await death({ after: 0, type: 2 }), kept, "a league whose PvP deaths there are PvM ones");
  // A PvP death goes by their other rules, as before: untradeable, with nothing to break.
  assert.deepEqual(await death({ after: WINDOW }), { held: [...PVP.held, ...names].sort(), grave: [], killer: PVP.killer }, "a PvP death");
});

/** Puts both in a league of `type`, with the areas they fight and die in unlocked. */
function league(f, type) {
  for (const { player } of [f.killer, f.victim]) {
    player.setProfile("league");
    player.setAttribute("league:type", type);
    player.setAttribute("league:areas", [21, 2, 11]);
  }
}

test("a league whose Wilderness kills cost no items has none here either", async (t) => {
  const death = async (type, after = null) => {
    const f = await fight(t);
    league(f, type);
    hit(f.killer, f.victim, 40);
    if (after == null) leave(f, KARAMJA); // one of their unlocked areas
    else part(f);
    ticks(after ?? 0);
    return die(f);
  };
  // Trailblazer Reloaded: "You shouldn't lose any items on PvP death" (Wiki, Leagues IV FAQs).
  assert.deepEqual((await death(4)).held, ["Abyssal whip", "Dharok's helm", "Fire cape", "Infernal cape", "Infernal cape (l)"]);
  // Trailblazer League (2020): "PvP deaths are treated as PvM deaths" (Wiki, Areas/Wilderness).
  assert.deepEqual((await death(2)).grave, PVM.grave);
  // In the Wilderness the first loses its items to a grave once the death is a PvM one; the second had a grave already.
  assert.deepEqual((await death(4, WINDOW)).grave, []);
  for (const type of [4, 2]) assert.deepEqual((await death(type, WINDOW + 1)).grave, PVM.grave, `league ${type}`);
});

/** Someone going through one of Ferox Enclave's barriers, killed by another player as they do. */
const BARRIER = { id: 39652, x: 3123, y: 3629 }, OUTER = [3122, 3629, 0], INNER = [3123, 3629, 0];
for (const [way, from, to] of [["in", OUTER, INNER], ["out", INNER, OUTER]]) {
  for (const [when, lead, dies] of [["before the step", 0, from], ["on the tick the step begins", 1, from], ["once they are through", 2, to]]) {
    test(`a player killed on the way ${way} through Ferox Enclave's barrier, ${when}: all of it lies where they died, for the killer`, async (t) => {
      const f = await fight(t, { at: DEEP });
      hit(f.killer, f.victim, 40);
      const { player } = f.victim;
      player.moveTo(new core.Location(...from));
      f.killer.player.moveTo(new core.Location(3121, 3629, 0));
      player.setAttribute("ferox:barrier-dont-ask", true);
      ticks(2);
      const tile = (location) => [location.getX(), location.getY(), location.getZ()];
      await f.victim.connection.dispatch([{ type: "object_option", ...BARRIER, clickType: 1 }]);
      ticks(lead);
      if (lead === 1) {
        // The crossing has begun; the blow lands late in that same tick, as a projectile's does.
        const blow = new core.HitDamage(99, core.HitMask.RED).setSource(f.killer.player);
        player.getCombat().getHitQueue().addPendingDamage([blow]);
        player.getCombat().getHitQueue().landDueNow(World.getProcessCycle());
        assert.equal(player.getHitpoints(), 0);
      } else hit(f.killer, f.victim, 99);
      assert.deepEqual(tile(player.getLocation()), dies, "the side they died on");
      ticks(1);
      assert.deepEqual(tile(player.getLocation()), dies, "and they stay there");
      assert.deepEqual(settle(f), PVP);
      const left = World.getItems().filter((entry) => [f.killer.name, f.victim.name].includes(entry.getOwner()) && !entry.isPendingRemoval());
      assert.deepEqual([...new Set(left.map((entry) => tile(entry.getPosition()).join()))], [dies.join()]);

      // The whip there is the killer's to take, not the victim's.
      const take = async (who) => {
        who.player.moveTo(new core.Location(...dies));
        ticks(2);
        await who.connection.dispatch([{ type: "ground_item_action", itemId: I.ABYSSAL_WHIP, x: dies[0], y: dies[1], option: "Take" }]);
        ticks(3);
        return who.player.getInventory().getAmount(I.ABYSSAL_WHIP);
      };
      assert.equal(await take(f.victim), 0);
      assert.equal(await take(f.killer), 1);
    });
  }
}
