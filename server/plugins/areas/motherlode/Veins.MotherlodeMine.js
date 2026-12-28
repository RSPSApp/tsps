/**
 * Motherlode Mine's ore veins. The map holds every vein depleted and the live veins are spawned
 * over them (as captured). A vein starts its timer when its first pay-dirt is mined, depletes when
 * it runs out, and respawns later.
 */
const { Animation } = require("../../../src/main/typescript/elvarg/game/model/Animation");
const { Item } = require("../../../src/main/typescript/elvarg/game/model/Item");
const { Skill } = require("../../../src/main/typescript/elvarg/game/model/Skill");
const { RegionManager } = require("../../../src/main/typescript/elvarg/game/collision/RegionManager");
const { ItemIds } = require("../../../src/main/typescript/elvarg/util/IdEnums");
const { findBestPickaxe, FIRST_ROLL_DELAY_TICKS } = require("../../skills/Mining.plugin");
const { actionInterval } = require("../../skills/SkillActions");
const Mine = require("./State.MotherlodeMine");
const { loc, swapLoc, findLoc, scenePlayers, areaSound } = require("./World.MotherlodeMine");

/** Depleted vein (in the map) -> the live vein spawned over it: single, left, middle, right. */
const VEIN_FOR_DEPLETED = new Map([[26665, 26661], [26666, 26662], [26667, 26663], [26668, 26664]]);
const VEIN_IDS = new Set(VEIN_FOR_DEPLETED.values());

/**
 * Ticks a vein lasts after its first pay-dirt (Wiki: 23-27 seconds below, 36-40 above; rev 241
 * d6cfc3ea: t3461->t3505 = 44t and t3701->t3745 = 44t below), and until it respawns/resets once
 * its lifespan expires across 26+ normal-world rev 241-243 captures: 175 ticks on the lower inner
 * ring (d6cfc3ea t3505->t3680, t3575->t3750, t3745->t3920; 50e638d4) and 100 ticks on the lower
 * outer ring and upper level (d6cfc3ea t3508->t3608; 3e1b1cf9 t5951->t6051, t6561->t6661; b064973b;
 * 2ffabf3c; abf56d3f), sent to script 5474 as remaining + 1 (176 vs 101).
 */
const LIFESPAN = { lower: [38, 45], upper: [60, 67] };
const RESPAWN = { lowerInner: 175, lowerOuter: 100, upper: 100 };
const RESPAWN_TIMER_SCRIPT = 5474; // add_overlaytimer_loc: coord, loc, shape, timer id, ticks, colour, 0
const RESPAWN_TIMER_ID = 1;
const RESPAWN_TIMER_COLOUR = 16765184;
const PAY_DIRT_XP = 60;
/** OpenRune's (ISC) pay-dirt roll. */
const PAY_DIRT_CHANCE = { low: 60, high: 105 };
const ANIMATION_TICKS = 3;
const PAY_DIRT_SOUND = 3600;
const DEPLETE_SOUND = 2661;
const INVENTORY_FULL_SOUND = 2277; // pillory_wrong
const INVENTORY_FULL = "Your inventory is too full to hold any more pay-dirt.";

/**
 * Each pickaxe's wall-mining animation (RuneLite's MINING_MOTHERLODE_*; dragon as captured; infernal as
 * rsprox_transcripts/226/1636.txt tick 5140 shows on the Meiyerditch strange wall, members world).
 */
const WALL_ANIMATIONS = new Map([
  [ItemIds.BRONZE_PICKAXE, 6753], [ItemIds.IRON_PICKAXE, 6754], [ItemIds.STEEL_PICKAXE, 6755],
  [ItemIds.BLACK_PICKAXE, 3866], [ItemIds.MITHRIL_PICKAXE, 6757], [ItemIds.ADAMANT_PICKAXE, 6756],
  [ItemIds.RUNE_PICKAXE, 6752], [ItemIds.DRAGON_PICKAXE, 6758],
  [ItemIds.INFERNAL_PICKAXE, 4481], [ItemIds.INFERNAL_PICKAXE_UNCHARGED_, 4481],
]);

