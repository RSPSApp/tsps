/**
 * Prospector Percy's washing machine: the hoppers take pay-dirt, which floats down the channel
 * while a water wheel turns and washes into ore in the player's sack. The wheels' struts break
 * and are repaired with a hammer.
 */
const { Animation } = require("../../../src/main/typescript/elvarg/game/model/Animation");
const { Item } = require("../../../src/main/typescript/elvarg/game/model/Item");
const { Location } = require("../../../src/main/typescript/elvarg/game/model/Location");
const { Skill } = require("../../../src/main/typescript/elvarg/game/model/Skill");
const { World } = require("../../../src/main/typescript/elvarg/game/World");
const { DialogueChainBuilder } = require("../../../src/main/typescript/elvarg/game/model/dialogues/builders/DialogueChainBuilder");
const { NpcDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/NpcDialogue");
const { ItemStatementDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { EndDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/EndDialogue");
const { holdsHammer, holdsImcandoHammer } = require("../../items/Hammers");
const Mine = require("./State.MotherlodeMine");
const { loc, swapLoc, findLoc, ObjectManager } = require("./World.MotherlodeMine");

const HOPPER = 26674;
const LOWER_HOPPER = [3748, 5672];
const UPPER_HOPPER = [3755, 5677];
/**
 * The upper hopper is fenced in by railings, so it is used across them from the walkway (as
 * OpenRune's approach op): the path to it would otherwise fail its reach check.
 */
const UPPER_HOPPER_APPROACH = [3755, 5676];
const SACK = 26688;
const BROKEN_STRUT = 26670;
const FIXED_STRUT = 26669;
const BROKEN_WHEEL = 26672;
const FIXED_WHEEL = 26671;
const WATERFALL_FOAM = 2016;
const CENTREPIECE = 10;

/** The two wheels as captured: the map has them broken, and the server spawns them fixed. */
const STRUTS = [
  { strut: [3742, 5669], wheel: [3743, 5668], foam: [3743, 5671] },
  { strut: [3742, 5663], wheel: [3743, 5662], foam: [3743, 5665] },
];
/** OpenRune's (ISC) strut timer: each breaks 2-4 rounds of 97 ticks after its repair. */
const STRUT_ROUND_TICKS = 97;
const STRUT_ROUNDS = [2, 4];
/** Wiki: a 12% chance to repair each tick at Smithing 1, up to 27% at 99, for "1.5 times the player's current Smithing level" (Strut), so a boost counts. */
const REPAIR_CHANCE = { min: 0.12, max: 0.27 };
const REPAIR_XP_PER_LEVEL = 1.5;
const NEEDS_HAMMER = "You need a hammer to repair the strut.";
const HAMMER_ANIMATION = 3971;
/** swan_hammer_imcando_hammer: rsprox.com 8b2796bbe2c94e4bb5f6819a0a3e44a9 ticks 142 and 146, the off-hand version worn. */
const IMCANDO_HAMMER_ANIMATION = 8947;
const HAMMER_SOUND = 1786;
const HAMMER_ANIMATION_TICKS = 4;

/**
 * The channel's flowing water as captured: overlays (10459) round its four sides, and small foams
 * (2018) at its corners, all re-sent every 3 ticks while a wheel turns. The tick after the second
 * wheel jams they are all removed, and they come back on the next re-send after a repair.
 */
const WATER_OVERLAY = 10459;
const WATER_FOAM = 2018;
const GROUND_DECORATION = 22;
const CHANNEL_WATER = [
  ...Array.from({ length: 12 }, (_, i) => [[3743, 5660 + i], 2]),
  [[3743, 5672], 3],
  ...Array.from({ length: 4 }, (_, i) => [[3744 + i, 5672], 3]),
  ...Array.from({ length: 12 }, (_, i) => [[3748, 5661 + i], 0]),
  ...Array.from({ length: 5 }, (_, i) => [[3744 + i, 5660], 1]),
];
const CHANNEL_FOAMS = [[[3744, 5660], 0], [[3744, 5672], 2], [[3748, 5660], 0], [[3748, 5671], 3]];
const WATER_TICKS = 3;

/** The pay-dirt floating down the channel (npc 6564), one tile a tick, as captured. */
const CHANNEL_START = [3748, 5671];
const CHANNEL_TILES = 11;
const DEPOSIT_ANIMATION = 832;
const DEPOSIT_SOUND = 2496;
const CLEANED_SOUND = 2739;

/**
 * Percy's overhead lines (Wiki transcript) while a wheel, or both, are jammed. As captured, he calls
 * one out every 6 ticks for as long as a wheel is jammed, picked at random from the lines for how
 * many are: a wheel breaking doesn't start the cycle, it only changes his lines on the next one.
 */
const PERCY_TICKS = 6;
const PERCY_ONE_BROKEN = ["We got us a jammed wheel!", "Ye'd better fix that wheel!", "Git yer hammer an' fix that wheel!"];
const PERCY_BOTH_BROKEN = ["That water ain't flowing!", "Both them wheels be jammed!", "Git yer hammer an' fix them wheels!"];

let pluginApi;
let waterShown = false;
const struts = STRUTS.map((spot) => ({ ...spot, broken: true, breaksAt: -1, foamLoc: null }));
/** player -> their pay-dirt in the channel */
const batches = new Map();
/** player -> the strut they're hammering */
const hammering = new Map();

function init(api) {
  pluginApi = api;
}

function random([min, max]) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function isFlowing() {
  return struts.some((strut) => !strut.broken);
}

function repairStrut(strut, now) {
  const broken = findLoc(BROKEN_STRUT, strut.strut);
  if (broken) swapLoc(broken, loc(FIXED_STRUT, strut.strut, CENTREPIECE, 0));
  const wheel = findLoc(BROKEN_WHEEL, strut.wheel);
  if (wheel) swapLoc(wheel, loc(FIXED_WHEEL, strut.wheel, CENTREPIECE, 0));
  strut.foamLoc = loc(WATERFALL_FOAM, strut.foam, CENTREPIECE, 1);
  ObjectManager.register(strut.foamLoc, true);
  strut.broken = false;
  strut.breaksAt = now + STRUT_ROUND_TICKS * random(STRUT_ROUNDS);
}

function breakStrut(strut) {
  const fixed = findLoc(FIXED_STRUT, strut.strut);
  if (fixed) swapLoc(fixed, loc(BROKEN_STRUT, strut.strut, CENTREPIECE, 0));
  const wheel = findLoc(FIXED_WHEEL, strut.wheel);
  if (wheel) swapLoc(wheel, loc(BROKEN_WHEEL, strut.wheel, CENTREPIECE, 2));
  if (strut.foamLoc) ObjectManager.deregister(strut.foamLoc, true);
  strut.foamLoc = null;
  strut.broken = true;
  strut.breaksAt = -1;
}

/** The lines Percy picks from this tick, or null when he's quiet. */
function percyLines(now) {
  if (now % PERCY_TICKS !== 0 || !struts.some((strut) => strut.broken)) return null;
  return isFlowing() ? PERCY_ONE_BROKEN : PERCY_BOTH_BROKEN;
}

function percySays(lines) {
  const percy = World.getNpcs().search((npc) => npc?.getId() === pluginApi.core.NpcIdentifiers.PROSPECTOR_PERCY);
  percy?.forceChat(lines[Math.floor(Math.random() * lines.length)]);
}

function repairChance(player) {
  const level = Math.min(99, Math.max(1, player.getSkillManager().getCurrentLevel(Skill.SMITHING)));
  return REPAIR_CHANCE.min + ((REPAIR_CHANCE.max - REPAIR_CHANCE.min) * (level - 1)) / 98;
}

/** The broken strut's Hammer. */
function hammerStrut({ player, location }) {
  const strut = struts.find(({ strut: [x, y] }) => x === location.x && y === location.y);
  if (!strut?.broken) return;
  if (!holdsHammer(pluginApi.core, player)) {
    player.sendMessage(NEEDS_HAMMER);
    return;
  }
  hammering.set(player, { strut, nextAnimationIn: 0, ...Mine.workStart(player) });
}

function stopHammering(player) {
  hammering.delete(player);
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
}

function tickHammering(player, work, now) {
  if (Mine.takenAway(player, work)) {
    hammering.delete(player);
    return;
  }
  const { strut } = work;
  if (!strut.broken || !player.isRegistered?.() || player.getMovementQueue().size() > 0) {
    stopHammering(player);
    return;
  }
  if (!holdsHammer(pluginApi.core, player)) { // dropped since the click; ours, as a vein asks for the pickaxe again
    player.sendMessage(NEEDS_HAMMER);
    stopHammering(player);
    return;
  }
  if (--work.nextAnimationIn <= 0) {
    work.nextAnimationIn = HAMMER_ANIMATION_TICKS;
    player.performAnimation(new Animation(holdsImcandoHammer(pluginApi.core, player) ? IMCANDO_HAMMER_ANIMATION : HAMMER_ANIMATION, 10));
    player.getPacketSender().sendSound(HAMMER_SOUND, 0, 10);
  }
  if (Math.random() >= repairChance(player)) return;
  repairStrut(strut, now);
  stopHammering(player); // on the same tick, as captured
  pluginApi.emitCustomEvent?.("motherlode:strut-repaired", { player, strut: strut.strut });
  const level = player.getSkillManager().getCurrentLevel(Skill.SMITHING);
  player.getSkillManager().addExperiences(Skill.SMITHING, level * REPAIR_XP_PER_LEVEL);
}

/**
 * Lines the pay-dirt objectbox shows at the hopper and the sack, as rsprox captures of live
 * (rev 227-242, local recordings 1000521, 1002095, 1002196 and others) word them.
 */
const LINES = {
  NO_PAY_DIRT: "You don't have any pay-dirt to put in the hopper.",
  ALREADY_IN_MACHINE: "You've already got some pay-dirt in the machine.<br>You can put more in once the last batch comes out.",
  SACK_FULL: "The sack is getting full. You should empty it before<br>putting any more pay-dirt into the machine.",
  MACHINE_JAMMED: "The machine will need to be repaired before your pay-<br>dirt can be cleaned.",
  COLLECTED: "You collect your ore from the sack.",
  COLLECTED_EMPTY: "You collect your ore from the sack.<br>The sack is now empty.",
};

/** The objectbox (193) with pay-dirt beside the text, as every hopper and sack line is sent. */
function payDirtBox(player, text) {
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, Mine.PAY_DIRT, text),
    new EndDialogue(1),
  ));
}

