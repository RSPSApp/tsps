"use strict";

/**
 * The cove's fishing: two harpoonfish spots by the north island and two by the south, each
 * jumping between its group's sites now and then; a spot with jumping fish that comes and goes;
 * and the two spirit pools by the jetties, which open once Tempoross submerges.
 *
 * Captures: "You start harpooning fish.", "You catch a harpoonfish!", "You manage to catch an
 * extra harpoonfish as it jumps out of the water.", "The glowing fish scatter, shedding their
 * magical scales."; the jumping spot's splash (spotanim 3) and the pools' sound 4944.
 * Wiki: the catch chart (170/255, dragon 178/267, crystal 187/280), a 50% bonus fish at the
 * jumping spot, a crystal harpoon's 1 in 3 crystallised fish, the XP formulas, 5 points a fish,
 * 55 a scatter, 3% run energy a scatter and at most 12 essence. Tick rates: docs/tempoross.md.
 * Wiki (Infernal harpoon): its 1/3 cook works here, and "Harpoonfish caught within the Tempoross
 * minigame are not destroyed when cooked"; the extra jumping fish gets its own roll.
 * Wiki (Crystal harpoon): a charge is used for every fish caught and, at Tempoross, "when
 * harpooning the Spirit Pool"; an empty one turns inactive and works as a dragon harpoon.
 * Captures 552, 1858 and 3275 show pool damage rolls of 8-12, including at Fishing 40-42. Normal-
 * world captures 1001559 and 1001832 show four-tick pool scatters. League captures show two ticks;
 * Animal Wrangler's one-tick reduction yields three from that base, so the extra reduction is
 * unexplained.
 */

const Shared = require("./Shared.Tempoross");
const SkillActions = require("../../skills/SkillActions");
const InfernalHarpoon = require("../../skills/fishing/InfernalHarpoon.Fishing");
const CrystalHarpoon = require("../../skills/fishing/CrystalHarpoon.Fishing");
const { coveOf, coveOfNpc } = require("./Cove.Tempoross");

const { DATA, NPC, ITEM, ANIM, GFX, SOUND } = Shared;
const F = DATA.fight;

/** Harpoons by catch tier, best first. Barb-tail and plain harpoons are the base tier. */
// Wiki (Crystal harpoon): "71 Fishing, 70 Attack, and 50 Agility to wield", as Fishing's own harpoons check.
const CRYSTAL_HARPOON_AGILITY = 50;
const HARPOONS = [
  { tier: "crystal", ids: ["CRYSTAL_HARPOON", "CRYSTAL_HARPOON_3"], level: 71, agility: CRYSTAL_HARPOON_AGILITY, charged: true },
  // Wiki (Echo harpoon): no requirement and no charges, as Fishing has it. The crystallised fish and the
  // crystal catch chart belong to the crystal harpoon only: the echo harpoon recordings (rsprox_transcripts/227/00552.txt,
  // 227/01858.txt, 234/03275.txt) show 549 harpoonfish and no crystallised one, so it fishes as a dragon harpoon.
  { tier: "dragon", ids: ["ECHO_HARPOON"], level: 1 },
  { tier: "dragon", ids: ["CRYSTAL_HARPOON_INACTIVE_"], level: 71, agility: CRYSTAL_HARPOON_AGILITY },
  // The infernal harpoons need 75 Fishing (charged or not), as Fishing's own table has them; the dragon ones 61.
  { tier: "dragon", ids: ["INFERNAL_HARPOON", "INFERNAL_HARPOON_OR_", "INFERNAL_HARPOON_OR__3"], level: 75, infernal: true },
  { tier: "dragon", ids: ["INFERNAL_HARPOON_UNCHARGED_", "INFERNAL_HARPOON_UNCHARGED__2", "INFERNAL_HARPOON_UNCHARGED__4"], level: 75 },
  { tier: "dragon", ids: ["DRAGON_HARPOON", "DRAGON_HARPOON_OR_", "DRAGON_HARPOON_OR__3"], level: 61 },
  { tier: "harpoon", ids: ["HARPOON", "BARB_TAIL_HARPOON"], level: 1 },
];

