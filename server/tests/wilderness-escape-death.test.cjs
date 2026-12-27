// Run after `yarn build`: node --test tests/wilderness-escape-death.test.cjs
// A player whom another player hit in the Wilderness, and who then left it. Wiki, Items Kept on Death (revision
// 15433911), "Player versus Player death outside the Wilderness": dying "within 30 seconds after without banking,
// healing, or logging out either to a monster or poison" is "a PvP death under 20 Wilderness"; after "more than 30
// seconds" it is "a normal PvM death".
// And one who stayed in it. Official post, Changes to Sailing & LMS Rewards Eligibility (27 May 2026): "if a player dies
// without having been in combat with another player within the last 30 seconds, their death will now be treated as a PvM
// death instead of a PvP death - even if they were attacked by another player earlier".
// And one in the Revenant Caves. Wiki (revision 15397220): "Unlike other locations in the Wilderness, dying to a revenant
// in the caves without taking damage from another player will be considered a player-versus-player death and follows its
// death mechanics accordingly"; Items Kept on Death: "anywhere within the Revenant Caves".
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
    // Nothing breaks. The unlocked capes go to the grave, as any untradeable a player's kill leaves.
    assert.deepEqual(settle(late), { held: [whole[2]], killer: [["Abyssal whip", 1], ["Bones", 1], ["Dharok's helm", 1]], grave: whole.slice(0, 2), victim: [] },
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
    assert.deepEqual(grave, after > WINDOW && at !== REVENANTS ? PVM.grave : []); // the caves' own rule, below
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

test("a bonecrusher and an ash sanctifier are always kept on a PvM death, and go to the grave on a PvP one", async (t) => {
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
  // A PvP death goes by their other rules: untradeable, with nothing to break, so they go to the grave.
  assert.deepEqual(await death({ after: WINDOW }), { held: PVP.held, grave: [...names].sort(), killer: PVP.killer }, "a PvP death");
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

// ---------------------------------------------------------------- a death in the Revenant Caves

const SOUTH = [3200, 10060, 0]; // level 17
const HOUR = 6000;
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

/** What lies there for `name`, with its amount. */
const lying = (name) => floor(name).map((item) => [nameOf(item.getId()), item.getAmount()]).sort();
/** A victim in the caves with nobody else's damage on them, killed by a monster. */
async function alone(t, { at = REVENANTS, give = null, ...options } = {}) {
  const victim = await enter(t, at, options);
  if (give) give(victim.player);
  else for (const id of [I.FIRE_CAPE, I.INFERNAL_CAPE, I.INFERNAL_CAPE_L_, I.DHAROKS_HELM, I.ABYSSAL_WHIP]) {
    victim.player.getInventory().addItem(new core.Item(id, 1));
  }
  return { killer: victim, victim };
}
const byMonster = (f) => {
  const at = f.victim.player.getLocation();
  hit(goblin([at.getX(), at.getY(), at.getZ()]), f.victim, 99);
  const { held, grave } = settle(f);
  return { held, grave, floor: lying(f.victim.name) };
};
const byPlayer = async (t, options) => {
  const f = await alone(t, options);
  f.killer = await enter(t, options?.at ?? REVENANTS);
  hit(f.killer, f.victim, 99);
  const { held, grave, victim } = settle(f);
  assert.deepEqual(victim, []);
  return { held, grave, floor: lying(f.killer.name) };
};

test("a monster's kill in the caves costs what a player's does there, and lies on the floor", async (t) => {
  for (const [at, held, coins] of [
    [SOUTH, ["Fire cape (broken)", "Infernal cape (broken)", "Infernal cape (l) (broken)"], PVP.killer.find(([name]) => name === "Coins")[1]],
    [REVENANTS, ["Fire cape (broken)", "Infernal cape (l) (mangled)"], null],
  ]) {
    const mine = byMonster(await alone(t, { at }));
    assert.deepEqual(mine.held, held);
    assert.deepEqual(mine.grave, []);
    assert.deepEqual(mine.floor.map(([name]) => name), ["Abyssal whip", "Bones", "Coins", "Dharok's helm 0"]);
    if (coins) assert.equal(mine.floor.find(([name]) => name === "Coins")[1], coins);
    assert.deepEqual(mine, await byPlayer(t, { at }));
  }
});

test("it keeps the three most valuable items whole, and one more with Protect Item", async (t) => {
  const { held, grave, floor: left } = byMonster(await alone(t, { skulled: false }));
  assert.equal(held.filter((name) => !/broken|mangled/.test(name)).length, 3);
  assert.deepEqual(grave, []);
  assert.ok(left.length > 0);
  const f = await alone(t, { skulled: false });
  const { player } = f.victim;
  player.getSkillManager().setMaxLevels(core.Skill.PRAYER, 99, false).setCurrentLevel(core.Skill.PRAYER, 99, false);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_ITEM);
  assert.equal(byMonster(f).held.filter((name) => !/broken|mangled/.test(name)).length, 4);
});

/** Every rule that asks for a player's kill, one item (and what it holds) at a time: [give, what lies there but for the bones, what stays]. */
const carry = (name, meta) => (player) => {
  assert.ok(I[name] > 0, name);
  const given = new core.Item(I[name], 1);
  for (const [key, value] of Object.entries(meta ?? {})) given.setMetaValue(key, value);
  player.getInventory().addItem(given);
};
const LOSSES = {
  "food and a potion": [(player) => { carry("SHARK")(player); carry("PRAYER_POTION_4_")(player); }, ["Prayer potion(4)", "Shark"]],
  "a phoenix necklace": [carry("PHOENIX_NECKLACE"), ["Phoenix necklace"]],
  "barrows gloves": [carry("BARROWS_GLOVES"), ["Coins"]],
  "a volcanic abyssal whip": [carry("VOLCANIC_ABYSSAL_WHIP"), ["Abyssal whip"]],
  "an ornate maul": [carry("GRANITE_MAUL_5"), ["Coins"]],
  "a faceguard": [carry("NEITIZNOT_FACEGUARD"), ["Basilisk jaw", "Helm of Neitiznot"]],
  "a Volatile nightmare staff": [carry("VOLATILE_NIGHTMARE_STAFF"), ["Nightmare staff", "Volatile orb"]],
  "a bonecrusher and an ash sanctifier": [(player) => { carry("BONECRUSHER")(player); carry("ASH_SANCTIFIER")(player); }, [], ["Ash sanctifier", "Bonecrusher"]],
  "a rune pouch and its runes": [(player) => {
    carry("RUNE_POUCH")(player);
    require("../plugins/items/runepouch/Common.RunePouch").setSlots(player, [{ id: I.DEATH_RUNE, amount: 300 }, null, null, null]);
  }, ["Death rune"]],
  "a bolt pouch": [carry("BOLT_POUCH"), []],
  "a looting bag, its food with it": [(player) => carry("LOOTING_BAG", { lootingBag: [{ id: I.SHARK, amount: 1 }, { id: I.RUNE_SCIMITAR, amount: 1 }] })(player), ["Rune scimitar"]],
  "a Dizana's quiver": [carry("DIZANAS_QUIVER"), ["Coins"]],
  "a black mask (i)": [carry("BLACK_MASK_I_"), ["Black mask"], ["Scroll of Imbuing"]],
  "Viggora's chainmace and its ether": [carry("VIGGORAS_CHAINMACE", { "revenant-weapon:charges": 500, "revenant-weapon:deposit": true }), ["Revenant ether", "Viggora's chainmace (u)"]],
  "a bracelet of ethereum and its ether": [carry("BRACELET_OF_ETHEREUM", { charges: 200 }), ["Bracelet of ethereum (uncharged)", "Revenant ether"]],
  "a Blood Moon helm": [carry("BLOOD_MOON_HELM"), ["Blood Moon helm (broken)"]],
};
for (const [name, [give, left, held = []]] of Object.entries(LOSSES)) {
  test(`it takes ${name} as a player's kill there does`, async (t) => {
    const mine = byMonster(await alone(t, { give }));
    assert.deepEqual([mine.held, mine.grave, mine.floor.map(([item]) => item).filter((item) => item !== "Bones")], [held, [], left]);
    // A player's kill makes a grave for the untradeables that stay with the player here.
    const graved = name === "a bonecrusher and an ash sanctifier" ? { held: [], grave: held } : {};
    assert.deepEqual({ ...mine, ...graved }, await byPlayer(t, { give }));
  });
}

test("what it leaves is the victim's for a minute, then everyone's, and lies there for an hour", async (t) => {
  const f = await alone(t);
  byMonster(f);
  const other = await enter(t, REVENANTS);
  const left = World.getItems().filter((entry) => entry.getOwner() === f.victim.name && !entry.isPendingRemoval() && entry.getItem().getId() !== I.BONES);
  assert.deepEqual(left.map((entry) => nameOf(entry.getItem().getId())).sort(), ["Abyssal whip", "Coins", "Dharok's helm 0"]);
  assert.deepEqual(left.map((entry) => entry.getDespawnDelay()), [HOUR, HOUR, HOUR]);
  const whip = left.find((entry) => entry.getItem().getId() === I.ABYSSAL_WHIP);
  const seen = () => ItemOnGroundManager.canSee(other.player, whip);
  assert.equal(seen(), false);
  ticks(ItemOnGroundManager.PUBLIC_REVEAL_DELAY);
  assert.equal(seen(), true);
  ticks(ItemOnGroundManager.DESPAWN_DELAY);
  assert.equal(whip.isPendingRemoval(), false, "longer than other drops");
  assert.equal(seen(), true);
});

test("poison there does the same, and so does a death long after a player's hit, with nothing for that player", async (t) => {
  const poisoned = await alone(t);
  poisoned.victim.player.setHitpoints(1);
  assert.equal(CombatFactory.poisonEntity(poisoned.victim.player, 30), true);
  for (let i = 0; i < 60 && poisoned.victim.player.getHitpoints() > 0; i++) ticks(1);
  assert.deepEqual(settle(poisoned).grave, []);
  assert.deepEqual(lying(poisoned.victim.name).map(([name]) => name), ["Abyssal whip", "Bones", "Coins", "Dharok's helm 0"]);

  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  part(f, REVENANTS);
  ticks(WINDOW + 1);
  const { held, killer, grave, victim } = die(f);
  assert.deepEqual({ held, killer, grave, victim }, {
    held: ["Fire cape (broken)", "Infernal cape (l) (mangled)"], killer: [["Bones", 1]], grave: [], victim: ["Abyssal whip", "Coins", "Dharok's helm 0"],
  });
});

test("a grave made before stays where it is, and a death elsewhere in the Wilderness still makes one", async (t) => {
  const f = await alone(t, { at: DEEP });
  assert.deepEqual(byMonster(f).grave, PVM.grave);
  const { x, y } = f.victim.player.getAttribute("gravestones:grave");
  f.victim.player.moveTo(new core.Location(...REVENANTS));
  f.victim.player.getInventory().addItem(new core.Item(I.DRAGON_SCIMITAR, 1));
  f.victim.player.setSkullTimer(5000);
  assert.deepEqual(byMonster(f).grave, PVM.grave, "the same grave");
  const grave = f.victim.player.getAttribute("gravestones:grave");
  assert.deepEqual([grave.x, grave.y], [x, y]);
  assert.ok(lying(f.victim.name).some(([name]) => name === "Dragon scimitar"));
});

test("a league's death in the caves and a bot's make a grave", async (t) => {
  for (const type of [1, 2, 3, 4, 5, 6]) {
    const f = await alone(t);
    league(f, type);
    assert.deepEqual(byMonster(f).grave, PVM.grave, `league ${type}`);
  }
  const bot = await alone(t);
  bot.victim.player.isPlayerBot = () => true;
  assert.deepEqual(byMonster(bot).grave, PVM.grave, "a bot");
});

test("an Ultimate Ironman's items lie there as before, and break as in a player's kill", async (t) => {
  const f = await alone(t);
  f.victim.player.setAttribute("ironman:mode", "ultimate");
  const { grave, floor: left } = byMonster(f);
  assert.deepEqual(grave, []);
  assert.deepEqual(left.map(([name]) => name).filter((name) => !["Bones", "Coins"].includes(name)),
    ["Abyssal whip", "Dharok's helm 0", "Fire cape (broken)", "Infernal cape (l) (mangled)"]);
});

/** The Items Kept on Death screen as the client gets it, opened from the Worn Equipment tab. */
const MARKERS = { 323: "kept", 343: "downgraded", 7532: "kit lost", 367: "grave", 1991: "lost", 368: "deleted" };
async function screen(f, toggles = []) {
  const { player, connection } = f.victim;
  const sent = {};
  const sender = player.getPacketSender();
  const { sendInterfaceScript, sendString } = sender;
  sender.sendInterfaceScript = function (id, args, varps, varbits, inventories) {
    if (id === 972) Object.assign(sent, { args, inventories });
    return sendInterfaceScript.apply(this, arguments);
  };
  sender.sendString = function (text) {
    const risk = />([\d,]+)</.exec(text);
    if (risk) sent.risk = Number(risk[1].replace(/,/g, ""));
    return sendString.apply(this, arguments);
  };
  player.setNeedsPlacement(false); // never ticked since it was placed: that holds the click for one tick
  const [groupId, childId] = [387, 5];
  await connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  connection.processTurnPackets();
  for (const slot of toggles) {
    await connection.dispatch([{ type: "dialogue_continue", widgetId: (4 << 16) | 12, childIndex: slot }]);
    connection.processTurnPackets();
  }
  Object.assign(sender, { sendInterfaceScript, sendString });
  assert.ok(sent.args, "the screen was sent");
  return {
    toggles: sent.args.slice(0, 4),
    top: sent.args.slice(6, 10).filter((id) => id > 0).map(nameOf).sort(),
    items: Object.fromEntries(sent.inventories[584].slots.map((item, i) => [nameOf(item.itemId), MARKERS[sent.inventories[468].slots[i].itemId]])),
    // The grave's marker has the item's fee and one more as its count.
    fees: Object.fromEntries(sent.inventories[584].slots.map((item, i) => [nameOf(item.itemId), sent.inventories[468].slots[i]])
      .filter(([, mark]) => MARKERS[mark.itemId] === "grave").map(([name, mark]) => [name, (mark.quantity ?? mark.amount) - 1])),
    risk: sent.risk,
  };
}

test("the Items Kept on Death screen shows that death in the caves with its toggles off", async (t) => {
  const items = { "Fire cape": "downgraded", "Infernal cape (l)": "downgraded", "Dharok's helm": "lost", "Abyssal whip": "lost" };
  const risks = [];
  for (const at of [SOUTH, REVENANTS]) {
    const f = await alone(t, { at });
    const shown = await screen(f);
    assert.deepEqual(shown.toggles, [1, 0, 0, 0], "skulled, and nothing else turned on");
    assert.deepEqual(shown.items, { ...items, "Infernal cape": at === SOUTH ? "downgraded" : "lost" }, "the capes break and stay, or are paid for; no grave");
    risks.push(shown.risk);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    assert.deepEqual(byMonster(f).grave, []);
  }
  assert.ok(risks[1] > risks[0], `the capes cost more above level 20: ${risks}`);

  const f = await alone(t, { skulled: false });
  const { top, items: rest } = await screen(f);
  f.victim.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(top.length, 3);
  const { held } = byMonster(f);
  assert.deepEqual(held.filter((name) => !/broken|mangled/.test(name)), top, "the three it shows are the three that stay");
  assert.ok(!Object.values(rest).includes("grave"));
});

/** Untradeables such a death takes; the deep ones break and stay up to level 20. */
const TAKEN = ["BARROWS_GLOVES", "BARRELCHEST_ANCHOR", "NEITIZNOT_FACEGUARD", "VOLATILE_NIGHTMARE_STAFF", "RUNE_POUCH", "DIVINE_RUNE_POUCH", "BLACK_MASK_I_",
  "SARAS_BLESSED_SWORD_FULL_", "VIGGORAS_CHAINMACE", "CRAWS_BOW", "THAMMARONS_SCEPTRE", "WEBWEAVER_BOW"];
const TAKEN_DEEP = ["INFERNAL_CAPE", "FIGHTER_TORSO", "VOID_KNIGHT_TOP", "ELITE_VOID_TOP", "DIZANAS_QUIVER"];

test("the screen shows as lost the untradeables that death takes, and as downgraded those it breaks", async (t) => {
  for (const [at, lost, broken] of [[SOUTH, TAKEN, TAKEN_DEEP], [REVENANTS, [...TAKEN, ...TAKEN_DEEP], []]]) {
    const names = [...lost, ...broken, "FIRE_CAPE"];
    const f = await alone(t, { at, give: (player) => names.forEach((name) => player.getInventory().addItem(new core.Item(I[name], 1))) });
    const { items } = await screen(f);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    const label = (name) => nameOf(I[name]);
    assert.deepEqual(items, Object.fromEntries(names.map((name) => [label(name), lost.includes(name) ? "lost" : "downgraded"])));
    const { held, grave } = byMonster(f);
    // The mask's imbue comes back as its scroll.
    assert.deepEqual(held.filter((name) => name !== "Scroll of Imbuing"), [...broken, "FIRE_CAPE"].map((name) => `${label(name)} (broken)`).sort());
    assert.deepEqual(grave, []);
  }
});

test("the screen shows the grave where a death makes one: elsewhere in the Wilderness, in a league and for a bot", async (t) => {
  const elsewhere = await alone(t, { at: DEEP });
  const inLeague = await alone(t);
  league(inLeague, 6);
  const bot = await alone(t);
  bot.victim.player.isPlayerBot = () => true;
  for (const [name, f] of Object.entries({ elsewhere, inLeague, bot })) {
    const { items } = await screen(f);
    assert.deepEqual([items["Abyssal whip"], items["Dharok's helm"]], ["grave", "grave"], name);
  }
});

test("the death is judged by where it began, and the next one by its own place", async (t) => {
  const f = await alone(t);
  f.victim.player.setHitpoints(0);
  ticks(2);
  assert.equal(f.victim.player.isDyingReturn(), true, "dying");
  f.victim.player.moveTo(new core.Location(...DEEP));
  assert.deepEqual(settle(f).grave, [], "began in the caves");
  f.victim.player.moveTo(new core.Location(...DEEP));
  f.victim.player.getInventory().resetItems().addItem(new core.Item(I.ABYSSAL_WHIP, 1));
  f.victim.player.setSkullTimer(5000);
  assert.deepEqual(byMonster(f).grave, ["Abyssal whip"], "a later death elsewhere");
});

/** Destroyed by any death that does not protect them. */
const DESTROYED = ["ENCHANTED_SYMBOL", "SHADOW_SWORD", "ANGER_SWORD", "ANGER_BATTLEAXE", "ANGER_MACE", "ANGER_SPEAR", "JAR_GENERATOR", "JUSTICIARS_HAND"];

for (const mode of ["none", "ultimate"]) for (const [cause, toggles] of [["a monster", []], ["a player", [2, 3]]]) {
  test(`the screen and a death to ${cause} agree on items with a rule of their own (mode ${mode})`, async (t) => {
    const always = [I.BONECRUSHER, I.ASH_SANCTIFIER], head = 13447; // a fresh ensouled goblin head
    const ids = [...DESTROYED.map((name) => I[name]), ...always, head, I.LOOT_KEY];
    assert.ok(ids.every((id) => id > 0));
    const f = await alone(t, { at: DEEP, give: (player) => ids.forEach((id) => player.getInventory().addItem(new core.Item(id, 1))) });
    const { player } = f.victim;
    player.setAttribute("ironman:mode", mode);
    const { items } = await screen(f, toggles);
    player.getPacketSender().sendInterfaceRemoval();
    const pvp = cause === "a player", ultimate = mode === "ultimate";
    const rest = (expected) => Object.fromEntries(expected.map(([id, marker]) => [nameOf(id), marker]));
    assert.deepEqual(items, {
      ...rest(DESTROYED.map((name) => [I[name], "deleted"])),
      // Wiki, Ultimate Ironman Mode: "Cannot keep any items on death through any means".
      ...rest(always.map((id) => [id, ultimate ? "lost" : pvp ? "grave" : "kept"])),
      ...rest([[head, pvp || ultimate ? "lost" : "grave"], [I.LOOT_KEY, pvp ? "lost" : "deleted"]]),
    });
    if (pvp) f.killer = await enter(t, DEEP);
    hit(pvp ? f.killer : goblin(DEEP), f.victim, 99);
    const { held, grave } = settle(f);
    const marked = (marker) => Object.keys(items).filter((name) => items[name] === marker).sort();
    assert.deepEqual(held, marked("kept"));
    assert.deepEqual(grave, marked("grave"));
    // The key is not left there as a key.
    assert.deepEqual(floor(f.killer.name).map((item) => nameOf(item.getId())).filter((name) => name !== "Bones").sort(),
      marked("lost").filter((name) => name !== nameOf(I.LOOT_KEY)));
  });
}

test("the enchanted symbol and the Shadow sword can be protected; a weapon of the rift's rack never is", async (t) => {
  const give = (player) => ["ENCHANTED_SYMBOL", "SHADOW_SWORD", "ANGER_SWORD"].forEach((name) => carry(name)(player));
  const f = await alone(t, { at: DEEP, skulled: false, give });
  const { top, items } = await screen(f);
  f.victim.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual([top, items], [[nameOf(I.ENCHANTED_SYMBOL), nameOf(I.SHADOW_SWORD)], { [nameOf(I.ANGER_SWORD)]: "deleted" }]);
  assert.deepEqual(byMonster(f).held, top);
});

/**
 * Wiki, Dizana's quiver (revision 15376019): "Above level 20 Wilderness ... the quiver itself and its charges will be
 * destroyed in the process", and below it "it will remain in the player's inventory", broken; locked, it stays. (l): in a
 * PvM death "any locked items will stay with the player".
 */
test("the screen and a monster's kill agree on a Dizana's quiver at every Wilderness level", async (t) => {
  const LEVEL_20 = [3100, 3679, 0], LEVEL_21 = [3100, 3680, 0];
  const quivers = ["DIZANAS_QUIVER_UNCHARGED_", "DIZANAS_QUIVER", "BLESSED_DIZANAS_QUIVER"];
  const locked = ["DIZANAS_QUIVER_L_UNCHARGED_", "DIZANAS_QUIVER_L_", "BLESSED_DIZANAS_QUIVER_L_", "DIZANAS_MAX_CAPE_L_"];
  const give = (player) => [...quivers, ...locked, "DIZANAS_MAX_CAPE"].forEach((name) => carry(name)(player));
  const marks = (quiver) => Object.fromEntries([...quivers.map((name) => [name, quiver]), ...locked.map((name) => [name, "kept"]), ["DIZANAS_MAX_CAPE", "grave"]]
    .map(([name, marker]) => [nameOf(I[name]), marker]));
  for (const [at, marker] of [[LUMBRIDGE, "grave"], [LOW, "downgraded"], [LEVEL_20, "downgraded"], [LEVEL_21, "deleted"], [DEEP, "deleted"]]) {
    const f = await alone(t, { at, give });
    const { toggles, items } = await screen(f);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    assert.deepEqual([toggles, items], [[1, 0, 0, 0], marks(marker)], `at ${at}`);
    const { held } = byMonster(f);
    const marked = (state) => Object.keys(items).filter((name) => items[name] === state).sort();
    // Broken, the uncharged one is the same as the charged one.
    const broken = (name) => `${name.replace(" (uncharged)", "")} (broken)`;
    assert.deepEqual(held, [...marked("kept"), ...marked("downgraded").map(broken)].sort(), `at ${at}`);
    const grave = f.victim.player.getAttribute("gravestones:grave").items.flatMap(({ id, amount }) => Array(amount).fill(nameOf(id)));
    assert.deepEqual(grave.sort(), marked("grave"), `at ${at}`);
  }
  // The level toggle shows the same from anywhere, and a player's kill takes the quiver.
  assert.deepEqual((await screen(await alone(t, { at: LUMBRIDGE, give }), [3])).items, marks("deleted"));
  assert.equal((await screen(await alone(t, { at: DEEP, give }), [2])).items[nameOf(I.DIZANAS_QUIVER)], "lost");
});

/** The Wiki's quiver page as above. Ours: a quiver that was broken before stays too. */
test("a Dizana's quiver a monster breaks up to level 20 stays in the inventory and costs its repair, not a grave fee", async (t) => {
  const state = (player) => { const query = { player }; PM.emitCustomEvent("gravestones:state", query); return query.grave; };
  const [plain, blessed] = ["DIZANAS_QUIVER_BROKEN_", "BLESSED_DIZANAS_QUIVER_BROKEN_"].map((name) => nameOf(I[name]));
  for (const [name, left, repair] of [["DIZANAS_QUIVER_UNCHARGED_", plain, 270_000], ["DIZANAS_QUIVER", plain, 270_000], ["BLESSED_DIZANAS_QUIVER", blessed, 400_000]]) {
    for (const worn of [false, true]) {
      const give = (player) => (worn ? player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(I[name], 1)) : carry(name)(player));
      const f = await alone(t, { at: LOW, give });
      const { items, fees, risk } = await screen(f);
      f.victim.player.getPacketSender().sendInterfaceRemoval();
      assert.deepEqual([items, fees, risk], [{ [nameOf(I[name])]: "downgraded" }, {}, repair], `${name}, worn ${worn}`);
      assert.deepEqual(byMonster(f).held, [left], `${name}, worn ${worn}`);
      assert.equal(state(f.victim.player), null, "nothing else was lost: no grave");
    }
    // Outside the Wilderness it goes to the grave whole, for the fee the screen shows.
    const f = await alone(t, { at: LUMBRIDGE, give: carry(name) });
    const { fees } = await screen(f);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    assert.deepEqual(byMonster(f).grave, [nameOf(I[name])]);
    assert.deepEqual(fees, { [nameOf(I[name])]: state(f.victim.player).fee });
  }
  // One that was broken before stays the same way, and nowhere else.
  const names = ["DIZANAS_QUIVER_BROKEN_", "BLESSED_DIZANAS_QUIVER_BROKEN_", "DIZANAS_QUIVER_L_BROKEN_", "BLESSED_DIZANAS_QUIVER_L_BROKEN_"];
  for (const [at, marker] of [[LOW, "kept"], [LUMBRIDGE, "grave"], [DEEP, "grave"]]) {
    const f = await alone(t, { at, give: (player) => names.forEach((name) => carry(name)(player)) });
    const { items } = await screen(f);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    const all = names.map((name) => nameOf(I[name])).sort();
    assert.deepEqual(items, Object.fromEntries(all.map((name) => [name, marker])), `at ${at}`);
    const { held, grave } = byMonster(f);
    assert.deepEqual([held, grave.sort()], marker === "kept" ? [all, []] : [[], all], `at ${at}`);
  }
});

test("an Ultimate Ironman keeps no broken Dizana's quiver in a monster's kill", async (t) => {
  const f = await alone(t, { at: LOW, give: carry("DIZANAS_QUIVER") });
  f.victim.player.setAttribute("ironman:mode", "ultimate");
  const { items } = await screen(f);
  f.victim.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual(items, { [nameOf(I.DIZANAS_QUIVER)]: "lost" });
  const { held, floor: left } = byMonster(f);
  assert.deepEqual(held, []);
  assert.ok(left.some(([name]) => name === nameOf(I.DIZANAS_QUIVER_BROKEN_)), "on the floor, broken");
});

test("a Dizana's quiver among the kept items is shown and stays whole in a monster's kill above level 20", async (t) => {
  const f = await alone(t, { at: DEEP, skulled: false, give: carry("DIZANAS_QUIVER") });
  const { top, items } = await screen(f);
  f.victim.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual([top, items], [[nameOf(I.DIZANAS_QUIVER)], {}]);
  assert.deepEqual(byMonster(f).held, top);
});

/** The toggles as the client gets them (the Wilderness level's, the PvP one's), and what three of the pack's items are marked. */
const opening = async (f, toggles) => {
  const { toggles: [, , level, byPlayer], items } = await screen(f, toggles);
  f.victim.player.getPacketSender().sendInterfaceRemoval();
  return [level, byPlayer, items["Abyssal whip"], items["Infernal cape"], items["Infernal cape (l)"]];
};
const IN_GRAVE = ["grave", "grave", "kept"], BELOW_20 = ["lost", "downgraded", "downgraded"], ABOVE_20 = ["lost", "lost", "downgraded"];

test("the screen opens with the player's kill on for the 30 seconds in which any death would be one", async (t) => {
  const at = async (go, after) => {
    const f = await fight(t);
    hit(f.killer, f.victim, 40);
    go(f);
    ticks(after);
    return opening(f);
  };
  // In the Wilderness, then after leaving it: "a PvP death under 20 Wilderness".
  assert.deepEqual(await at((f) => part(f), WINDOW), [0, 1, ...BELOW_20]);
  assert.deepEqual(await at((f) => part(f), WINDOW + 1), [0, 0, ...IN_GRAVE]);
  assert.deepEqual(await at((f) => part(f, DEEP), WINDOW), [0, 1, ...ABOVE_20]);
  assert.deepEqual(await at((f) => leave(f), WINDOW), [0, 1, ...BELOW_20]);
  assert.deepEqual(await at((f) => leave(f), WINDOW + 1), [0, 0, ...IN_GRAVE]);
  // Food ends it outside, as it does for the death.
  const fed = await fight(t);
  hit(fed.killer, fed.victim, 40);
  leave(fed);
  await eat(fed);
  assert.deepEqual(await opening(fed), [0, 0, ...IN_GRAVE]);
  // Turned off, it shows a monster's kill without the fight. The next opening starts from the fight again.
  const hurt = await fight(t);
  hit(hurt.killer, hurt.victim, 40);
  assert.deepEqual(await opening(hurt, [2]), [0, 0, ...IN_GRAVE]);
  assert.deepEqual(await opening(hurt), [0, 1, ...BELOW_20]);
});

test("with the player's kill turned on the losses are those of the ground's level, and of level 1 where it has none", async (t) => {
  for (const [at, toggles, ...expected] of [[LUMBRIDGE, [2], 0, 1, ...BELOW_20], [LUMBRIDGE, [3], 21, 0, ...IN_GRAVE], [LUMBRIDGE, [3, 2], 21, 1, ...ABOVE_20],
    [LOW, [2], 0, 1, ...BELOW_20], [DEEP, [2], 0, 1, ...ABOVE_20], [DEEP, [], 0, 0, ...IN_GRAVE]]) {
    assert.deepEqual(await opening(await alone(t, { at }), toggles), expected, `at ${at}, toggles ${toggles}`);
  }
});

test("the markers of a live recording with the player's kill on (rsprox 1463)", async (t) => {
  const give = (player) => {
    for (const id of [I.BARROWS_GLOVES, I.INFERNAL_MAX_CAPE_L_, I.DIVINE_SUPER_COMBAT_POTION_4_]) player.getInventory().addItem(new core.Item(id, 1));
  };
  const f = await alone(t, { at: EDGEVILLE, give });
  for (const toggles of [[2], [2, 3]]) {
    assert.deepEqual((await screen(f, toggles)).items,
      { "Barrows gloves": "lost", "Infernal max cape (l)": "downgraded", "Divine super combat potion(4)": "lost" }, `toggles ${toggles}`);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
  }
});

/** What a death to nobody in the caves, a PvP one without a grave, leaves of these: the client's words for the marker, up to level 20 and above it. */
const LEFT = {
  MAX_CAPE: [["kept", "Max cape"], ["kept", "Max cape"]],
  INFERNAL_CAPE_L_: [["downgraded", "Infernal cape (l) (broken)"], ["downgraded", "Infernal cape (l) (mangled)"]],
  BONECRUSHER_NECKLACE: [["downgraded", "Bonecrusher"], ["downgraded", "Bonecrusher"]],
  VESTAS_CHAINBODY_BH_: [["downgraded", "Vesta's chainbody (bh)(inactive)"], ["downgraded", "Vesta's chainbody (bh)(inactive)"]],
  INFERNAL_HARPOON_OR_: [["kit lost", "Infernal harpoon"], ["lost"]],
  INFERNAL_PICKAXE_OR_: [["kit lost", "Infernal pickaxe"], ["kit lost", "Infernal pickaxe"]],
  VOID_KNIGHT_ROBE_OR_: [["kit lost", "Void knight robe (broken)"], ["lost"]],
  FIGHTER_TORSO_OR_: [["downgraded", "Fighter torso (broken)", "Bounty hunter ornament kit"], ["lost", "Bounty hunter ornament kit"]],
  ARMADYL_GODSWORD_OR_: [["lost"], ["lost"]],
};
/** What a player's kill sends to the grave instead. */
const TO_GRAVE = ["Bonecrusher", "Bounty hunter ornament kit", "Infernal harpoon", "Infernal pickaxe"];
for (const [column, at] of [SOUTH, REVENANTS].entries()) {
  test(`the screen says how an item stays with the player, at ${at}`, async (t) => {
    const give = (player) => { for (const id of Object.keys(LEFT)) carry(id)(player); };
    const expected = Object.fromEntries(Object.entries(LEFT).map(([id, columns]) => [nameOf(I[id]), columns[column][0]]));
    const stays = Object.values(LEFT).flatMap((columns) => columns[column].slice(1)).sort();
    const f = await alone(t, { at, give });
    assert.deepEqual((await screen(f)).items, expected);
    const theirs = await screen(f, [2]);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    for (const [id, { [column]: [marker, main] }] of Object.entries(LEFT)) if (marker !== "lost" && TO_GRAVE.includes(main)) expected[nameOf(I[id])] = "grave";
    assert.deepEqual(theirs.items, expected, "a player's kill there");
    const nobody = byMonster(f);
    assert.deepEqual([nobody.held, nobody.grave], [stays, []]);
    const { held, grave } = await byPlayer(t, { at, give });
    assert.deepEqual([held, grave], [stays.filter((name) => !TO_GRAVE.includes(name)), stays.filter((name) => TO_GRAVE.includes(name))]);
  });
}

/** What one of an item adds to the risk value: an untradeable counts at what it is made of (tests/death-screen-risk-value.test.cjs). */
function value(name) {
  const query = { itemId: I[name], worth: null };
  const item = new core.Item(I[name], 1);
  if (!item.isTradeable()) PM.emitCustomEvent("gravestones:risk-worth", query);
  return query.worth ?? core.PlayerDeathTask.keepValue(item);
}

test("the grave fee and the risk value of an item that comes apart are those of its parts", async (t) => {
  for (const [name, inGrave, lost] of [["BONECRUSHER_NECKLACE", "BONECRUSHER", ["DRAGONBONE_NECKLACE", "HYDRA_TAIL"]],
    ["INFERNAL_HARPOON_OR_", "INFERNAL_HARPOON", ["TRAILBLAZER_TOOL_ORNAMENT_KIT"]]]) {
    const f = await alone(t, { at: LOW, give: carry(name) });
    const { items, fees, risk } = await screen(f, [2]);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    const label = nameOf(I[name]), fee = { player: f.victim.player, items: [{ id: I[inGrave], amount: 1 }], fee: 0 };
    PM.emitCustomEvent("gravestones:fee", fee);
    assert.deepEqual([items, fees, risk], [{ [label]: "grave" }, { [label]: fee.fee }, [inGrave, ...lost].reduce((sum, part) => sum + value(part), 0)]);
    const { held, grave, floor: left } = await byPlayer(t, { at: LOW, give: carry(name) });
    assert.deepEqual([held, grave, left.map(([item]) => item)], [[], [nameOf(I[inGrave])], [...lost.map((part) => nameOf(I[part])), "Bones"].sort()], name);
  }
  // One the killer gets whole: an upgraded staff's staff and orb.
  const f = await alone(t, { at: LOW, give: carry("VOLATILE_NIGHTMARE_STAFF") });
  assert.equal((await screen(f, [2])).risk, value("NIGHTMARE_STAFF") + value("VOLATILE_ORB"));
});

test("the risk value leaves out a part that stays with the player, and counts an untradeable kit in the grave", async (t) => {
  for (const [at, name, lost, kept] of [
    [LOW, "DARK_BOW_BH_", ["DARK_BOW"], ["DARK_BOW_IMBUE_SCROLL"]],
    [REVENANTS, "OSMUMTENS_FANG_OR_", ["OSMUMTENS_FANG"], ["CURSED_PHALANX"]],
  ]) {
    const f = await alone(t, { at, give: carry(name) });
    assert.equal((await screen(f, at === LOW ? [2] : [])).risk, lost.reduce((sum, part) => sum + value(part), 0), name);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    const { held } = at === LOW ? await byPlayer(t, { at, give: carry(name) }) : byMonster(f);
    assert.deepEqual(held, kept.map((part) => nameOf(I[part])), name);
  }
  // Broken, so at its repair, with the untradeable kit its grave gets.
  const f = await alone(t, { at: LOW, give: carry("FIGHTER_TORSO_OR_") });
  const { risk } = await screen(f, [2]);
  f.victim.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(risk, 150_000 + value("BOUNTY_HUNTER_ORNAMENT_KIT"));
  assert.deepEqual((await byPlayer(t, { at: LOW, give: carry("FIGHTER_TORSO_OR_") })).grave, ["Bounty hunter ornament kit"]);
});

test("the risk value counts the tradeable parts of an item that stays, and beside a repair", async (t) => {
  const [trailblazer, shattered] = [I.TRAILBLAZER_TOOL_ORNAMENT_KIT, I.SHATTERED_RELICS_VOID_ORNAMENT_KIT];
  // Its loot from the same death: coins, and a kit. The coins of Bounty Hunter armour are its cost, and count once.
  for (const [name, coins, kit] of [["INFERNAL_HARPOON_OR_", 0, trailblazer], ["VOID_KNIGHT_ROBE_OR_", 180_000, shattered], ["VESTAS_CHAINBODY_BH_", 5_000_000, null]]) {
    const f = await alone(t, { at: SOUTH, give: carry(name) });
    const price = kit === null ? 0 : core.PlayerDeathTask.keepValue(new core.Item(kit, 1));
    if (kit !== null) assert.ok(price > 0, "the kit has a price");
    assert.equal((await screen(f)).risk, coins + price, name);
    f.victim.player.getPacketSender().sendInterfaceRemoval();
    const { floor: left } = await byPlayer(t, { at: SOUTH, give: carry(name) });
    assert.deepEqual(left.filter(([item]) => item !== "Bones"), [...(coins ? [["Coins", coins]] : []), ...(kit === null ? [] : [[nameOf(kit), 1]])], name);
  }
});

test("a league whose Wilderness kills are PvM deaths, or cost nothing, opens on the grave after a player's hit", async (t) => {
  for (const type of [2, 4]) {
    const f = await fight(t);
    league(f, type);
    hit(f.killer, f.victim, 40);
    assert.equal((await opening(f))[1], 0, `league ${type}`);
  }
});

test("a PvP world's dangerous ground opens on a player's kill once there is a fight, whenever it was", async (t) => {
  const everywhere = [0, 1, 2, 3].map((z) => new core.Boundary(0, 0x3fff, 0, 0x3fff, z));
  WORLD_ZONE_BOUNDARIES.pvp.push(...everywhere);
  t.after(() => { WORLD_ZONE_BOUNDARIES.pvp.splice(WORLD_ZONE_BOUNDARIES.pvp.indexOf(everywhere[0]), everywhere.length); });
  // rsprox 2510, world 539: nobody fighting.
  assert.deepEqual(await opening(await alone(t, { at: outside })), [0, 0, ...IN_GRAVE]);
  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  f.victim.player.moveTo(new core.Location(...outside));
  ticks(WINDOW + 10);
  assert.deepEqual(await opening(f), [0, 1, ...BELOW_20]);
});

test("opening the screen changes nothing about the death that follows", async (t) => {
  const f = await fight(t);
  hit(f.killer, f.victim, 40);
  part(f);
  await opening(f, [2, 3]);
  ticks(WINDOW + 1);
  assert.deepEqual(die(f), PVM, "30 seconds later");
  const early = await fight(t);
  hit(early.killer, early.victim, 40);
  leave(early);
  await opening(early);
  assert.deepEqual(die(early), PVP, "within them");
});

/** Whoever dies: their account mode, a skull and Protect Item. */
const WHO = {
  "a player": {}, "a skulled one": { skulled: true }, "one with Protect Item": { prayer: true }, "a skulled one with Protect Item": { skulled: true, prayer: true },
  "an Ironman": { mode: "ironman" }, "a skulled Hardcore Ironman with Protect Item": { mode: "hardcore", skulled: true, prayer: true }, "an Ultimate Ironman": { mode: "ultimate" },
};
async function comeBack(t, f, at) {
  ticks(17);
  await f.victim.connection.dispatch([{ type: "logout" }]);
  ticks(2);
  await new Promise((resolve) => setImmediate(resolve));
  const { name } = f.victim;
  assert.equal(World.getPlayerByName(name) ?? null, null, "gone");
  f.victim = await enter(t, at, { name, skulled: f.who.skulled ?? false, save: GameConstants.PLAYER_PERSISTENCE.load(name) });
}
/** Where they are when they open the screen, after the hit: the switch for a player's kill, and how they got there. */
const WHEN = {
  "in the fight": [1, () => {}],
  "in the fight, above level 20": [1, (f) => part(f, DEEP)],
  "just after it": [1, (f) => part(f), WINDOW - 10],
  "long after it": [0, (f) => part(f), WINDOW + 10],
  "just after it, in the Revenant Caves": [1, (f) => part(f, SOUTH), WINDOW - 10],
  "long after it, in the Revenant Caves": [0, (f) => part(f, SOUTH), WINDOW + 10],
  "over the edge": [1, (f) => leave(f), WINDOW - 10],
  "over the edge, long after it": [0, (f) => leave(f), WINDOW + 10],
  "over the edge and back": [1, (f) => { leave(f); part(f); }, 20],
  "over the edge, after a logout": [0, (f, t) => { leave(f); return comeBack(t, f, EDGEVILLE); }],
  "in the Wilderness, after a logout": [0, (f, t) => { part(f); return comeBack(t, f, LOW); }],
};
for (const [when, [byPlayer, go, after = 0]] of Object.entries(WHEN)) {
  test(`the screen shows what a death right then does: ${when}`, async (t) => {
    const all = [];
    for (const [name, who] of Object.entries(WHO)) all.push({ ...await fight(t, { skulled: who.skulled ?? false }), who, name });
    for (const f of all) {
      if (f.who.mode) f.victim.player.setAttribute("ironman:mode", f.who.mode);
      carry("GHOSTSPEAK_AMULET")(f.victim.player); // untradeable, and nothing breaks it
      hit(f.killer, f.victim, 40);
    }
    for (const f of all) await go(f, t);
    ticks(after);
    const shown = {}, happened = {};
    for (const f of all) {
      const { player } = f.victim;
      if (f.who.mode) player.setAttribute("ironman:mode", f.who.mode);
      if (f.who.prayer) {
        player.getSkillManager().setMaxLevels(core.Skill.PRAYER, 99, false).setCurrentLevel(core.Skill.PRAYER, 99, false);
        core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_ITEM);
      }
      const { toggles, top, items } = await screen(f);
      player.getPacketSender().sendInterfaceRemoval();
      assert.deepEqual(toggles, [f.who.skulled ? 1 : 0, f.who.prayer ? 1 : 0, 0, byPlayer], f.name);
      shown[f.name] = { ...items, ...Object.fromEntries(top.map((name) => [name, "kept"])) };
    }
    for (const f of all) f.victim.player.setHitpoints(0);
    ticks(9);
    for (const f of all) {
      const { player } = f.victim;
      const held = [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()].map((item) => nameOf(item.getId()));
      const grave = (player.getAttribute("gravestones:grave")?.items ?? []).map((item) => nameOf(item.id));
      happened[f.name] = Object.fromEntries(Object.keys(shown[f.name]).map((name) => [name, held.includes(name) ? "kept"
        : held.some((left) => left === `${name} (broken)` || left === `${name} (mangled)`) ? "downgraded" : grave.includes(name) ? "grave" : "lost"]));
    }
    assert.equal(Object.keys(shown["a player"]).length, 6, "every item is on the screen");
    assert.deepEqual(shown, happened);
  });
}