/**
 * A hopper's Deposit: all the pay-dirt the sack has room for goes into the machine. As captured,
 * a player whose last batch is still in the machine is refused, a full sack refuses it, and with
 * both wheels jammed it goes in anyway with a warning (158 of 159 captured deposits on two
 * jammed wheels).
 * Pay-dirt the sack has no room for stays in the inventory without a line (rec 1000521 tick 232).
 */
function deposit({ player, objectId, location }) {
  if (objectId !== HOPPER) return false;
  const state = Mine.stateOf(player);
  if (location.x === UPPER_HOPPER[0] && location.y === UPPER_HOPPER[1] && !state.upperHopper) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new NpcDialogue(0, pluginApi.core.NpcIdentifiers.MERCY, "I don't think you should be using that without speaking to Percy first."),
      new EndDialogue(1),
    ));
    return;
  }
  const held = player.getInventory().getAmount(Mine.PAY_DIRT);
  // Ours: the order of these three refusals; no capture has more than one apply at once.
  if (held <= 0) {
    payDirtBox(player, LINES.NO_PAY_DIRT);
    return;
  }
  if (state.machine.length > 0) {
    payDirtBox(player, LINES.ALREADY_IN_MACHINE);
    return;
  }
  const count = Math.min(held, Mine.space(state));
  if (count <= 0) {
    payDirtBox(player, LINES.SACK_FULL);
    return;
  }
  player.getInventory().delete(Mine.PAY_DIRT, count);
  const ores = Mine.takeHeld(player, state, count, Mine.hasEliteDiary(pluginApi, player));
  state.machine.push(...ores);
  Mine.save(player, state);
  player.performAnimation(new Animation(DEPOSIT_ANIMATION));
  player.getPacketSender().sendSound(DEPOSIT_SOUND, 0, 0);
  queueBatch(player, ores);
  if (!isFlowing()) payDirtBox(player, LINES.MACHINE_JAMMED);
}

