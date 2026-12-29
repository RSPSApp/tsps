/**
 * The Lovakengj blast mine (https://oldschool.runescape.wiki/w/Blast_mine): Excavate a hard rock
 * with a chisel (43 Mining, 20 xp), Load the cavity with dynamite, Light it with a tinderbox
 * (50 Firemaking xp). Timings, animations, sounds and graphics follow the live recording rsprox_transcripts/228/00603
 * (normal world, Mining 99): Excavate is the chisel animation and the cavity appears seven ticks later with the xp;
 * Load plays the pickup animation and swaps a tick later; Light plays the torch animation and the lit rock burns for
 * seven ticks. It then explodes, hurting the lighter (12-13) when within a tile, turns into the destroyed rock for 69
 * ticks, and a tick later leaves one blasted ore on the tile in front of the rock; the ore disintegrates after
 * three minutes and on logout. What it washes into is rolled from
 * the Mining level held as it spawned (Wiki: boosts must be active then).
 * Deposit that in the ore sack; an operator washes it into noted ore (the levels needed are the
 * Wiki's, ten under mining them normally), with Mining xp per ore. "blast-mine:ore-collected" { player, itemId, amount }.
 * ponytail: roll weights below 99 and the messages but the tinderbox box and the disintegration are ours (the damage
 * of 12-13 is four samples at Hitpoints 99, the formula is unknown); no full sack, diary or prospector bonuses.
 */
const PlayerHitSounds = require("../combat/PlayerHitSounds.plugin");

// Cache names (gameval); resolved in register().
const ROCK_NAMES = ["blast_mining_wall_01", "blast_mining_wall_02"];
const CAVITY_NAMES = ["blast_mining_wall_chiseled_01", "blast_mining_wall_chiseled_02"];
const POT_NAMES = ["blast_mining_wall_pot_01", "blast_mining_wall_pot_02"];
const LIT_NAMES = ["blast_mining_wall_burning_01", "blast_mining_wall_burning_02"];
const DESTROYED_NAMES = ["blast_mining_wall_destroyed_01", "blast_mining_wall_destroyed_02"];
let ROCKS = [28579, 28580];
let CAVITIES = [28581, 28582];
let POTS = [28583, 28584];
let LIT = [28585, 28586];
let DESTROYED = [28587, 28588];
let CHISEL = 1755;
let TINDERBOX = 590;
let DYNAMITE = 13573;
let BLASTED_ORE = 13575;
let CHISEL_SEQ = 3102; // enakh_player_chisel
let LOAD_SEQ = 832; // human_pickuptable
let LIGHT_SEQ = 3687; // human_light_torch
let FUSE_LOC_SEQ = 7204; // blast_mining_dynamite
let BLAST_SPOTANIM = 157; // firewave_impact
let SMOKE_SPOTANIM = 86; // smokepuff
const CHISEL_SOUND = 1553;
const LIGHT_SOUND = 2598;
const FUSE_AREA_SOUND = 3470;
const BLAST_AREA_SOUND = 163;
const SMOKE_AREA_SOUND = 1930;
const EXCAVATE_TICKS = 7;
const FUSE_TICKS = 7;
const RESPAWN_TICKS = 69;
const MIN_DAMAGE = 12;
const MAX_DAMAGE = 13;
const DISINTEGRATE_TICKS = 300;
/** The tile in front of a rock by its rotation (0 west, 1 north, 2 east, 3 south), where its ore lands. */
const FRONT = [[-1, 0], [0, 1], [1, 0], [0, -1]];
/** Washed-ore counts by noted id, waiting at the operator. */
const SACK_ATTRIBUTE = "blast-mine:sack";
const ORE_META = "blast-mine:ore";
const BATCH_META = "blast-mine:batch";
let nextBatch = 0;
/** Noted ore, Mining level needed here, xp each, weight (the Wiki's level 99 spread). */
const ORES = [
  { id: 454, level: 43, xp: 33, weight: 45 },
  { id: 445, level: 43, xp: 66, weight: 143 },
  { id: 448, level: 43, xp: 120, weight: 314 },
  { id: 450, level: 60, xp: 190, weight: 386 },
  { id: 452, level: 75, xp: 260, weight: 112 },
];

