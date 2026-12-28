"use strict";

/**
 * Guthix balance used on a held vampyre juvenile or juvinate: it dies, turns back into a human who
 * hands over a reward or turns feral (Wiki, quoting Mod Ash on 16 March 2026: "16% instant die, 68%
 * turn human, 16% get angry, with no chance modifiers"). Darkmeyer's always die (Wiki: Vampyre
 * Juvenile 15305880, Vampyre Juvinate 15392016).
 *
 * rsprox 391, 396 and 399 (30 outcomes, all on normal worlds): any dose works. The player faces the
 * vampyre and plays burgh_human_capture_pour as the potion is used, and the outcome comes two ticks
 * later, on the tick the dose goes (a (1) leaves a vial):
 * - dies (391 t8823, 399 t190): "The vampyre dies instantly.", the held form plays its dust animation
 *   with burgh_vampire_dust and says "Graahhhhhhh!", synth 882 and 100 Prayer XP; two ticks later it
 *   leaves the world and its drop (vampyre dust) lands on its tile, the loot tracker naming its held
 *   form;
 * - human (391 t7003): "The vampyre is turned back into a human.", synth 881, the vampyre leaves and
 *   a human takes its tile facing south, then thanks the player in a chat head (chathap3). On that
 *   line's Continue, or when it is closed (391 t9477), the reward is rolled and handed over: into the
 *   pack, or on the ground under the player when it is full (18 of 21), in an item box with "You're
 *   handed a certificate of treasure as a reward." The human leaves 200 ticks after it came (391,
 *   399);
 * - feral (391 t10737, 399 t262): "The vampyre becomes feral.", it turns into its feral form, says
 *   "Rarrrghhhh!" and attacks, with synth 887; it turns to the player who poured and claws 3 ticks
 *   after the outcome (391 t10737 to t10740), in every family. A player not yet tolerant of the area
 *   is attacked sooner by the feral's own aggression: in TSPS it turns to them on the outcome tick
 *   and claws a tick later. Our inference is that tolerance explains why 399's claw came a tick after
 *   the outcome (t262 to t263, under three minutes into its recording) and 391's three ticks after
 *   (more than 100 minutes in); 399 shows the facing only on the claw tick.
 *   Killed, it drops only vampyre dust (Wiki: Feral Vampyre 15356500, "have no drops besides vampyre
 *   dust"; 391 t10794, 399 t306), not the table of the Haunted Woods ferals its id shares.
 * Used on a vampyre that is not held (391 t8794): "This vampyre seems too strong to be influenced by
 * the potion." and "You need to use this on a held vampyre for it to have an effect.", and nothing
 * else. Killing the feral form, or the death above, brings the vampyre back a tick sooner than a mist
 * or a cure does (391: 49 ticks against 50; 396 and 399: 24 against 25).
 *
 * Ours: the Sins of the Father trek's juvinates always die, because they have no feral or human form.
 * Both refusal lines go out every time, the only case recorded. The feral form starts at its full
 * hitpoints, as the recorded health bar after its first hit suggests (391 t10741). The human wanders
 * within 2 tiles, as the recorded ones only step about near where they were cured (the Wiki says they
 * walk north for about three minutes; the recordings show them wander and leave after 200 ticks). A
 * medium clue rolled while the player cannot take one is rolled again after the "sneaking suspicion"
 * line, as 391 t9959 shows another reward after that line. A player who logs out, or is saved at a
 * server shutdown, on the thanks line gets the reward all the same, into the pack or, when it is
 * full, under them as they leave (a logout closes the line, which hands it over; a shutdown hands it
 * over before its save), because the cure has happened and the reward would otherwise be lost. A
 * second cure's thanks line replacing the first hands over the first reward, because that line is
 * closed as a walk click closes it (391 t9477).
 */
const Common = require("./Common.VampyreJuveniles");
const { cancel, release } = require("./Hold.VampyreJuveniles");
const REWARDS = require("../data/vampyre-cure-rewards.json");