/** Walks to the upper hopper's railing rather than to a side of it. */
function routeToHopper(event) {
  const location = event.object.getLocation();
  if (event.objectId !== HOPPER || location.getX() !== UPPER_HOPPER[0] || location.getY() !== UPPER_HOPPER[1]) return;
  event.destination = { x: UPPER_HOPPER_APPROACH[0], y: UPPER_HOPPER_APPROACH[1], z: 0 };
}

/**
 * Pay-dirt appears at the top of the channel the tick after it's deposited, even when both wheels
 * are jammed (as captured), and waits there until the water flows.
 */
function queueBatch(player, ores) {
  const queue = batches.get(player) ?? [];
  queue.push({ ores, npc: null, tiles: -1 });
  batches.set(player, queue);
}

function spawnFloating() {
  const [x, y] = CHANNEL_START;
  const npc = pluginApi.spawnNpc({ id: pluginApi.core.NpcIdentifiers.COL_FF9040_PAY_DIRT_COL, x, y, z: 0, wanderRadius: 0 });
  npc?.setScriptedMovement?.(true);
  return npc;
}

/**
 * One tile down the channel. Live sends it as an NPC teleport each tick that keeps it in view,
 * without the jump flag, so the client floats it along (local recording mlm-loop, ticks 556-566:
 * `teleport`, never `telejump`). A plain moveTo drops the NPC from view for the tick and adds it
 * back, which with a move every tick hid it all the way (#6420).
 */