let api;
let core;
/** Tile key -> the object standing there while a rock is being worked. */
const worked = new Map();
/** Tile keys with an excavate, load, light, fuse or respawn under way, so a second click does nothing. */
const busy = new Set();

const key = (at) => `${at.getX()},${at.getY()}`;

function resolveNames() {
  const cache = core.CacheDefinitions;
  const each = (names, get, fallback) => names.map((name, i) => get.call(cache, name) ?? fallback[i]);
  ROCKS = each(ROCK_NAMES, cache.getLocId, ROCKS);
  CAVITIES = each(CAVITY_NAMES, cache.getLocId, CAVITIES);
  POTS = each(POT_NAMES, cache.getLocId, POTS);
  LIT = each(LIT_NAMES, cache.getLocId, LIT);
  DESTROYED = each(DESTROYED_NAMES, cache.getLocId, DESTROYED);
  CHISEL = cache.getObjId("chisel") ?? CHISEL;
  TINDERBOX = cache.getObjId("tinderbox") ?? TINDERBOX;
  DYNAMITE = cache.getObjId("lovakengj_dynamite_fused") ?? DYNAMITE;
  BLASTED_ORE = cache.getObjId("lovakengj_blasted_ore") ?? BLASTED_ORE;
  CHISEL_SEQ = cache.getSeqId("enakh_player_chisel") ?? CHISEL_SEQ;
  LOAD_SEQ = cache.getSeqId("human_pickuptable") ?? LOAD_SEQ;
  LIGHT_SEQ = cache.getSeqId("human_light_torch") ?? LIGHT_SEQ;
  FUSE_LOC_SEQ = cache.getSeqId("blast_mining_dynamite") ?? FUSE_LOC_SEQ;
  BLAST_SPOTANIM = cache.getSpotanimId("firewave_impact") ?? BLAST_SPOTANIM;
  SMOKE_SPOTANIM = cache.getSpotanimId("smokepuff") ?? SMOKE_SPOTANIM;
}

function swap(object, id) {
  const at = object.getLocation();
  const next = new core.GameObject(id, at, object.getType?.() ?? 10, object.getFace?.() ?? 0, null);
  core.ObjectManager.replaceInPlace(worked.get(key(at)) ?? object, next);
  worked.set(key(at), next);
  return next;
}

function later(ticks, run) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks); }
    execute() { this.stop(); run(); }
  })());
}

function frontOf(rock, face) {
  const [dx, dy] = FRONT[face & 3];
  return new core.Location(rock.getX() + dx, rock.getY() + dy, rock.getZ());
}

function explode(player, lit, kind) {
  const at = lit.getLocation();
  const destroyed = swap(lit, DESTROYED[kind]);
  const sender = player.isRegistered() ? player.getPacketSender() : null;
  const blast = core.Graphic.atHeight(BLAST_SPOTANIM, 90);
  if (sender) sender.sendGlobalGraphic(blast, at);
  core.Sounds.playAreaSound({ soundId: BLAST_AREA_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 5, source: player });
  // The smoke puff and its sound sit on the tile in front of the rock, on the blast tick (rsprox 228/00603, tick 1896).
  const front = frontOf(at, lit.getFace?.() ?? 0);
  if (sender) sender.sendGlobalGraphic(core.Graphic.delayed(SMOKE_SPOTANIM, 25, 10), front);
  core.Sounds.playAreaSound({ soundId: SMOKE_AREA_SOUND, x: front.getX(), y: front.getY(), level: front.getZ(), delay: 25, radius: 4, source: player });
  later(RESPAWN_TICKS, () => {
    swap(destroyed, ROCKS[kind]);
    worked.delete(key(at));
    busy.delete(key(at));
  });
  if (!player.isRegistered()) return;
  const here = player.getLocation();
  if (Math.abs(here.getX() - at.getX()) <= 1 && Math.abs(here.getY() - at.getY()) <= 1) {
    const damage = MIN_DAMAGE + Math.floor(Math.random() * (MAX_DAMAGE - MIN_DAMAGE + 1));
    // The hurt voice is the player's own (rsprox 228/00603: 518 or 520 per blast, never a fixed trio), so it follows the Hit sounds setting.
    const hit = new core.HitDamage(damage, core.HitMask.RED).onApplied((taken) => {
      if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
    });
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }
  later(1, () => dropOre(player, at, lit.getFace?.() ?? 0));
}