/** "x,y" -> vein */
const veins = new Map();
/** player -> their mining */
const miners = new Map();

function random([min, max]) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function keyOf(x, y) {
  return `${x},${y}`;
}

/** Spawns a live vein over each depleted one in the map. */
function spawnAll() {
  const { minX, maxX, minY, maxY } = Mine.MINE;
  RegionManager.loadMapFiles(minX, minY);
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      for (const [depletedId, oreId] of VEIN_FOR_DEPLETED) {
        const depleted = findLoc(depletedId, [x, y]);
        if (!depleted) continue;
        const vein = {
          tile: [x, y],
          depletedId,
          oreId,
          type: depleted.getType(),
          face: depleted.getFace(),
          upper: Mine.isUpperLevel(x, y),
          inner: Mine.isLowerInnerVein(x, y),
          depletesAt: -1,
          respawnsAt: -1,
          depleted: false,
        };
        veins.set(keyOf(x, y), vein);
        swapLoc(depleted, loc(oreId, vein.tile, vein.type, vein.face));
      }
    }
  }
}

function isActive(vein) {
  return !vein.depleted;
}

function respawnTicks(vein) {
  return vein.upper ? RESPAWN.upper : (vein.inner ? RESPAWN.lowerInner : RESPAWN.lowerOuter);
}

/** Sends add_overlaytimer_loc (5474) on plane 0 to main-world scene viewers (rev 241 d6cfc3ea). */
function sendRespawnTimer(vein, locId, ticks) {
  if (!vein.tile || !(ticks > 0)) return;
  const [x, y] = vein.tile;
  const coordinate = (x << 14) | y;
  for (const player of scenePlayers(x, y)) {
    player.getPacketSender().sendClientScript(
      RESPAWN_TIMER_SCRIPT, coordinate, locId, vein.type, RESPAWN_TIMER_ID, ticks, RESPAWN_TIMER_COLOUR, 0,
    );
  }
}

/**
 * Lifespan expired without a pay-dirt mined on that tick: starts the respawn clock while keeping
 * the vein live for one final pay-dirt (Wiki Ore_vein; rev 241 d6cfc3ea t3505, t3508, t3745, t3820).
 */
function expire(vein, now) {
  vein.depletesAt = -1;
  const duration = respawnTicks(vein);
  vein.respawnsAt = now + duration;
  sendRespawnTimer(vein, vein.oreId, duration + 1);
}

function deplete(vein, now) {
  if (!vein.tile || vein.depleted) return;
  vein.depletesAt = -1;
  if (vein.respawnsAt < 0) vein.respawnsAt = now + respawnTicks(vein);
  vein.depleted = true;
  const ore = findLoc(vein.oreId, vein.tile);
  if (ore) swapLoc(ore, loc(vein.depletedId, vein.tile, vein.type, vein.face));
  areaSound(DEPLETE_SOUND, vein.tile, { delay: 10, radius: 1 });
  sendRespawnTimer(vein, vein.depletedId, Math.max(1, vein.respawnsAt - now + 1));
  for (const [miner, mining] of [...miners]) {
    if (mining.vein === vein) stopMining(miner);
  }
}

function respawn(vein) {
  if (vein.depleted) {
    const depleted = findLoc(vein.depletedId, vein.tile);
    if (depleted) swapLoc(depleted, loc(vein.oreId, vein.tile, vein.type, vein.face));
    vein.depleted = false;
  }
  vein.respawnsAt = -1;
}

function wallAnimation(pickaxe) {
  const id = WALL_ANIMATIONS.get(pickaxe.id);
  return id === undefined ? pickaxe.animation : new Animation(id);
}