/**
 * Wiki (Barbarian Training#Barehanded fishing): "The fishing spots in Tempoross Cove will work as
 * well"; raw harpoonfish need 55 Fishing and 35 Strength (current levels, as Fishing's
 * barehanded tools check them) and give 10 Strength XP each; speed and catch rate are a regular harpoon's (Wiki: Tempoross, the same XP rates).
 * The animations are Fishing's barehanded start (6703) and ready loop (6704); no recording shows it here.
 */
const BAREHAND = { tier: "harpoon", barehand: true, level: 55, strength: 35, strengthXp: 10, animation: 6703, loopAnimation: 6704 };

class Spots {
  constructor(fight) {
    this.fight = fight;
    this.cove = fight.cove;
    /** { npc, group, site, moveAt } */
    this.regular = [];
    this.special = null;
    /** When the next jumping spot falls due; -1 before the first surfacing and after the game. */
    this.nextSpecialAt = -1;
    this.surfacedBefore = false;
    this.pools = [];
    this.poolsOpenAt = -1;
  }

  setUp() {
    for (const group of ["north", "south"]) {
      const sites = [...DATA.cove.spotSites[group]];
      for (let i = 0; i < 2; i++) {
        const site = sites.splice(Math.floor(Math.random() * sites.length), 1)[0];
        const npc = this.cove.spawnNpc(group === "north" ? NPC.SPOT_NORTH : NPC.SPOT_SOUTH, site);
        this.regular.push({ npc, group, site, moveAt: Shared.randomInt(...F.spotMoveTicks) });
      }
    }
    for (const tile of DATA.cove.spiritPools) this.pools.push(this.cove.spawnNpc(NPC.POOL_INACTIVE, tile));
  }

  stop() {}

  tick() {
    const now = this.fight.ticks;
    for (const spot of this.regular) {
      if (now >= spot.moveAt) this.move(spot);
    }
    if (this.special && now >= this.special.until) this.removeSpecial();
    // Recorded: one falls due every 70-80 ticks, and the timer keeps running while Tempoross is
    // under; one that falls due then is skipped.
    if (this.nextSpecialAt >= 0 && now >= this.nextSpecialAt) {
      this.nextSpecialAt = now + Shared.randomInt(...F.specialSpotEveryTicks);
      if (this.fight.phase === "surfaced" && !this.special) this.spawnSpecial();
    }
    if (this.special && now % 2 === 0) this.cove.mapGraphic(GFX.SPOT_SPLASH, this.special.npc.getLocation());
  }

  occupied(site) {
    return this.regular.some((spot) => spot.site === site) || this.special?.site === site;
  }

  /** A spot jumps to a free site of its group; whoever fished it has to click again. */
  move(spot) {
    spot.moveAt = this.fight.ticks + Shared.randomInt(...F.spotMoveTicks);
    const free = DATA.cove.spotSites[spot.group].filter((site) => !this.occupied(site));
    if (free.length === 0) return;
    spot.site = Shared.pick(free);
    spot.npc?.moveTo(this.cove.tile([...spot.site, 0]));
  }

  spawnSpecial() {
    const sites = [...DATA.cove.spotSites.north, ...DATA.cove.spotSites.south];
    const site = Shared.pick(sites);
    const npc = this.cove.spawnNpc(NPC.SPOT_SPECIAL, site);
    if (!npc) return;
    this.special = { npc, site, until: this.fight.ticks + Shared.randomInt(...F.specialSpotLifeTicks) };
  }

  removeSpecial() {
    if (!this.special) return;
    this.cove.removeNpc(this.special.npc);
    this.special = null;
  }