function advance(batch) {
  batch.tiles++;
  const [x, y] = CHANNEL_START;
  batch.npc?.teleportInView(new Location(x, y - batch.tiles, 0));
  return batch.tiles >= CHANNEL_TILES;
}

/** The batch reached the sack: its pay-dirt is ore now, with the Wiki's bonus XP. */
function clean(player, batch) {
  if (batch.npc) pluginApi.removeNpc(batch.npc);
  const state = Mine.stateOf(player);
  let xp = 0;
  for (const key of batch.ores) {
    const index = state.machine.indexOf(key);
    if (index < 0) continue;
    state.machine.splice(index, 1);
    state.sack[key] = (state.sack[key] ?? 0) + 1;
    xp += Mine.ORE_BY_KEY.get(key).xp;
  }
  Mine.save(player, state);
  if (xp > 0) player.getSkillManager().addExperiences(Skill.MINING, xp);
  Mine.syncVarbits(player);
  player.getPacketSender().sendSound(CLEANED_SOUND, 0, 30);
  player.sendMessage(Mine.sackTotal(state) >= Mine.capacity(state)
    ? "Some ore is ready to be collected from the sack. The sack is now full."
    : "Some ore is ready to be collected from the sack.");
}

function tickBatches() {
  const flowing = isFlowing();
  for (const [player, queue] of batches) {
    for (const batch of [...queue]) {
      if (batch.tiles < 0) {
        batch.tiles = 0;
        batch.npc = spawnFloating();
        continue;
      }
      if (!flowing || !advance(batch)) continue;
      queue.splice(queue.indexOf(batch), 1);
      clean(player, batch);
    }
    if (!queue.length) batches.delete(player);
  }
}

/** On login: pay-dirt left in the machine carries on down the channel. */
function resume(player) {
  const state = Mine.stateOf(player);
  if (state.machine.length && !batches.has(player)) queueBatch(player, [...state.machine]);
}

function forget(player) {
  for (const batch of batches.get(player) ?? []) {
    if (batch.npc) pluginApi.removeNpc(batch.npc);
  }
  batches.delete(player);
  hammering.delete(player);
}

