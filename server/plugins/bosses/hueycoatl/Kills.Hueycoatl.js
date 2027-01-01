/**
 * Hits on the Hueycoatl, the kill and its loot.
 *
 * Hits (Wiki): the shielded head takes nothing, nor the tail while it sinks or rises; the tail
 * takes at most 4 a hit (9 when the attacker's crush bonus is their highest) and a miss
 * still deals 1; lit braziers add 30% to every player's hit.
 *
 * The kill, as captured (rsprox 3399, 3400, 4052): on the knockout's tick each player gets
 * "Your Hueycoatl kill count is: N." (varp total_huey_kills through Combat Achievements) and
 * the fight's duration, timed from when they reached the arena (or the set's first tick); the
 * loot lands on one tile in front of the head with the loot beam (vfx_huey_loot_beam).
 *
 * Loot (Wiki): a player qualifies with 25 body damage and 75 head and tail damage (teams of five
 * or fewer), or with either 25 body or 75 in all (six or more). Quantities scale with the
 * share of the fight's 4,050 hitpoints dealt (solo is the full table); under 25 body damage
 * they are cut to 5% (at least 1), with the warning. Each player rolls the uniques on their own,
 * as likely as their share; the pet also receives the under-25-body penalty. Big bones go to the MVP.
 */
const Shared = require("./Shared.Hueycoatl");
const Pillars = require("./Pillars.Hueycoatl");
const Hud = require("./Hud.Hueycoatl");
const CombatAchievements = require("./CombatAchievements.Hueycoatl");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

const BODY_QUALIFY = 25;
const BOSS_NAME = "Hueycoatl";
const HEAD_TAIL_QUALIFY = 75;
const TOTAL_QUALIFY = 75;
const SMALL_TEAM = 5;
const FEWER_REWARDS_SCALE = 0.05;
const BIG_BONES = 532;
const PET = 30152; // Huberte
/** BonusManager.ATTACK_CRUSH: stab, slash, crush, magic, ranged come first in the bonuses. */
const ATTACK_CRUSH = 2;
const ATTACK_BONUSES = 5;
const DROP_COLOUR = "ff289d";
const BROADCAST_COLOUR = "005f00";

let api = null;
let core = null;
/** Server-wide numbers since startup, for the scoreboard. */
const world = { kills: 0, best: 0 };

const now = () => core.World.getProcessCycle();

function damageOf(fight, player) {
  if (!fight.damage.has(player)) fight.damage.set(player, { body: 0, head: 0, tail: 0 });
  return fight.damage.get(player);
}

function total(damage) {
  return damage.body + damage.head + damage.tail;
}

/** True when the attacker's crush attack bonus is their highest. */
function crushHighest(player) {
  const bonuses = player.getBonusManager().getAttackBonus();
  const crush = bonuses[ATTACK_CRUSH];
  return bonuses.slice(0, ATTACK_BONUSES).every((bonus) => crush >= bonus);
}

function setAll(hit, damageOf) {
  for (const part of hit.getHits()) part.setDamage(damageOf(part.getDamage()));
  hit.updateTotalDamage();
}

/**
 * Whether this part of the fight takes nothing now: the shielded, defeated or rubble forms, the
 * broken tail, the tail while it is down, and the head while the body is fought (live answers each
 * feather of that phase with Thorns on the head for 0: Leagues VI 4054, 26 of 26; nobody hits it).
 */
function takesNothing(npc, fight) {
  const id = npc.getId();
  return id === Shared.NPC.HEAD_SHIELDED || id === Shared.NPC.HEAD_DEFEATED || id === Shared.NPC.RUBBLE
    || id === Shared.NPC.TAIL_BROKEN || (id === Shared.NPC.TAIL && !fight.tailUp)
    || (id === Shared.NPC.HEAD && fight.phase === "body");
}

/** The fight a part of the Hueycoatl belongs to, or null. */
function fightOf(npc) {
  if (!npc?.isNpc?.()) return null;
  const id = npc.getId();
  if (!Shared.isFighter(id) && id !== Shared.NPC.RUBBLE && id !== Shared.NPC.TAIL_BROKEN && id !== Shared.NPC.HEAD_DEFEATED) return null;
  return Shared.sessionOfNpc(npc)?.fight ?? null;
}