const TOO_STRONG_MESSAGE = "This vampyre seems too strong to be influenced by the potion.";
const NOT_HELD_MESSAGE = "You need to use this on a held vampyre for it to have an effect.";
const DIES_MESSAGE = "The vampyre dies instantly.";
const HUMAN_MESSAGE = "The vampyre is turned back into a human.";
const FERAL_MESSAGE = "The vampyre becomes feral.";
const DIES_SHOUT = "Graahhhhhhh!";
const FERAL_SHOUT = "Rarrrghhhh!";
const THANKS_LINE = "Thanks so much for saving me from being a vampyre. Here, take this certificate, I'm sorry but it's all I can offer as a reward.";
/** chathap3. */
const THANKS_EXPRESSION = 569;
const REWARD_TEXT = "You're handed a certificate of treasure as a reward.";
const TALK_AGAIN_VARIANT = "standard-dialogue-talking-to-them-again";
/** The thanks line's chat box (chat_left). */
const THANKS_BOX = 231;
const POUR = "burgh_human_capture_pour";
const DUST = "burgh_vampire_dust";
const DIES_SOUND = 882;
const HUMAN_SOUND = 881;
const FERAL_SOUND = 887;
const PRAYER_XP = 100;
const OUTCOME_TICKS = 2;
const FERAL_FIRST_CLAW_TICKS = 3;
const REMOVAL_TICKS = 2;
const HUMAN_TICKS = 200;
const HUMAN_WANDER_RADIUS = 2;
/** Out of 100: dies below 16, turns human below 84, feral above. */
const DIES_BELOW = 16;
const HUMAN_BELOW = 84;

let api = null;
/** Players owed a reward: the thanks line is up. */
const owed = new WeakSet();
/** Feral vampyres made by the potion: their death brings them back a tick sooner. */
const ferals = new WeakSet();
/** Every cured human's id, resolved once. */
let humanIds = null;

function core() {
  return Common.core();
}

/** Guthix balance (4) to (1), each with the dose it leaves (a (1) leaves a vial). */
function doses() {
  const { ItemIdentifiers } = core();
  return new Map([
    [ItemIdentifiers.GUTHIX_BALANCE_4_, ItemIdentifiers.GUTHIX_BALANCE_3_],
    [ItemIdentifiers.GUTHIX_BALANCE_3_, ItemIdentifiers.GUTHIX_BALANCE_2_],
    [ItemIdentifiers.GUTHIX_BALANCE_2_, ItemIdentifiers.GUTHIX_BALANCE_1_],
    [ItemIdentifiers.GUTHIX_BALANCE_1_, ItemIdentifiers.VIAL],
  ]);
}

function sound(player, id) {
  const { Sound, Sounds } = core();
  Sounds.sendSound(player, new Sound(id, 1, 0, 0));
}

/** Takes the dose, from the slot it was used from if it is still there. */
function spendDose(player, itemId, slot) {
  const { Item } = core();
  const inventory = player.getInventory();
  const items = inventory.getItems();
  const at = items[slot]?.getId?.() === itemId ? slot : items.findIndex((item) => item?.getId?.() === itemId);
  if (at < 0) return false;
  inventory.set(at, new Item(doses().get(itemId), 1));
  inventory.refreshItems();
  return true;
}

function useOnVampyre(event) {
  const { player, target, itemId, slot } = event;
  if (!doses().has(itemId) || !Common.memberOf(target)) return;
  event.handled = true;
  if (!Common.isHeld(target)) {
    player.sendMessage(TOO_STRONG_MESSAGE);
    player.sendMessage(NOT_HELD_MESSAGE);
    return;
  }
  const { Animation, CacheDefinitions, CountdownTask, TaskManager } = core();
  player.faceMobileBriefly(target);
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(POUR)));
  TaskManager.submit(new CountdownTask(player, OUTCOME_TICKS, () => outcome(player, target, itemId, slot)));
}

/** Two ticks after the pour: only on a vampyre still held and not dying, with the dose still there. */
function outcome(player, npc, itemId, slot) {
  if (!player.isRegistered() || !npc.isRegistered() || npc.isDyingFunction() || !Common.isHeld(npc)) return;
  if (!spendDose(player, itemId, slot)) return;
  const member = Common.memberOf(npc);
  const roll = Math.random() * 100;
  if (member.family.alwaysDies || roll < DIES_BELOW) dies(player, npc, member);
  else if (roll < HUMAN_BELOW) turnHuman(player, npc, member);
  else turnFeral(player, npc, member);
}