  tickSubmerged() {
    if (this.poolsOpenAt >= 0 && this.fight.ticks >= this.poolsOpenAt) {
      this.poolsOpenAt = -1;
      for (const pool of this.pools) pool?.setNpcTransformationId(NPC.POOL);
    }
  }

  /**
   * Recorded: the jumping spot goes 1-4 ticks after Tempoross submerges (Wiki: "these disappear
   * when Tempoross goes under"); its 70-80 tick timer keeps running.
   */
  onSubmerge() {
    this.poolsOpenAt = this.fight.ticks + F.poolsActiveAfter;
    if (this.special) {
      this.special.until = Math.min(this.special.until, this.fight.ticks + Shared.randomInt(...F.specialSpotGoneAfterSubmergeTicks));
    }
  }

  /** Recorded: the first jumping spot of a game comes 5-17 ticks after Tempoross first surfaces. */
  onSurface() {
    this.resetPools();
    if (this.surfacedBefore) return;
    this.surfacedBefore = true;
    this.nextSpecialAt = this.fight.ticks + Shared.randomInt(...F.specialSpotFirstTicks);
  }

  onOver() {
    this.resetPools();
    this.nextSpecialAt = -1;
  }

  resetPools() {
    this.poolsOpenAt = -1;
    for (const pool of this.pools) pool?.setNpcTransformationId(NPC.POOL_INACTIVE);
  }

  poolsOpen() {
    return this.pools.some((pool) => pool?.getContentId() === NPC.POOL);
  }
}

// ------------------------------------------------------------------ harpooning

/** The best harpoon a player can use, carried or wielded; null if none. */
function harpoonOf(player) {
  const { ItemIdentifiers } = Shared.core();
  const skills = player.getSkillManager();
  const level = skills.getCurrentLevel(Shared.core().Skill.FISHING);
  const agility = skills.getCurrentLevel(Shared.core().Skill.AGILITY);
  for (const harpoon of HARPOONS) {
    if (level < harpoon.level || agility < (harpoon.agility ?? 1)) continue;
    if (harpoon.ids.some((name) => Shared.hasItem(player, ItemIdentifiers[name]))) return harpoon;
  }
  if (barehandTaught(player) && level >= BAREHAND.level && skills.getCurrentLevel(Shared.core().Skill.STRENGTH) >= BAREHAND.strength) return BAREHAND;
  return null;
}

/** Otto's harpoon lesson set (Barbarian Training answers "fishing:barehand-unlocked"). */
function barehandTaught(player) {
  const request = { player, allowed: null };
  Shared.api()?.emitCustomEvent?.("fishing:barehand-unlocked", request);
  return request.allowed === true;
}

/** The harpoon animation, or bare hands' start and ready loop. */
function harpoonAnim(harpoon, start) {
  if (!harpoon?.barehand) return ANIM.HARPOON;
  return start ? harpoon.animation : harpoon.loopAnimation;
}

/** A charged crystal harpoon spends one charge (the elven signet may save it; Fishing's rule). */
function useCharge(player, harpoon) {
  if (harpoon?.charged) CrystalHarpoon.tryUseCharge(player);
}

/** OSRS skilling success, out of 256, interpolated between level 1 and 99. */
function catchChance(level, [low, high]) {
  const value = Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98 + 0.5);
  return Math.min(1, (1 + value) / 256);
}

/** The current (boostable) Fishing level, as harpoonOf and the catch roll use; only rewards use the base level (Wiki). */
function canHarpoon(player) {
  if (player.getSkillManager().getCurrentLevel(Shared.core().Skill.FISHING) < DATA.fishingLevel) {
    player.sendMessage(`You need a Fishing level of ${DATA.fishingLevel} to fish here.`);
    return null;
  }
  const harpoon = harpoonOf(player);
  if (!harpoon) {
    player.sendMessage("You need a harpoon to fish here.");
    return null;
  }
  return harpoon;
}

