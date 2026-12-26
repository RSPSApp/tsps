// Demonic Pacts relics that deal damage outside an attack, through the real combat and hit queue:
// what they take is credited to their owner, and they hit only what their owner may attack.
// Damage a Demonic Pacts relic deals outside an attack is credited to its owner through the real
// hit queue, so a kill is theirs (loot, kill count, tasks): Flask of Fervour's explosions.
// On another player it is an attack of the owner's: the skull, and the other's right to hit back.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs"); // first: its saves are its own
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 2100;
/** The hit queues' cycle, one a turn (HitQueue.process skips a cycle it has run). */
let cycle = 1000000;
const AT = [1605, 3076, 0]; // single-way combat
const WILDERNESS = [3240, 3640]; // multi-way combat
const FLASK_OF_FERVOUR = { 7: 3 };
/** Every player's death as it begins: [who, their killer]. */
const deaths = [];
const nameOf = (player) => player?.getUsername() ?? null;

before(async () => {
  GameConstants.setWorldProfile("league");
  let api;
  ({ core, api } = await World.start([WILDERNESS], { questsDone: false }));
  api.onCustomEvent("player:death-began", ({ player, killer }) => deaths.push([nameOf(player), nameOf(killer)]));
});
after(() => World.stop());

function pactsCharacter(t, relics) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`credit${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...AT));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:relics", relics);
  player.moveTo(new core.Location(...AT));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection };
}

test("Flask of Fervour: an explosion's kill of an untouched NPC is the flask owner's", async (t) => {
  const f = pactsCharacter(t, FLASK_OF_FERVOUR);
  f.player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99);
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  const id = [...Array(20000).keys()].find((each) => {
    const npc = core.CacheDefinitions.getNpc(each);
    return npc?.name === "Chicken" && (npc.actions ?? []).includes("Attack");
  });
  const chicken = core.NPC.create(id, new core.Location(AT[0] + 1, AT[1], 0));
  core.World.getNpcs().add(chicken);
  t.after(() => core.World.getNpcs().remove(chicken));
  f.player.getLocalNpcs = () => [chicken];
  const flask = core.ItemIdentifiers.FLASK_OF_FERVOUR;
  f.player.getInventory().add(new core.Item(flask), true);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: flask, option: "Activate", optionIndex: 1 }]);
  f.connection.processTurnPackets();
  let killer = null;
  for (let tick = 0; tick < 8 && !killer; tick++) {
    core.TaskManager.process();
    cycle++;
    for (const npc of core.World.getNpcs()) npc?.getCombat?.().getHitQueue?.().process?.(cycle);
    if (chicken.getHitpoints() <= 0) killer = chicken.getCombat().getKiller(false);
  }
  assert.equal(chicken.getHitpoints(), 0, "the explosion kills the chicken");
  assert.equal(killer, f.player, "its killer is the flask's owner");
});

test("Flask of Fervour: the recoil pact adds 1% of the owner's defence bonuses to each explosion, but not to a reduced one", async (t) => {
  const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
  const node = Pacts.nodes.find((each) => each.varbit === "talent_defence_recoil_scaling").index;
  const NIGHTMARE = 9416; // Phosani's
  const flask = core.ItemIdentifiers.FLASK_OF_FERVOUR;
  t.mock.method(core.CombatFactory, "canAttackByPolicy", () => core.CanAttackResponse.CAN_ATTACK);
  for (const pacts of [[node], []]) {
    const f = pactsCharacter(t, FLASK_OF_FERVOUR);
    f.player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99);
    Pacts.save(f.player, pacts);
    f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(core.ItemIdentifiers.RUNE_PLATEBODY));
    core.BonusManager.update(f.player);
    const defence = f.player.getBonusManager().getDefenceBonus().reduce((sum, each) => sum + each, 0);
    assert.ok(defence >= 200, `defence bonuses ${defence}`);
    const taken = [core.NpcIdentifiers.GOBLIN, NIGHTMARE].map((id) => {
      const npc = core.NPC.create(id, new core.Location(AT[0] + 1, AT[1], 0));
      core.World.getNpcs().add(npc);
      t.after(() => core.World.getNpcs().remove(npc));
      npc.setHitpoints(5000);
      npc.taken = [];
      npc.getCombat().getHitQueue().addPendingDamage = (hits) => npc.taken.push(...hits.map((hit) => hit.getDamage()));
      return npc;
    });
    f.player.getLocalNpcs = () => taken;
    f.player.getInventory().add(new core.Item(flask), true);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: flask, option: "Activate", optionIndex: 1 }]);
    f.connection.processTurnPackets();
    for (let tick = 0; tick < 6; tick++) core.TaskManager.process();
    const bonus = pacts.length ? Math.floor(defence / 100) : 0;
    assert.deepEqual(taken.map((npc) => npc.taken), [Array(3).fill(59 + bonus), Array(3).fill(9)]);
  }
});

/** A league character (Demonic Pacts by default) in the world itself (World.tick), in the Wilderness, `east` tiles from the first. */
function inWilderness(t, east, relics = {}, league = 6, [x, y] = WILDERNESS) {
  const player = World.player(t, [x + east, y]);
  player.setProfile("league");
  player.setAttribute("league:type", league);
  player.setAttribute("league:relics", relics);
  return player;
}

/** The flask's real Activate. */
async function activateFlask(player) {
  const flask = core.ItemIdentifiers.FLASK_OF_FERVOUR;
  player.getInventory().adds(flask, 1);
  await World.clickItem(player, flask, "Activate");
}

test("Flask of Fervour: an explosion's kill of another player is the flask owner's", async (t) => {
  const [owner, victim] = [inWilderness(t, 0, FLASK_OF_FERVOUR), inWilderness(t, 2)];
  World.tick(2);
  victim.setHitpoints(4);
  for (const item of ["ABYSSAL_WHIP", "RUNE_SCIMITAR", "RUNE_2H_SWORD", "BRONZE_DAGGER"]) victim.getInventory().adds(core.ItemIdentifiers[item], 1); // three are kept
  const addDamage = t.mock.method(victim.getCombat(), "addDamage");
  deaths.length = 0;
  await activateFlask(owner);
  assert.ok(World.until(() => deaths.length > 0, 8), "an explosion kills them");
  assert.deepEqual(deaths, [[nameOf(victim), nameOf(owner)]]);
  assert.deepEqual(addDamage.mock.calls.map(({ arguments: [from, damage] }) => [nameOf(from), damage]), [[nameOf(owner), 4]], "for what they had left, once");
  assert.ok(World.until(() => owner.messages.includes("Congratulations! Your highest killstreak is now 1."), 12), owner.messages.at(-1));
  // The league's rule for a player's kill in the Wilderness (Wiki): the grave moves to the respawn point.
  const grave = victim.getAttribute("gravestones:grave");
  assert.ok(grave && !core.Wilderness.isInLocation(new core.Location(grave.x, grave.y, grave.z)), `the grave: ${JSON.stringify(grave)}`);
});

test("Flask of Fervour: an explosion counts for its owner only as far as it takes another player's hitpoints", async (t) => {
  const [owner, shielded, healed] = [inWilderness(t, 0, FLASK_OF_FERVOUR), inWilderness(t, -2, FLASK_OF_FERVOUR), inWilderness(t, 3)];
  const byOwner = [];
  for (const player of [shielded, healed]) {
    const { addDamage } = player.getCombat();
    t.mock.method(player.getCombat(), "addDamage", function (from, damage) {
      if (from === owner && damage > 0) byOwner.push([nameOf(player), damage]); // names: a failure prints them
      return addDamage.call(this, from, damage);
    });
  }
  World.tick(2);
  World.wear(healed, "PHOENIX_NECKLACE");
  healed.setHitpoints(25);
  await activateFlask(owner);
  await activateFlask(shielded); // its own flask makes every hit on them 0 for four ticks
  // A hit just before the first explosion takes the wearer to 15: the necklace heals them, and what else was coming is dropped.
  healed.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(10, core.HitMask.RED)]);
  assert.ok(World.until(() => healed.getEquipment().get(core.Equipment.AMULET_SLOT).getId() <= 0, 3), "the necklace is used");
  assert.deepEqual(byOwner, [], "the first explosion took nothing from either");
  assert.ok(World.until(() => shielded.getHitpoints() < 99, 8), "the last one comes after the shield");
  assert.deepEqual(byOwner.filter(([name]) => name === nameOf(shielded)), [[nameOf(shielded), 99 - shielded.getHitpoints()]], "and is the only one that counts");
});

const CALLISTO = 6609; // a Wilderness boss: his loot goes by who had hurt him as his last hitpoints went
/** What `player` does to a boss beside them, and nothing else of theirs takes hitpoints from him. */
const LONE_BLOWS = {
  "a Flask of Fervour explosion": { league: 6, relics: FLASK_OF_FERVOUR, strike: activateFlask },
  "a Thunder khopesh's bolt": {
    league: 5,
    async strike(player, boss) {
      World.wear(player, 30388); // its own id: others share the name
      World.fixDice(player, boss, [0, 0]); // the special's own two hits, which land three ticks before the bolt
      World.armSpecial(player);
      const attack = boss.getCurrentDefinition().getActions().indexOf("Attack") + 1;
      await World.send(player, { type: "npc_option", index: boss.getIndex(), clickType: attack });
      assert.ok(World.until(() => player.getSpecialPercentage() < 100, 12), player.messages.at(-1));
      player.getCombat().reset();
      World.tick(1);
    },
  },
  "a Sunlight spear's Sol Slam": {
    league: 5,
    async strike(player) {
      World.wear(player, "SUNLIGHT_SPEAR");
      require("../plugins/modes/gridmaster/Weapons.GridMaster").setStacks(player, 20);
      core.CombatSpecial.activate(player); // instant
    },
  },
};
for (const [what, { league, relics, strike }] of Object.entries(LONE_BLOWS)) {
  test(`${what} that kills a Wilderness boss alone leaves its loot for who dealt it`, async (t) => {
    const player = inWilderness(t, 0, relics);
    player.setAttribute("league:type", league);
    const boss = core.NPC.create(CALLISTO, new core.Location(WILDERNESS[0] + 1, WILDERNESS[1] + 1, 0));
    core.World.getNpcs().add(boss);
    t.after(() => { if (boss.isRegistered()) core.World.getNpcs().remove(boss); });
    player.getLocalNpcs = () => (boss.isRegistered() ? [boss] : []);
    World.tick(2);
    boss.setHitpoints(5);
    await strike(player, boss);
    assert.equal(boss.getHitpoints(), 5, "the blow is still to come");
    const { addPendingDamage } = boss.getCombat().getHitQueue();
    t.mock.method(boss.getCombat().getHitQueue(), "addPendingDamage", function (hits) {
      for (const hit of hits) if (hit.getSource() === player) hit.setDamage(40); // only the dice are fixed
      return addPendingDamage.call(this, hits);
    });
    const loot = () => core.World.getItems().filter((each) => !each.isPendingRemoval() && each.getOwner() === player.getUsername())
      .map((each) => each.getItem().getId());
    assert.ok(World.until(() => boss.getHitpoints() === 0, 12), `the blow lands: ${player.messages.at(-1)}`);
    assert.ok(World.until(() => !boss.isRegistered() || loot().length > 0, 20), "he falls");
    World.tick(2);
    assert.ok(loot().includes(core.ItemIdentifiers.BIG_BONES), `loot: ${loot()}`);
    assert.ok(player.messages.some((line) => line.includes("Callisto kill count is: <col=ff0000>1<")), player.messages.at(-1));
  });
}

const SKULL_TICKS = 3000; // 30 minutes
/** The skull a player got (or restarted) within the last few ticks: its time runs on every tick. */
const freshlySkulled = (player) => player.getSkullTimer() > SKULL_TICKS - 20;
const clickAttack = (target) => ({ type: "player_option", index: target.getIndex(), option: 1 });
/** Fire Strike's own click on a player, with the runes in the attacker's inventory. */
function castFireStrike(target, attacker) {
  for (const rune of core.CombatSpells.FIRE_STRIKE.itemsRequired(attacker) ?? []) attacker.getInventory().adds(rune.getId(), rune.getAmount() * 10);
  const spell = core.CacheDefinitions.getSpellByName("Fire Strike");
  return { type: "spell_on_player", targetIndex: target.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId };
}
/** `attacker` attacks `target` (Attack, or another `click` on them) and swings once; both stop. */
async function attackOnce(attacker, target, click = clickAttack) {
  const swung = () => attacker.getCombat().ticksSinceSwingAtPlayer() < 2;
  if (swung()) World.tick(2); // the last one
  await World.send(attacker, click(target, attacker));
  assert.ok(World.until(swung, 12), attacker.messages.at(-1));
  attacker.getCombat().reset();
  target.getCombat().reset();
}

test("Flask of Fervour: its explosion is an attack on the players it hits, so its owner is skulled and they may hit back", async (t) => {
  const [owner, victim, other] = [inWilderness(t, 0, FLASK_OF_FERVOUR), inWilderness(t, 2), inWilderness(t, 3)];
  World.tick(2);
  await activateFlask(owner);
  assert.deepEqual([owner.isSkulled(), other.logoutRefusal()], [false, null], "using it is no attack yet");
  assert.ok(World.until(() => victim.getHitpoints() < 99, 8), "the first explosion");
  assert.ok(freshlySkulled(owner), `skull time ${owner.getSkullTimer()}`);
  World.tick(8);
  assert.deepEqual([victim, other].map((player) => player.getHitpoints()), [99 - 3 * 29, 99 - 3 * 29], "all three explosions");
  assert.equal(owner.messages.filter((line) => line === "You've been skulled!").length, 1, "said once");
  assert.match(String(other.logoutRefusal()), /end of combat/, "and they can't log out at once, as after any attack");
  await attackOnce(victim, owner);
  assert.deepEqual([victim, other].map((player) => player.isSkulled()), [false, false], "hitting back is free");
});

test("Flask of Fervour: an explosion holds the logout of a player on an agility obstacle too, where it waits", async (t) => {
  const LOG_START = [3002, 3945]; // the Wilderness course's log balance
  const [owner, victim] = [inWilderness(t, -3, FLASK_OF_FERVOUR, 6, [LOG_START[0], LOG_START[1] + 1]), inWilderness(t, 0, {}, 6, LOG_START)];
  World.tick(3);
  t.mock.method(Math, "random", () => 0.3); // over the log
  await World.send(victim, { type: "object_option", id: core.ObjectIdentifiers.LOG_BALANCE_23, x: 3001, y: 3945, clickType: 1 });
  assert.ok(World.until(() => victim.getCombat().isHeldStall(), 8), victim.messages.at(-1));
  victim.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1, core.HitMask.RED).setSource(owner).markCreditsSource()]);
  World.tick(1);
  assert.deepEqual([victim.getHitpoints(), victim.logoutRefusal()], [99, null], "damage that is no attack waits too and holds nothing");
  await activateFlask(owner);
  World.tick(5);
  assert.deepEqual([victim.getCombat().isHeldStall(), victim.getHitpoints(), freshlySkulled(owner)], [true, 99, true], "on the log, the hits wait");
  assert.match(String(victim.logoutRefusal()), /end of combat/);
});

test("Flask of Fervour: hitting only the player who attacked first gives no skull; a bystander in reach does", async (t) => {
  const [owner, aggressor] = [inWilderness(t, 0, FLASK_OF_FERVOUR), inWilderness(t, 1)];
  const bystander = inWilderness(t, 12);
  World.tick(2);
  await attackOnce(aggressor, owner);
  assert.ok(freshlySkulled(aggressor), "who attacked first has the skull");
  await activateFlask(owner);
  assert.ok(World.until(() => aggressor.getHitpoints() < 99, 8), "the first explosion");
  assert.equal(owner.isSkulled(), false);
  bystander.moveTo(new core.Location(WILDERNESS[0] - 1, WILDERNESS[1], 0));
  assert.ok(World.until(() => bystander.getHitpoints() < 99, 8), "a later one reaches the bystander");
  assert.ok(freshlySkulled(owner));
});

test("Flask of Fervour: a skulled owner's 30 minutes start again; no player hit, no skull", async (t) => {
  const [owner, victim] = [inWilderness(t, 0, FLASK_OF_FERVOUR), inWilderness(t, 2)];
  World.tick(2);
  owner.setSkullTimer(100);
  await activateFlask(owner);
  assert.ok(World.until(() => victim.getHitpoints() < 99, 8), "the first explosion");
  assert.ok(freshlySkulled(owner), `skull time ${owner.getSkullTimer()}`);

  const [careful, spared] = [inWilderness(t, 20, FLASK_OF_FERVOUR), inWilderness(t, 22)];
  careful.getPacketSender().sendVarbit(13131, 1); // PK Skull Prevention
  World.tick(2);
  await activateFlask(careful);
  World.tick(8);
  assert.equal(spared.getHitpoints(), 99, "the setting spares who would give a skull");
  assert.equal(careful.isSkulled(), false);
});

test("Flask of Fervour: in single-way combat an explosion doesn't let its owner join a fight", async (t) => {
  const [owner, aggressor, target] = [0, 1, 2].map((east) => inWilderness(t, east, FLASK_OF_FERVOUR, 6, [3100, 3600]));
  World.tick(2);
  await attackOnce(aggressor, target);
  const join = async () => {
    owner.messages.length = 0;
    await World.send(owner, clickAttack(aggressor));
    World.tick(2);
    assert.ok(owner.messages.includes(`Someone else is already fighting ${aggressor.getUsername()}.`), owner.messages.join(" | "));
    assert.equal(owner.getCombat().ticksSinceSwingAtPlayer(), Infinity, "no swing");
  };
  await join();
  await activateFlask(owner);
  assert.ok(World.until(() => aggressor.getHitpoints() < 99, 8), "the first explosion");
  await join();
});

for (const [name, league, relics, click] of [
  ["Exploding Attacks", 2, { 5: 2 }, clickAttack],
  ["Superior Sorcerer's splash", 4, { 3: 3 }, castFireStrike],
]) {
  test(`${name}: a bystander it hits is attacked, so a player who only hit back is skulled for it`, async (t) => {
    const [player, aggressor, bystander] = [inWilderness(t, 0, relics, league), inWilderness(t, 1), inWilderness(t, 12)];
    World.tick(2);
    await attackOnce(aggressor, player);
    World.tick(4);
    World.fixDice(player, aggressor, [8, 8]);
    await attackOnce(player, aggressor, click);
    World.tick(6);
    assert.ok(aggressor.getHitpoints() < 99);
    assert.equal(player.isSkulled(), false, "hitting back is free");
    bystander.moveTo(new core.Location(WILDERNESS[0] + 2, WILDERNESS[1], 0));
    World.tick(1);
    await attackOnce(player, aggressor, click);
    assert.ok(World.until(() => bystander.getCombat().getAttacker() === player, 8), "the bystander is hit too");
    assert.ok(freshlySkulled(player), `skull time ${player.getSkullTimer()}`);
    await attackOnce(bystander, player);
    assert.equal(bystander.isSkulled(), false, "the bystander may hit back");
  });
}

const LUMBRIDGE = [3222, 3218];
const CARRIED = ["ABYSSAL_WHIP", "RUNE_2H_SWORD", "RUNE_SCIMITAR", "BRONZE_DAGGER", "IRON_DAGGER"]; // three are kept without a skull
/** What a player may have been hurt by in the Wilderness: `hurt` has `other` do it to `victim`, and nothing else. */
const HURTS = {
  "an ordinary attack": { async hurt(other, victim) {
    World.fixDice(other, victim, [20]);
    await attackOnce(other, victim);
  } },
  "a Flask of Fervour explosion": { relics: FLASK_OF_FERVOUR, hurt: activateFlask },
  "a Thunder khopesh's bolt": { league: 5, async hurt(other, victim, t) {
    const target = inWilderness(t, 1, {}, 5); // the attack's; the bolt's 3x3 takes in the victim as well
    World.wear(other, 30388); // its own id: others share the name
    World.fixDice(other, target, [5, 5]);
    World.armSpecial(other);
    t.mock.method(Math, "random", () => 0.4);
    await attackOnce(other, target);
  } },
  // Its damage is no attack of its wearer's; here the victim attacked first, so nothing of theirs is kept.
  "a ring of recoil": { counts: false, async hurt(other, victim) {
    World.wear(other, "RING_OF_RECOIL");
    World.fixDice(victim, other, [40]);
    await attackOnce(victim, other);
  } },
};
/** `victim`, hurt that way, leaves the Wilderness and falls there to nobody: what is in their grave, and on the ground for `other`. */
async function diesOutside(t, { league = 6, relics, hurt }) {
  const [other, victim] = [inWilderness(t, 0, relics, league), inWilderness(t, 2, {}, league)];
  for (const item of CARRIED) victim.getInventory().adds(core.ItemIdentifiers[item], 1);
  World.tick(2);
  await hurt(other, victim, t);
  assert.ok(World.until(() => victim.getHitpoints() < 99, 12), "hurt");
  t.mock.restoreAll();
  assert.equal(victim.getCombat().damageMapContains(other), true, "by the other");
  victim.moveTo(new core.Location(...LUMBRIDGE, 0));
  assert.equal(core.Wilderness.isIn(victim), false);
  World.tick(20);
  victim.setHitpoints(0);
  World.tick(9);
  assert.equal(victim.isDyingReturn(), false, "the death is over");
  const names = (ids) => CARRIED.filter((name) => ids.includes(core.ItemIdentifiers[name]));
  return {
    grave: names((victim.getAttribute("gravestones:grave")?.items ?? []).map(({ id }) => id)),
    ground: names(core.World.getItems().filter((each) => !each.isPendingRemoval() && each.getOwner() === other.getUsername())
      .map((each) => each.getItem().getId())),
  };
}
for (const [what, { counts = true, ...how }] of Object.entries(HURTS)) {
  test(`${what} in the Wilderness, and a death outside it within 30 seconds: ${counts ? "the league's rule for a player's kill there" : "no attack, so the ground's own rule"}`, async (t) => {
    // That rule (Wiki, Areas/Wilderness): a death to a player is as one to a monster, so the items go to the grave.
    assert.deepEqual(await diesOutside(t, how), counts ? { grave: ["BRONZE_DAGGER", "IRON_DAGGER"], ground: [] } : { grave: [], ground: CARRIED });
  });
}

/** A Goblin beside the player, through the real NPC and world. */
function goblin(t, dx, dy) {
  const id = [...Array(20000).keys()].find((each) => {
    const npc = core.CacheDefinitions.getNpc(each);
    return npc?.name === "Goblin" && (npc.actions ?? []).includes("Attack");
  });
  const npc = core.NPC.create(id, new core.Location(AT[0] + dx, AT[1] + dy, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** The Minion whistle's real Blow: the minion beside its owner. */
async function blow(f) {
  const whistle = core.ItemIdentifiers.MINION_WHISTLE;
  f.player.getInventory().add(new core.Item(whistle), true);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === whistle);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId: whistle, option: "Blow", optionIndex: 1 }]);
  f.connection.processTurnPackets();
  // The world's loop adds a spawned NPC from its queue; here, at once.
  for (const npc of core.World.getAddNPCQueue().splice(0)) core.World.getNpcs().add(npc);
  const Minion = require("../plugins/modes/leaguerelics/Minion.LeagueRelics");
  const minion = Minion.minions.get(f.player);
  assert.ok(minion?.npc.isRegistered(), "the whistle summons the minion");
  return minion;
}

/** Turns of the world as far as these fights need: the tasks, then each NPC's hits due (by cycle). */
function turns(count, npcs) {
  for (let tick = 0; tick < count; tick++) {
    core.TaskManager.process();
    cycle++;
    for (const npc of npcs) npc.getCombat().getHitQueue().process(cycle);
  }
}

test("Minion: in single combat it never hits an NPC its owner is refused (held by another), and does hit one it may fight", async (t) => {
  const f = pactsCharacter(t, { 7: 2 });
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  const holder = goblin(t, 1, 0);
  const other = goblin(t, 0, 1);
  const minion = await blow(f);
  t.after(() => core.World.getNpcs().remove(minion.npc));
  t.mock.method(Math, "random", () => 0); // every Minion hit lands (its lowest, the min hit)
  // The holder's hit has landed on the owner in single combat, as a landed hit marks it (CombatFactory).
  holder.getCombat().attack(f.player);
  f.player.getCombat().setUnderAttack(holder);
  assert.ok(core.CombatFactory.isBeingAttacked(f.player), "the holder holds the owner");
  // The owner clicks Attack on the other: core refuses it and keeps it as the target to retry.
  f.player.getCombat().attack(other);
  assert.equal(core.CombatFactory.canAttackPermission(f.player, other), core.CanAttackResponse.ALREADY_UNDER_ATTACK);
  assert.equal(f.player.getCombat().getTarget(), other, "the refused target is kept");
  const hp = other.getHitpoints();
  turns(12, [holder, other]);
  assert.equal(other.getHitpoints(), hp, "the minion never touched the other goblin");
  assert.ok(minion.npc.isRegistered(), "the minion is still out");
  // Once the owner may fight it, the minion does.
  holder.getCombat().reset();
  core.World.getNpcs().remove(holder);
  f.player.getCombat().setUnderAttack(null);
  f.player.getCombat().attack(other);
  assert.equal(core.CombatFactory.canAttackPermission(f.player, other), core.CanAttackResponse.CAN_ATTACK);
  turns(12, [other]);
  assert.ok(other.getHitpoints() < hp, `the minion hits a target its owner may fight: ${other.getHitpoints()} of ${hp}`);
});