/** The sack's Search: nuggets first, then each ore into the free slots (as captured). */
function searchSack({ player, objectId }) {
  if (objectId !== SACK) return false;
  const state = Mine.stateOf(player);
  if (Mine.sackTotal(state) === 0) {
    player.sendMessage(state.machine.length ? "Your pay-dirt is still being cleaned." : "The sack is empty.");
    return;
  }
  let collected = 0;
  for (const ore of Mine.ORES) {
    const stored = state.sack[ore.key] ?? 0;
    if (!stored) continue;
    const inventory = player.getInventory();
    const nuggetsStack = ore.item === Mine.GOLDEN_NUGGET && inventory.contains(ore.item);
    const take = ore.item === Mine.GOLDEN_NUGGET
      ? (nuggetsStack || inventory.getFreeSlots() > 0 ? stored : 0)
      : Math.min(stored, inventory.getFreeSlots());
    if (!take) continue;
    if (ore.item === Mine.GOLDEN_NUGGET) {
      // Content may raise the nuggets ("minigame:points" { player, minigame, points }); a raised
      // amount that no longer fits stays in the sack.
      const award = { player, minigame: "motherlode-mine", points: take };
      pluginApi.emitCustomEvent("minigame:points", award);
      const nuggets = new Item(ore.item, award.points);
      if (award.points !== take && inventory.getAddableAmount(nuggets) < award.points) continue;
      inventory.add(nuggets, true);
      // "motherlode:nuggets" { player, amount }: the nuggets the sack hands over, for a league's "Obtain 20 Golden Nuggets".
      pluginApi.emitCustomEvent("motherlode:nuggets", { player, amount: award.points });
    } else for (let i = 0; i < take; i++) inventory.add(new Item(ore.item, 1), true);
    state.sack[ore.key] = stored - take;
    collected += take;
  }
  Mine.save(player, state);
  Mine.syncVarbits(player);
  if (!collected) {
    // A message box with no sound (rsprox 236d4c27 t5990, a8eb6d76 t8236, rev 243).
    const { StatementDialogue } = pluginApi.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new StatementDialogue(0, "You don't have space to collect any ore."),
    ));
    return;
  }
  payDirtBox(player, Mine.sackTotal(state) === 0 ? LINES.COLLECTED_EMPTY : LINES.COLLECTED);
}

function waterLocs() {
  return [
    ...CHANNEL_WATER.map(([tile, face]) => loc(WATER_OVERLAY, tile, GROUND_DECORATION, face)),
    ...CHANNEL_FOAMS.map(([tile, face]) => loc(WATER_FOAM, tile, CENTREPIECE, face)),
  ];
}

function showWater() {
  for (const water of waterLocs()) ObjectManager.register(water, true);
  waterShown = true;
}

function hideWater() {
  for (const water of waterLocs()) ObjectManager.deregister(water, true);
  waterShown = false;
}

function start(now) {
  for (const strut of struts) repairStrut(strut, now);
  showWater();
}

function tick(now) {
  if (!isFlowing()) {
    if (waterShown) hideWater();
  } else if (now % WATER_TICKS === 0) {
    showWater();
  }
  for (const strut of struts) {
    if (!strut.broken && now >= strut.breaksAt) breakStrut(strut);
  }
  const lines = percyLines(now);
  if (lines) percySays(lines);
  for (const [player, work] of hammering) tickHammering(player, work, now);
  tickBatches();
}

/** ::mlmstrut - breaks a working strut now. */
function forceBreak({ player }) {
  const strut = struts.find((candidate) => !candidate.broken);
  if (!strut) return player.sendMessage("Both struts are already broken.");
  breakStrut(strut);
}

module.exports = {
  init, start, tick, percyLines, deposit, routeToHopper, searchSack, hammerStrut, resume, forget, forceBreak, isFlowing,
  struts, batches, HOPPER, LOWER_HOPPER, SACK, BROKEN_STRUT, CHANNEL_TILES, WATER_OVERLAY, WATER_FOAM,
  PERCY_ONE_BROKEN, PERCY_BOTH_BROKEN, LINES,
};