/** rsprox capture 552: a full inventory is a message box, a reset animation and a sound. */
function inventoryFull(player) {
  Shared.animate(player, -1);
  player.getPacketSender().sendSoundEffect(SOUND.FULL_INVENTORY, 1, 0, 1);
  Shared.statement(player, "You can't carry any more fish.");
}

/**
 * Half the shrine's 10 Cooking XP (Wiki: the infernal harpoon gives "half of the Cooking experience
 * that would normally be gained"). It gives no shrine cooking points: the Wiki lists 10 for cooking
 * without saying an infernal cook counts, so that is left out.
 */
const INFERNAL_COOK_XP = 5;

/** A raw harpoonfish, or a cooked one when a charged infernal harpoon's roll cooks it. */
function landRaw(player, harpoon) {
  if (harpoon.infernal && InfernalHarpoon.tryCookKept(player)) {
    Shared.addXp(player, "COOKING", INFERNAL_COOK_XP);
    return ITEM.COOKED;
  }
  return ITEM.RAW;
}

/**
 * The fish to the pack, unless a league fragment or set took it (`league:minigame-gather`).
 * Harpoonfish never leave the cove, so Personal Banker doesn't bank them (`noBank`).
 */
function keep(player, itemId, xp) {
  const request = { player, itemId, amount: 1, stored: 0, skill: Shared.core().Skill.FISHING, xp, noBank: true };
  Shared.api().emitCustomEvent("league:minigame-gather", request);
  if (request.stored < 1) player.getInventory().adds(itemId, 1);
}

function catchFish(player, fight, harpoon, special) {
  const inventory = player.getInventory();
  const crystallised = harpoon.tier === "crystal" && Math.random() < DATA.catch.crystallisedChance;
  const landed = crystallised ? ITEM.CRYSTALLISED : landRaw(player, harpoon);
  keep(player, landed, Shared.xpBase(player) / 100);
  Shared.spam(player, "You catch a harpoonfish!");
  // tracking_fish_caught: +1 a harpoonfish, then +1 after the extra's line (241/1001563 l.3743-3745,
  // 242/1001799 l.5048-5050).
  Shared.api().emitCustomEvent("fishing:count-fish", { player, amount: 1 });
  Shared.addXp(player, "FISHING", Shared.xpBase(player) / 100);
  if (harpoon.barehand) Shared.addXp(player, "STRENGTH", harpoon.strengthXp);
  fight.addPoints(player, DATA.points.fish);
  // The extra jumping fish uses no charge of its own, as Fishing infers for its extra catches.
  useCharge(player, harpoon);
  const extra = special && inventory.getFreeSlots() > 0 && Math.random() < DATA.catch.bonusChance;
  if (extra) {
    keep(player, landRaw(player, harpoon), 0);
    Shared.spam(player, "You manage to catch an extra harpoonfish as it jumps out of the water.");
    Shared.api().emitCustomEvent("fishing:count-fish", { player, amount: 1 });
    fight.addPoints(player, DATA.points.fish);
  }
  inventory.refreshItems();
  // As Fishing's own event: `barehand` lets Barbarian Training finish Otto's harpoon lesson from a cove catch.
  Shared.api().emitCustomEvent("fishing:success", { player, skill: Shared.core().Skill.FISHING, itemId: landed, petBase: null,
    barehand: harpoon.barehand === true, stop: false });
}