function dies(player, npc, member) {
  const { Animation, CacheDefinitions, CountdownTask, Graphic, Skill, TaskManager } = core();
  cancel(npc);
  npc.getCombat().reset();
  npc.setDying(true);
  npc.performAnimation(new Animation(member.family.dustSeq));
  npc.performGraphic(new Graphic(CacheDefinitions.getSpotanimId(DUST)));
  npc.forceChat(DIES_SHOUT);
  player.sendMessage(DIES_MESSAGE);
  sound(player, DIES_SOUND);
  player.getSkillManager().addExperiences(Skill.PRAYER, PRAYER_XP);
  TaskManager.submit(new CountdownTask(npc, REMOVAL_TICKS, () => removeDead(player, npc)));
}

/**
 * Two ticks after it died: its drop and its Slayer kill, then it leaves. A Temple Trekking room or the
 * Sins of the Father trek takes its own NPC out ("vampyres:guthix-balance").
 */
function removeDead(player, npc) {
  if (!npc.isRegistered()) return;
  Common.leave(npc);
  const { NPCDeathTask } = core();
  const npcId = npc.getId();
  const location = npc.getLocation().clone();
  const drops = [];
  api.emitCustomEvent("npc-drops:roll-table", { player, npcId, npc, drops });
  // This kill skips NpcDrops' death roll, so a Deadman sigil (Drops.Sigils.js) is asked here.
  api.emitCustomEvent("sigils:kill-drops", { player, npc, npcId, drops });
  api.emitCustomEvent("sigils:dropped", { drops });
  api.emitCustomEvent("npc-drops:place", { player, npc, drops, location, npcId });
  api.emitCustomEvent("slayer:credit-kill", { player, npc, npcId });
  const request = { player, npc, outcome: "dies", handled: false };
  api.emitCustomEvent("vampyres:guthix-balance", request);
  if (!request.handled) new NPCDeathTask(npc).remove(Math.max(1, npc.getDefinition().getRespawn() - 1));
}

function turnHuman(player, npc, member) {
  const { CountdownTask, DialogueChainBuilder, Direction, NPCDeathTask, NpcDialogue, ActionDialogue, TaskManager } = core();
  const humans = member.humans;
  const humanId = humans[Math.floor(Math.random() * humans.length)];
  const at = npc.getLocation().clone();
  cancel(npc);
  Common.leave(npc);
  const face = Direction.SOUTH.getId();
  const request = { player, npc, outcome: "human", humanId, wanderRadius: HUMAN_WANDER_RADIUS, face, human: null, handled: false };
  api.emitCustomEvent("vampyres:guthix-balance", request);
  if (!request.handled) {
    new NPCDeathTask(npc).remove();
    request.human = api.spawnNpc({ id: humanId, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: HUMAN_WANDER_RADIUS, face });
  }
  const human = request.human;
  if (human) {
    human.faceMobileBriefly(player);
    TaskManager.submit(new CountdownTask(human, HUMAN_TICKS, () => api.removeNpc(human)));
  }
  player.sendMessage(HUMAN_MESSAGE);
  sound(player, HUMAN_SOUND);
  // A second cure's thanks replaces the first one's line: that line is closed, so its reward comes first.
  if (owed.has(player)) handOver(player);
  owed.add(player);
  const chain = new DialogueChainBuilder();
  chain.add(new NpcDialogue(0, humanId, THANKS_LINE, undefined, THANKS_EXPRESSION));
  chain.add(new ActionDialogue(1, { execute: () => handOver(player) }));
  player.getDialogueManager().startDialogues(chain);
}

function turnFeral(player, npc, member) {
  release(npc);
  npc.setNpcTransformationId(member.feral);
  npc.setHitpoints(npc.getMaxHitpoints());
  npc.forceChat(FERAL_SHOUT);
  ferals.add(npc);
  player.sendMessage(FERAL_MESSAGE);
  sound(player, FERAL_SOUND);
  const { CountdownTask, TaskManager } = core();
  // It turns to the player and claws on the same tick, 3 ticks after the outcome.
  TaskManager.submit(new CountdownTask({}, FERAL_FIRST_CLAW_TICKS, () => {
    if (npc.isRegistered() && !npc.isDyingFunction() && npc.getId() === member.feral) npc.getCombat().attack(player);
  }));
}