/**
 * Reflected damage (Demonic Pacts' Thorns and shield reflect, a recoil ring, Vengeance) comes as
 * damage, not a hit: the same parts take nothing of it. So does a thrall's ("combat:damage-apply" is
 * the only hook it passes; recoil and vengeance are already marked reflected): the shielded head
 * takes nothing from it either (Wiki), and on the beaten head, which is kept at 1 hitpoint, it would
 * become the last hit in the place of the one that beat it (Death Charge).
 */
function reflectedDamage({ target, hit }) {
  if (!hit || hit.getDamage() <= 0) return;
  if (!hit.isReflected?.() && hit.getOrigin?.() !== "thrall" && target?.getId?.() !== Shared.NPC.HEAD_DEFEATED) return;
  const fight = fightOf(target);
  if (fight && takesNothing(target, fight)) hit.setDamage(0);
}

/** "combat:takes-nothing": whether a part of the fight takes no damage now (Thorns pays no XP then). */
function takesNothingNow(request) {
  const fight = fightOf(request?.npc);
  if (fight && takesNothing(request.npc, fight)) request.takesNothing = true;
}

function modifyHit({ npc, hit }) {
  const fight = fightOf(npc);
  if (!fight) return;
  const session = Shared.sessionOfNpc(npc);
  const id = npc.getId();
  if (takesNothing(npc, fight)) {
    setAll(hit, () => 0);
    return;
  }
  const attacker = hit.getAttacker();
  if (!attacker?.isPlayer()) return;
  const boost = Pillars.damageBoost(session);
  if (boost !== 1) setAll(hit, (damage) => Math.floor(damage * boost));
  if (id === Shared.NPC.TAIL) {
    const cap = crushHighest(attacker.getAsPlayer()) ? Shared.TAIL_CAP_CRUSH : Shared.TAIL_CAP;
    setAll(hit, (damage) => (damage <= 0 ? 1 : Math.min(damage, cap)));
  }
}

/** Every landed player hit on a part counts towards their share and moves their bar. */
function hitResolved({ attacker, target, hit }) {
  if (!attacker?.isPlayer() || !target?.isNpc()) return;
  const npc = target.getAsNpc();
  const session = Shared.sessionOfNpc(npc);
  if (!session?.fight) return;
  const id = npc.getId();
  if (!Shared.isFighter(id)) return;
  const player = attacker.getAsPlayer();
  const amount = hit.getTotalDamage();
  if (amount > 0) {
    const dealt = damageOf(session.fight, player);
    if (id === Shared.NPC.BODY) dealt.body += amount;
    else if (id === Shared.NPC.TAIL) dealt.tail += amount;
    else dealt.head += amount;
    CombatAchievements.damaged(player, hit);
  }
  Hud.hitPart(session, player, npc);
}

function qualifies(damage, team) {
  if (team <= SMALL_TEAM) return damage.body >= BODY_QUALIFY && damage.head + damage.tail >= HEAD_TAIL_QUALIFY;
  return damage.body >= BODY_QUALIFY || total(damage) >= TOTAL_QUALIFY;
}

function roll(player, npc, entryFilter) {
  const request = { player, npc, npcId: Shared.NPC.HEAD, drops: [], entryFilter };
  api.emitCustomEvent("npc-drops:roll-table", request);
  return request.drops;
}

const isUnique = (entry) => entry.section === "Unique";
const isTertiary = (entry) => entry.section === "Tertiary";
const isMain = (entry) => !isUnique(entry) && !isTertiary(entry) && entry.always !== true;

function scaled(drops, scale) {
  return drops.map((drop) => ({ ...drop, amount: Math.max(1, Math.floor(drop.amount * scale)) }));
}

/** Main quantities and pet chance use the adjusted share; ordinary uniques use the full share. */
function lootFor(player, npc, damage, team, mvp) {
  const share = Math.min(1, total(damage) / Shared.TOTAL_HITPOINTS);
  const scale = damage.body < BODY_QUALIFY ? share * FEWER_REWARDS_SCALE : share;
  const dropped = roll(player, npc, isMain);
  const main = scaled(dropped, scale);
  const uniques = roll(player, npc, isUnique).filter(() => Math.random() < share);
  const tertiary = roll(player, npc, isTertiary).filter((drop) => drop.itemId !== PET || Math.random() < scale);
  const drops = [...main, ...uniques, ...tertiary];
  if (mvp) drops.unshift({ itemId: BIG_BONES, amount: 1 });
  return { drops, dropped, main, uniques };
}

function itemName(id) {
  return core.ItemDefinition.forId(id)?.getName?.() ?? "item";
}