function heldPayDirt(player) {
  return player.getInventory().getAmount(Mine.PAY_DIRT);
}

/** Why the player can't mine this vein now, or null. */
function refusal(player, vein) {
  const state = Mine.stateOf(player);
  if (Mine.baseMiningLevel(player) < Mine.PAY_DIRT_LEVEL) {
    return `You need a Mining level of ${Mine.PAY_DIRT_LEVEL} to mine this vein.`;
  }
  if (!findBestPickaxe(player)) return "You need a pickaxe to mine this rock.";
  if (Mine.sackTotal(state) >= Mine.capacity(state)) {
    return "The sack is full. You should collect your ore before mining any more pay-dirt.";
  }
  if (player.getInventory().isFull()) return INVENTORY_FULL;
  return isActive(vein) ? null : "";
}

/** The swing and each pay-dirt are spam in every rev 241-243 recording read (docs/motherlode-mine.md). */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);
}

/** A full inventory is a message box with a sound in those recordings; none shows how the other refusals are sent. */
function refuse(player, text) {
  if (text !== INVENTORY_FULL) return player.sendMessage(text);
  player.getPacketSender().sendSound(INVENTORY_FULL_SOUND, 0, 0);
  const { DialogueChainBuilder, StatementDialogue } = api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

/** The vein's Mine. */
function mineVein({ player, objectId, location }) {
  if (!VEIN_IDS.has(objectId)) return false;
  const vein = veins.get(keyOf(location.x, location.y));
  if (!vein) return false;
  const refused = refusal(player, vein);
  if (refused !== null) {
    if (refused) refuse(player, refused);
    return;
  }
  const state = Mine.stateOf(player);
  if (Mine.space(state) - heldPayDirt(player) <= 0) {
    player.sendMessage("You already have enough pay-dirt to fill the sack.");
  }
  const pickaxe = findBestPickaxe(player);
  spam(player, "You swing your pick at the rock.");
  player.performAnimation(wallAnimation(pickaxe));
  // The first roll is Mining's fixed delay, whatever the pickaxe (rsprox_transcripts/241/900036.txt: a vein clicked
  // beside it on tick 2853, the swing on 2854, pay-dirt on 2855); later rolls follow the pickaxe.
  miners.set(player, { vein, nextRollIn: FIRST_ROLL_DELAY_TICKS, nextAnimationIn: ANIMATION_TICKS, ...Mine.workStart(player) });
}

function stopMining(player, resetAnimation = true) {
  if (!miners.delete(player)) return;
  if (resetAnimation) player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
}

let api = null;

/**
 * Ticks to the next roll, as Mining rolls anywhere (Wiki, Pickaxe: dragon, infernal and crystal "3 ticks by default,
 * 1/6 [1/4] chance to be 2 ticks", members only), then content's pace (a league relic's).
 */
function rollTicks(player, pickaxe) {
  const request = { pickaxe, ticks: null };
  api?.emitCustomEvent?.("mining:roll-interval", request);
  return actionInterval(api, player, Skill.MINING, "mine", request.ticks ?? pickaxe.attemptIntervalTicks);
}

const ROCK_GOLEM_BASE = 247200;

function init(pluginApi) {
  api = pluginApi;
}

/** Wiki: "Ores are determined when the pay-dirt is mined, not when cleaning." */
function awardPayDirt(player, vein, now) {
  const state = Mine.stateOf(player);
  // Content may make golden nuggets commoner ("minigame:chance", a league fragment): `multiplier` times.
  const nuggets = { player, minigame: "motherlode-mine", kind: "golden-nugget", multiplier: 1 };
  api?.emitCustomEvent?.("minigame:chance", nuggets);
  state.held.push(Mine.rollOre(Mine.miningLevel(player), Math.random, nuggets.multiplier, Mine.hasEliteDiary(api, player)).key);
  Mine.save(player, state);
  // The Rock golem, per pay-dirt (Wiki, Rock golem: Motherlode Mine 247,200), before the pay-dirt as Mining's rocks
  // roll it (a winning pet takes the last backpack slot).
  api?.emitCustomEvent?.("pets:skilling-roll", { player, skill: Skill.MINING, petBase: ROCK_GOLEM_BASE, handled: false });
  // A golem that took the last slot leaves the pay-dirt no room: it goes to the floor, as Mining's ore does.
  const payDirt = new Item(Mine.PAY_DIRT, 1);
  const inventory = player.getInventory();
  const room = inventory.getAddableAmount?.(payDirt) ?? (inventory.isFull() ? 0 : 1);
  if (room > 0) inventory.add(payDirt, true);
  else api.getItemOnGroundManager().registers(player, payDirt);
  spam(player, "You manage to mine some pay-dirt.");
  player.getPacketSender().sendSound(PAY_DIRT_SOUND, 0, 0);
  // The pay-dirt that fills the inventory opens the box and ends the mining on its own tick (d6cfc3ea t3867). The XP
  // comes after the box, as recorded, so a level-up waits for the box to close instead of replacing it.
  if (inventory.isFull()) {
    refuse(player, INVENTORY_FULL);
    stopMining(player);
  }
  // The prospector outfit raises it ("mining:xp-multiplier"; the Wiki's Motherlode Mine shop table lists its Exp boost).
  const xp = { player, multiplier: 1 };
  api?.emitCustomEvent?.("mining:xp-multiplier", xp);
  player.getSkillManager().addExperiences(Skill.MINING, PAY_DIRT_XP * xp.multiplier);
  if (vein.tile) {
    if (vein.depletesAt < 0 && !(vein.respawnsAt >= 0)) {
      vein.depletesAt = now + random(vein.upper ? LIFESPAN.upper : LIFESPAN.lower);
    } else if ((vein.depletesAt >= 0 && now >= vein.depletesAt) || (vein.respawnsAt >= 0 && !vein.depleted)) {
      deplete(vein, now);
    }
  }
}

function tickMiner(player, mining, now) {
  if (Mine.takenAway(player, mining)) return stopMining(player, false);
  if (!player.isRegistered?.() || player.getMovementQueue().size() > 0) return stopMining(player);
  const { vein } = mining;
  const refused = refusal(player, vein);
  if (refused !== null) {
    if (refused) refuse(player, refused);
    return stopMining(player);
  }
  const pickaxe = findBestPickaxe(player);
  if (--mining.nextAnimationIn <= 0) {
    mining.nextAnimationIn = ANIMATION_TICKS;
    player.performAnimation(wallAnimation(pickaxe));
  }
  if (--mining.nextRollIn > 0) return;
  mining.nextRollIn = rollTicks(player, pickaxe);
  // The gem pre-roll first (Wiki, Motherlode Mine: "The veins also have a chance to give uncut gems for no
  // experience"): a hit is that attempt's whole result, with no pay-dirt and no change to the vein.
  const gem = { player, gem: false };
  api?.emitCustomEvent?.("mining:gem-roll", gem);
  if (gem.gem) return;
  if (Math.random() < Mine.successChance(PAY_DIRT_CHANCE.low, PAY_DIRT_CHANCE.high, Mine.miningLevel(player))) {
    awardPayDirt(player, vein, now);
  }
}

function tick(now) {
  for (const vein of veins.values()) {
    if (vein.respawnsAt >= 0 && now >= vein.respawnsAt) respawn(vein);
  }
  for (const [player, mining] of miners) tickMiner(player, mining, now);
  for (const vein of veins.values()) {
    if (vein.depletesAt >= 0 && now >= vein.depletesAt) expire(vein, now);
  }
}

module.exports = { init, spawnAll, mineVein, stopMining, tick, wallAnimation, veins, miners, VEIN_IDS, LIFESPAN, RESPAWN, _test: { awardPayDirt } };