/** One roll of the reward table; a medium clue the player cannot take is rolled again. */
function rollReward(player) {
  const { ItemIdentifiers } = core();
  for (;;) {
    let roll = Math.floor(Math.random() * REWARDS.rolls);
    const row = REWARDS.rewards.find((entry) => (roll -= entry.weight) < 0);
    if (!row.clue) return { itemId: row.item, amount: row.amount };
    const allowed = { player, tier: row.clue, allowed: null };
    api.emitCustomEvent("treasure-trails:can-receive", allowed);
    if (allowed.allowed !== false) {
      const award = { player, itemId: ItemIdentifiers.CLUE_SCROLL_MEDIUM_, box: false };
      api.emitCustomEvent("treasure-trails:clue-item", award);
      return { itemId: award.itemId, amount: 1 };
    }
    api.emitCustomEvent("treasure-trails:missed-clue", { player, tier: row.clue });
  }
}

/** The reward, once: into the pack, or under the player when it is full, with its item box. */
function handOver(player) {
  if (!owed.delete(player)) return;
  const { Item, ItemStatementDialogue } = core();
  const { itemId, amount } = rollReward(player);
  const item = new Item(itemId, amount);
  if (player.getInventory().getAddableAmount(item) >= amount) {
    player.getInventory().add(item);
  } else {
    const ground = { player, itemId, area: player.getPrivateArea?.() ?? null, options: {} };
    api.emitCustomEvent("npc-drops:ground-options", ground);
    api.getItemOnGroundManager().registerLocation(player, item, player.getLocation().clone(), ground.area ?? undefined, ground.options);
  }
  if (player.isRegistered()) ItemStatementDialogue.send(player, itemId, REWARD_TEXT);
}

/** The thanks line closed without its Continue (a walk click): the reward comes all the same. */
function boxClosed({ player, interfaceId }) {
  if (interfaceId === THANKS_BOX && owed.has(player)) handOver(player);
}

/**
 * "npc-drops:add": a feral one the potion made drops its vampyre dust and nothing else, trimmed before any
 * "npc-drops:roll" listener (league tasks, Ironman) sees its drops.
 */
function feralDrops({ npc, drops }) {
  const member = Common.memberOf(npc);
  if (member?.feral == null || npc.getId() !== member.feral || !Array.isArray(drops)) return;
  const { ItemIdentifiers } = core();
  for (let i = drops.length - 1; i >= 0; i--) {
    if (drops[i].itemId !== ItemIdentifiers.VAMPYRE_DUST) drops.splice(i, 1);
  }
}

/** "npc:respawn-ticks" { npc, ticks }: a feral one, killed, comes back a tick sooner. */
function feralRespawn(timing) {
  if (ferals.delete(timing.npc)) timing.ticks -= 1;
}

/**
 * Talk-to on a cured human plays its "talking to them again" line (391), not the thanks line the
 * transcript lists first. Only the Burgh de Rott and Temple Trekking ones have a Talk-to option.
 */
function talkAgainVariant({ npc, npcId }) {
  humanIds ??= new Set(Common.members().flatMap((member) => member.humans));
  return humanIds.has(npc?.getId?.() ?? npcId) ? TALK_AGAIN_VARIANT : undefined;
}

/** A server shutdown saves without closing the thanks line: every reward still owed is handed over first. */
function shutdown() {
  core().World.getPlayers().forEach((player) => player && handOver(player));
}

function attachCure(pluginApi) {
  api = pluginApi;
  api.onItemOnNpc(useOnVampyre, { noted: false });
  api.onCustomEvent("interface:closed", boxClosed);
  api.onCustomEvent("npc:respawn-ticks", feralRespawn);
  api.onCustomEvent("npc-drops:add", feralDrops);
  api.onServerShutdown(shutdown);
  api.onNpcDialogueVariant(talkAgainVariant);
}

module.exports = { attachCure };