/** One blasted ore on the tile in front of the rock, rolled from the Mining level held now. */
function dropOre(player, rock, face) {
  if (!player.isRegistered()) return;
  const at = frontOf(rock, face);
  const level = player.getSkillManager().getCurrentLevel(core.Skill.MINING);
  const batch = `${Date.now()}:${++nextBatch}`;
  const ore = new core.Item(BLASTED_ORE, 1, {
    [ORE_META]: rollOre(level).id, [BATCH_META]: batch,
    [core.Item.UNBANKABLE_META]: true, [core.Item.UNTRADEABLE_META]: true,
  });
  const drops = [api.getItemOnGroundManager().registerLocation(player, ore, at, player.getPrivateArea(),
    { goesGlobal: false, despawnDelay: DISINTEGRATE_TICKS })];
  later(DISINTEGRATE_TICKS, () => {
    for (const drop of drops) core.ItemOnGroundManager.deregister(drop);
    // Ore picked up and dropped again is a new ground item carrying the same batch.
    for (const drop of [...core.World.getItems()]) {
      if (drop.getItem().getMetaValue(BATCH_META) === batch) core.ItemOnGroundManager.deregister(drop);
    }
    if (player.isRegistered() && disintegrate(player, batch)) player.sendMessage("Your blasted ore has disintegrated.");
  });
}

/** Remove only the expired batch; another explosion must not refresh or reclassify it. */
function disintegrate(player, batch) {
  const inventory = player.getInventory();
  let removed = false;
  inventory.getItems().forEach((item, slot) => {
    if (item.getId() !== BLASTED_ORE || (batch !== undefined && item.getMetaValue(BATCH_META) !== batch)) return;
    inventory.setItem(slot, new core.Item(-1, 0));
    removed = true;
  });
  if (removed) inventory.refreshItems();
  return removed;
}

function logout({ player }) {
  disintegrate(player);
  for (const drop of [...core.World.getItems()]) {
    if (drop.getItem().getId() === BLASTED_ORE && drop.getOwner() === player.getUsername()) core.ItemOnGroundManager.deregister(drop);
  }
}

function tinderboxBox(player) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, TINDERBOX, "You need a tinderbox to light the fuse.")));
}

function rockAction(event) {
  const { player, object, objectId } = event;
  const inventory = player.getInventory();
  const skills = player.getSkillManager();
  const at = object.getLocation();
  const tile = key(at);
  if (busy.has(tile)) return;
  let kind;
  if ((kind = ROCKS.indexOf(objectId)) >= 0) {
    if (skills.getCurrentLevel(core.Skill.MINING) < 43) return player.sendMessage("You need a Mining level of 43 to excavate this rock.");
    if (!inventory.contains(CHISEL)) return player.sendMessage("You need a chisel to excavate this rock.");
    busy.add(tile);
    player.performAnimation(new core.Animation(CHISEL_SEQ));
    player.getPacketSender().sendSoundEffect(CHISEL_SOUND, 1, 0, 255);
    later(EXCAVATE_TICKS, () => {
      // Gone from the world (logout) or the chisel put away: the rock stays as it was.
      if (!player.isRegistered() || !inventory.contains(CHISEL)) return busy.delete(tile);
      swap(object, CAVITIES[kind]);
      skills.addExperiences(core.Skill.MINING, 20);
      busy.delete(tile);
    });
  } else if ((kind = CAVITIES.indexOf(objectId)) >= 0) {
    if (!inventory.contains(DYNAMITE)) return player.sendMessage("You need some dynamite to load the cavity.");
    busy.add(tile);
    player.performAnimation(new core.Animation(LOAD_SEQ));
    later(1, () => {
      if (!player.isRegistered() || !inventory.contains(DYNAMITE)) return busy.delete(tile);
      inventory.deleteNumber(DYNAMITE, 1);
      swap(object, POTS[kind]);
      busy.delete(tile);
    });
  } else if ((kind = POTS.indexOf(objectId)) >= 0) {
    if (!inventory.contains(TINDERBOX)) return tinderboxBox(player);
    busy.add(tile);
    player.performAnimation(new core.Animation(LIGHT_SEQ));
    player.getPacketSender().sendSoundEffect(LIGHT_SOUND, 1, 0, 255);
    later(1, () => {
      if (!player.isRegistered()) return busy.delete(tile);
      const lit = swap(object, LIT[kind]);
      skills.addExperiences(core.Skill.FIREMAKING, 50);
      lit.performAnimation(new core.Animation(FUSE_LOC_SEQ));
      core.Sounds.playAreaSound({ soundId: FUSE_AREA_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 4, source: player });
      later(FUSE_TICKS, () => explode(player, lit, kind));
    });
  }
}