function harpoonSpot(event) {
  const { player, npc } = event;
  if (!Shared.SPOT_IDS.includes(event.npcId)) return false;
  const cove = coveOfNpc(npc);
  if (!cove || coveOf(player) !== cove || !cove.fight) return true;
  const harpoon = canHarpoon(player);
  if (!harpoon) return true;
  if (player.getInventory().getFreeSlots() <= 0) {
    inventoryFull(player);
    return true;
  }
  const fight = cove.fight;
  const tile = npc.getLocation();
  const level = Math.min(99, player.getSkillManager().getCurrentLevel(Shared.core().Skill.FISHING));
  player.setPositionToFace(tile);
  Shared.spam(player, "You start harpooning fish.");
  Shared.animate(player, harpoonAnim(harpoon, true));
  // Content may pace the catches ("skills:action-interval", a league relic's 2 ticks).
  const harpoonTicks = SkillActions.actionInterval(Shared.api(), player, Shared.core().Skill.FISHING, "tempoross", DATA.ticks.harpoon);
  Shared.startAction(player, "harpoon", (ticks) => {
    if (!npc.isRegistered() || !npc.getLocation().equals(tile) || fight.result) return false;
    // The tick after the catch that fills the inventory, as in capture 552.
    if (player.getInventory().getFreeSlots() <= 0) {
      inventoryFull(player);
      return false;
    }
    // As Fishing does: a harpoon dropped or banked mid-catch ends it; a better one picked up is used.
    const held = harpoonOf(player);
    if (!held) return false;
    if (ticks % harpoonTicks !== 0) return true;
    Shared.animate(player, harpoonAnim(held, false));
    if (Math.random() < catchChance(level, DATA.catch[held.tier])) {
      catchFish(player, fight, held, event.npcId === NPC.SPOT_SPECIAL);
    }
    return true;
  });
  return true;
}

// ------------------------------------------------------------------ the spirit pools

function harpoonPool(event) {
  const { player, npc } = event;
  if (event.npcId !== NPC.POOL) return false;
  const cove = coveOfNpc(npc);
  if (!cove || coveOf(player) !== cove || !cove.fight) return true;
  const harpoon = canHarpoon(player);
  if (!harpoon) return true;
  const fight = cove.fight;
  const poolTicks = SkillActions.actionInterval(Shared.api(), player, Shared.core().Skill.FISHING, "tempoross", DATA.ticks.pool);
  player.setPositionToFace(npc.getLocation());
  Shared.spam(player, "You start harpooning fish.");
  Shared.animate(player, harpoonAnim(harpoon, true));
  Shared.startAction(player, "pool", (ticks) => {
    if (fight.phase !== "submerged" || npc.getContentId() !== NPC.POOL) return false;
    if (ticks % poolTicks !== 0) return true;
    Shared.animate(player, harpoonAnim(harpoonOf(player) ?? harpoon, false));
    scatter(player, fight, npc);
    return fight.phase === "submerged";
  });
  return true;
}

/** One scatter: 8-12 essence in the recordings, points, XP and run energy. */
function scatter(player, fight, npc) {
  const damage = Shared.randomInt(DATA.damage.poolMin / 10, DATA.damage.poolMax / 10);
  const success = damage > 0 && fight.phase === "submerged";
  if (success) {
    Shared.spam(player, "The glowing fish scatter, shedding their magical scales.");
    const here = npc.getLocation();
    player.getPacketSender().sendAreaSound(SOUND.POOL, here.getX(), here.getY(), here.getZ(), 1, 0, 11);
    Shared.addXp(player, "FISHING", (Shared.xpBase(player) * 11) / 100);
    fight.addPoints(player, DATA.points.scatter);
    player.setRunEnergy(player.getRunEnergy() + 3);
    player.getPacketSender().sendRunEnergy();
    fight.damageEssence(damage * 10);
  }
  fight.boss?.showHitsplat(success ? damage : 0, null, {
    current: fight.essence,
    max: fight.maxEssence,
    bar: { id: 19, width: 100 },
  }, player, DATA.damage.poolMax / 10);
  useCharge(player, harpoonOf(player));
}

function attachSpots(api) {
  api.onNpcInteraction("Fishing spot", { Harpoon: harpoonSpot });
  api.onNpcInteraction("<col=00ffff>Spirit pool</col>", { Harpoon: harpoonPool });
}

module.exports = { HARPOONS, Spots, attachSpots, catchChance, canHarpoon, harpoonOf, catchFish, scatter };