function describe(drop) {
  return drop.amount > 1 ? `${drop.amount.toLocaleString("en-US")} x ${itemName(drop.itemId)}` : itemName(drop.itemId);
}

/**
 * Her loot lies for 400 ticks, not a monster drop's 200: all nine stacks of rsprox 234/837 tick 965 and 3274 tick 7044
 * (reveal=100, despawn=400). Both are Grid Master worlds, where every other monster's drop has the usual 200.
 */
const LOOT_DESPAWN_TICKS = 400;

/** The ground options NpcDrops gives a kill's loot ("npc-drops:ground-options"), with her own lifetime. */
function lootOptions(player, itemId, area) {
  const request = { player, itemId, area, options: { despawnDelay: LOOT_DESPAWN_TICKS } };
  api.emitCustomEvent("npc-drops:ground-options", request);
  return request.options;
}

/** On the floor for the player only (inside the fight's instance, for a private one). */
function placeDrops(player, session, drops, location) {
  const { Item, ItemDefinition } = core;
  const manager = api.getItemOnGroundManager();
  for (const drop of drops) {
    if (!Number.isInteger(drop.itemId) || drop.amount <= 0) continue;
    const noteId = ItemDefinition.forId(drop.itemId).getNoteId();
    const itemId = drop.noted && noteId >= 0 && ItemDefinition.forId(noteId).isNoted() ? noteId : drop.itemId;
    if (ItemDefinition.forId(itemId).isStackable()) {
      manager.registerLocation(player, new Item(itemId, drop.amount), location, session.area, lootOptions(player, itemId, session.area));
    } else {
      for (let index = 0; index < drop.amount; index++) manager.registerLocation(player, new Item(itemId, 1), location, session.area, lootOptions(player, itemId, session.area));
    }
  }
}

function announceKill(player, kills, ticks) {
  sendBossKillCount(player, `Your Hueycoatl kill count is: <col=ff0000>${kills}</col>.`);
  const best = Shared.counter(player, Shared.BEST_TICKS_ATTRIBUTE);
  if (!best || ticks < best) {
    player.setAttribute(Shared.BEST_TICKS_ATTRIBUTE, ticks);
    api.emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
    player.sendMessage(`Fight duration: <col=ff0000>${Shared.formatTicks(ticks)}</col> (new personal best)`);
  } else {
    player.sendMessage(`Fight duration: <col=ff0000>${Shared.formatTicks(ticks)}</col>. Personal best: ${Shared.formatTicks(best)}`);
  }
}

function recordKill(player, ticks) {
  const own = Shared.counter(player, Shared.KILLS_ATTRIBUTE) + 1;
  const request = { player, monster: Shared.MONSTER, count: own, announce: (kills) => announceKill(player, kills, ticks) };
  api.emitCustomEvent("combat-achievements:kill", request);
  player.setAttribute(Shared.KILLS_ATTRIBUTE, Math.max(own, request.total ?? 0));
  if (request.total == null) announceKill(player, own, ticks);
}

/** The head whose loot is being handed out, and who qualified for it, while killed() emits each share. */
const rewarding = new WeakMap();

/**
 * Wiki (Ironman Mode): "Iron accounts receive group-boss rewards when fighting with others", The Hueycoatl among them,
 * so an Ironman's own share of a team kill is kept, not wiped as a shared kill.
 */
function ironmanKeeps(request) {
  if (!rewarding.get(request?.npc)?.has(request.player)) return;
  request.keep.push(...request.drops.map((drop) => drop.itemId));
}

/** A player's own share: rolled, on the floor and told. */
function giveLoot(player, session, { damage, team, fighters, location, lootTile, mvp, sigil }) {
  const { fight } = session;
  const { drops, dropped, main, uniques } = lootFor(player, fight.head, damage, team.length, mvp);
  // One Deadman sigil roll a kill, for the top damager among those who are paid (the Big bones stay with the MVP).
  if (sigil) api.emitCustomEvent("sigils:kill-drops", { player, npc: fight.head, npcId: Shared.NPC.HEAD, drops });
  // Collection log, Ironman and saves hear each share as the player's own roll.
  if (fight.head) rewarding.set(fight.head, new Set([player]));
  try {
    api.emitCustomEvent("npc-drops:roll", { player, npc: fight.head, npcId: Shared.NPC.HEAD, drops, damagers: fighters });
  } finally {
    if (fight.head) rewarding.delete(fight.head);
  }
  api.emitCustomEvent("sigils:dropped", { drops });
  placeDrops(player, session, drops, location);
  api.emitCustomEvent("unique-drops:given", { player, npcId: Shared.NPC.HEAD, drops });
  session.graphic(lootTile, Shared.GFX.LOOT_BEAM, 0, [player]);
  // The whole roll, then the player's share of it (rsprox 237/04052 t192: 425 nature runes dropped, 20 received).
  main.forEach((drop, index) => {
    player.sendMessage(`<col=${DROP_COLOUR}>The Hueycoatl dropped: ${describe(dropped[index])}</col>`);
    player.sendMessage(`<col=${DROP_COLOUR}>You received: ${describe(drop)}</col>`);
  });
  return { drops, uniques };
}