const sackOf = (player) => ({ ...(player.getAttribute(SACK_ATTRIBUTE) || {}) });

function deposit({ player }) {
  const amount = player.getInventory().getAmount(BLASTED_ORE);
  if (amount < 1) return player.sendMessage("You have no blasted ore to deposit.");
  const sack = sackOf(player);
  for (const item of player.getInventory().getItems()) {
    if (item.getId() !== BLASTED_ORE) continue;
    const id = item.getMetaValue(ORE_META);
    if (ORES.some((ore) => ore.id === id)) sack[id] = (sack[id] ?? 0) + item.getAmount();
  }
  disintegrate(player);
  player.setAttribute(SACK_ATTRIBUTE, sack);
  player.sendMessage("You put the blasted ore in the sack.");
}

function rollOre(level) {
  const open = ORES.filter((ore) => level >= ore.level);
  let roll = Math.random() * open.reduce((sum, ore) => sum + ore.weight, 0);
  return open.find((ore) => (roll -= ore.weight) < 0) ?? open[0];
}

function collect({ player }) {
  const sack = sackOf(player);
  const won = ORES.filter((ore) => sack[ore.id] > 0);
  if (!won.length) return player.sendMessage("You have no ore in the sack.");
  const request = { player, bank: false };
  api.emitCustomEvent("blast-mine:bank-ores", request);
  if (!request.bank && player.getInventory().getFreeSlots() < ORES.length) return player.sendMessage("You need five free inventory spaces to collect your ore.");
  const remaining = { ...sack };
  for (const ore of won) {
    const count = sack[ore.id];
    const delivery = { player, itemId: ore.id, amount: count, banked: false };
    api.emitCustomEvent("blast-mine:collect", delivery);
    if (!delivery.banked) {
      if (request.bank && player.getInventory().getAddableAmount(new core.Item(ore.id, delivery.amount)) < delivery.amount) continue;
      player.getInventory().adds(ore.id, delivery.amount);
    }
    delete remaining[ore.id];
    player.setAttribute(SACK_ATTRIBUTE, { ...remaining });
    player.getSkillManager().addExperiences(core.Skill.MINING, ore.xp * count);
    api.emitCustomEvent("blast-mine:ore-collected", { player, itemId: ore.id, amount: count });
  }
  if (won.some(ore => remaining[ore.id])) return player.sendMessage("Make space to collect the remaining ore in your sack.");
  player.sendMessage(request.bank ? "The operator processes your ore." : "The operator washes your ore and hands it to you.");
}

module.exports = {
  name: "BlastMine",
  members: true,
  description: "Blast mining in Lovakengj: excavate, load, light, deposit and collect.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    resolveNames();
    api.persistAttribute(SACK_ATTRIBUTE, {});
    api.onObjectInteraction("Hard rock", { Excavate: rockAction });
    api.onObjectInteraction("Cavity", { Load: rockAction });
    api.onObjectInteraction("Pot of dynamite", { Light: rockAction });
    api.onObjectInteraction("Ore sack", { Deposit: deposit });
    api.onNpcInteraction("Operator", { Collect: collect });
    api.onPlayerLogout(logout);
    api.onPlayerLogin(logout);
  },
  _test: { rollOre },
};