/** The head is beaten: kill counts, durations and each player's loot. */
function killed(session) {
  const { fight } = session;
  const t = now();
  const team = session.arenaPlayers();
  const fighters = team.filter((player) => total(damageOf(fight, player)) > 0);
  if (fighters.length === 0) return;
  const mostDamage = (players) => players.reduce((best, player) => (total(damageOf(fight, player)) > total(damageOf(fight, best)) ? player : best));
  const mvp = mostDamage(fighters);
  // The kill's Deadman sigil roll goes to the top damager among those who qualify for loot: one who does not gets none, so it would be lost.
  const paid = fighters.filter((player) => qualifies(damageOf(fight, player), team.length));
  const sigilFor = paid.length === 0 ? null : mostDamage(paid);
  const lootTile = [Shared.randomBetween(Shared.LOOT_TILES.minX, Shared.LOOT_TILES.maxX), Shared.randomBetween(Shared.LOOT_TILES.minY, Shared.LOOT_TILES.maxY)];
  const location = session.tile(lootTile);
  world.kills += 1;
  for (const player of fighters) {
    const damage = damageOf(fight, player);
    const ticks = Math.max(0, t - Math.max(fight.spawnedAt + 1, fight.joinedAt.get(player) ?? 0));
    if (world.best <= 0 || ticks < world.best) world.best = ticks;
    if (damage.body < BODY_QUALIFY) player.sendMessage(Shared.MESSAGE.FEWER_REWARDS);
    let loot = null;
    // The count, the duration and the drop, then the kill's tasks (rsprox 234/03274 tick 7044, 237/04052 tick 192).
    api.emitCustomEvent("combat-achievements:hold", { player });
    try {
      recordKill(player, ticks);
      CombatAchievements.killed(player, session, ticks, team.length);
      if (qualifies(damage, team.length)) loot = giveLoot(player, session, { damage, team, fighters, location, lootTile, mvp: player === mvp, sigil: player === sigilFor });
    } finally {
      api.emitCustomEvent("combat-achievements:release", { player });
    }
    if (!loot) continue;
    const { drops, uniques } = loot;
    for (const drop of uniques.filter((entry) => drops.includes(entry))) {
      for (const other of team) other.sendMessage(`<col=${BROADCAST_COLOUR}>${player.getDisplayName()} received a drop: ${describe(drop)}</col>`);
    }
  }
}

function personalBest(request) {
  if (request.monster !== Shared.MONSTER || !request.player) return;
  const best = Shared.counter(request.player, Shared.BEST_TICKS_ATTRIBUTE);
  if (best > 0) request.best = best;
}

function killCounts(request) {
  if (!request.player) return;
  const kills = Shared.counter(request.player, Shared.KILLS_ATTRIBUTE);
  if (kills > 0) request.counts[Shared.MONSTER] = kills;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.persistAttribute(Shared.KILLS_ATTRIBUTE, 0);
  pluginApi.persistAttribute(Shared.BEST_TICKS_ATTRIBUTE, 0);
  pluginApi.onNpcHitModify(modifyHit);
  pluginApi.onCustomEvent("combat:damage-apply", reflectedDamage);
  pluginApi.onCustomEvent("combat:takes-nothing", takesNothingNow);
  pluginApi.onCombatHitResolved(hitResolved);
  pluginApi.onCustomEvent("combat-achievements:personal-best", personalBest);
  pluginApi.onCustomEvent("combat-achievements:kill-count", killCounts);
  pluginApi.onCustomEvent("ironman:shared-kill-keeps", ironmanKeeps);
}

module.exports = {
  attach, killed, world,
  _test: { ironmanKeeps, qualifies, lootFor, scaled, crushHighest, isMain, isUnique, isTertiary, modifyHit, reflectedDamage, takesNothing },
};
