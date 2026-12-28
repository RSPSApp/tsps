"use strict";

const { randomUUID } = require("node:crypto");
const Catalogue = require("./Catalogue.TreasureTrails");
const Dialogue = require("./Dialogue.TreasureTrails");
const League = require("./LeagueAreas.TreasureTrails");
const { attachDig, isDig, playDig } = require("./Dig.TreasureTrails");
const Wizards = require("./Wizards.TreasureTrails");
const Mage = require("./Mage.TreasureTrails");
const Tiers = require("./Tiers.TreasureTrails");
const { TIERS, META_PREFIX, completedAttribute, sharedCompletedCount } = Tiers;
const SKILL_CHALLENGES = require("./data/skill-challenges.json");
const NPC_SPAWNS = require("../../../data/definitions/npc-spawns.json");
const MASTER_PARTS = require("./data/master-parts.json");
// A three-part master step's torn parts, as the cache names them.
const TORN_PARTS = ["trail_master_part1", "trail_master_part2", "trail_master_part3"];
// The clue helper names a target tile but no area. Emote steps accept the beginner
// runtime's usual radius around it; music steps need the player near Cecilia's bridge.
const EMOTE_RADIUS = 3;
const MUSIC_RADIUS = 5;
const URI_STANDARD = "standard-dialogue";
const URI_REFUSAL = "speaking-with-another-player-s-uri-or-with-incorrect-attire";
// The two locs that ask a question speak through the NPC heads their ordinary talk uses (MonkeyMadnessI.Quest.js,
// world/SpiritTrees.plugin.js): `after` once that quest is complete.
const LOC_SPEAKERS = {
  cluehelper_anagram_hard_king_awowogei: { npc: "mm_awowogei_cutscene", after: { quest: "monkey_madness_ii", npc: "mm2_awowogei" } },
  cluehelper_cryptic_hard_ent: { npc: "treevillage_spirittree" },
};
// A master clue whose task Sherlock has not set yet (rsprox 1034 tick 1404, 1035 tick 363).
const SHOW_SHERLOCK = "Show this to Sherlock.";
let api;
let core;
const URI_TRANSFORM_HARD_CLUES = 300;
// Every recorded wizard and double agent spawn shows smokepuff_large at height 124 on its tile
// (rsprox_transcripts/236/03930.txt tick 180, 227/00091.txt tick 17831, 227/01768.txt tick 10782). A dig
// summon also resets the hint arrow and points it at the NPC, and the arrow resets on its death tick
// (236/03930.txt ticks 180 and 261); an emote's double agent comes with no arrow (227/01768.txt tick 10782).
const SPAWN_SMOKE = "smokepuff_large";
const SPAWN_SMOKE_HEIGHT = 124;
// A dug-up NPC's puff also plays the smokepuff area sound, range 4, on its tile (236/03930.txt tick 180,
// 237/01106.txt tick 2194, 237/01134.txt tick 9290); an emote's double agent gets none (227/01768.txt
// tick 10782, 235/01034.txt, 236/03929.txt).
const SPAWN_SMOKE_SOUND = 1930; // synth "smokepuff"
const SPAWN_SMOKE_SOUND_RANGE = 4;
// Every spawn sets cluehelper_npc_id to (npc type << 16) | npc index, and a dig with the arrow sets
// current_hint_arrow to 3; on the death tick the varbit goes to 0 and the varp to -1 (236/03930.txt ticks
// 180, 261; 237/01106.txt ticks 2194, 2226; 227/01768.txt tick 10782 for a double agent). A master fight's
// second and third wizards also fill cluehelper_npc_id2/3 (227/01768.txt tick 14302); that is not sent here.
const CLUEHELPER_NPC_VARP = "cluehelper_npc_id";
const HINT_ARROW_VARBIT = "current_hint_arrow";
const HINT_ARROW_NPC = 3;
// The most master_clue_prev_distance's 12 bits hold.
const MAX_PREV_DISTANCE = 4095;
let catalogues = new Map();
const uris = new WeakMap();
// A trail's live fight (Wiki "Saradomin wizard", "Double agent"): player -> { npc, token }, and back.
const encounters = new WeakMap();
const encounterOwners = new WeakMap();
const playing = new WeakMap();
const pick = (entries, random = Math.random) => entries[Math.floor(random() * entries.length)];
const location = entity => ({ x: entity.getLocation().getX(), y: entity.getLocation().getY(), z: entity.getLocation().getZ() });
const distance = (a, b) => a.z === b.z ? Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) : Infinity;
const metaKey = tier => META_PREFIX + tier.name;
// The cache's collection log categories and the label its script 2735 gives each count.
const clueCategoryName = tier => `${tier.label} Treasure Trails`;
const rareClueCategoryName = tier => `${tier.label} Treasure Trails (Rare)`;

function data(tier) {
  if (!catalogues.has(tier.name)) catalogues.set(tier.name, loadCatalogue(tier));
  return catalogues.get(tier.name);
}

/** The tier's catalogue, with the steps and Sherlock tasks this server can finish. */
function loadCatalogue(tier) {
  const loaded = Catalogue.load(core, tier);
  loaded.supportedTasks = [...loaded.tasks.values()].filter(task => SKILL_CHALLENGES[task.key]);
  // Master's three-part steps draw their cryptics from these (Wiki: "three cryptic clues in one step").
  loaded.parts = loaded.steps.filter(step => isPart(loaded, step) && partRollable(step));
  loaded.hotcold = loaded.steps.filter(step => step.family === "hotcold");
  loaded.rollable = loaded.steps.filter(step => rollable(loaded, step));
  // A kill step has no tile: the league rule reads where its NPCs spawn (LeagueAreas stepOpen).
  for (const step of loaded.steps) if (step.target === "kill") step.sites = spawnSites(step.npcIds);
  return loaded;
}

/** The world-spawn tiles (npc-spawns.json) of any of `npcIds`. */
function spawnSites(npcIds) {
  const ids = new Set(npcIds);
  return NPC_SPAWNS.filter(entry => ids.has(entry.id ?? core.NpcIdentifiers[entry.key])).map(entry => ({ x: entry.x, y: entry.y }));
}

let spawned = null;
/** NPC ids with a static or plugin-backed world spawn. */
function worldSpawned() {
  spawned ??= new Set([
    ...NPC_SPAWNS.map(entry => entry.id ?? core.NpcIdentifiers[entry.key]),
    // These are spawned by their actual game content: a mangled-bone pyre, The Heart of Darkness,
    // and the Shellbane Gryphon cave. They are not ordinary npc-spawns.json entries.
    core.NpcIdentifiers.FEROCIOUS_BARBARIAN_SPIRIT,
    core.NpcIdentifiers.FROST_NAGUA_3,
    core.NpcIdentifiers.SHELLBANE_GRYPHON,
  ].filter(Number.isInteger));
  return spawned;
}

/**
 * Steps this server can finish: a kill step needs one of its NPCs to be spawned by world data or
 * an implemented game feature, and Sherlock needs a task the server can detect.
 */
function rollable(catalogue, step) {
  if (step.target === "kill") return step.npcIds.some(id => worldSpawned().has(id));
  if (step.skill) return step.skill.itemId != null && catalogue.supportedTasks.length > 0;
  // "Combine the torn clue scroll parts." is master's three-part step.
  if (isThreePart(catalogue, step)) return catalogue.parts.length >= 3;
  // A master skill challenge is its own step: only tasks the server can detect.
  if (step.family === "skillchallenge") return Boolean(SKILL_CHALLENGES[step.key]);
  // Hot/cold targets are reached through Jorral, never rolled themselves.
  if (step.family === "hotcold") return false;
  if (catalogue.oneItem && step.family === "cryptic") return Boolean(step.falo) || MASTER_PARTS.hotColdStarters.includes(step.key);
  return true;
}

/** Master's targetless skill-challenge row is the step that holds three cryptic parts. */
function isThreePart(catalogue, step) {
  return catalogue.oneItem && step.family === "skillchallenge" && step.target === "none";
}

/**
 * The Wiki's seven kinds of master step ("Treasure Trails/Full guide/Master"): anagram, coordinate, emote,
 * Sherlock's skill challenge, Falo the Bard, hot/cold (which starts at Jorral) and the three-part cryptic.
 */
function kindOf(catalogue, step) {
  if (step.falo) return "falo";
  if (isThreePart(catalogue, step)) return "cryptic";
  if (MASTER_PARTS.hotColdStarters.includes(step.key)) return "hotcold";
  return step.family;
}

/**
 * The next step, among those the player may be given. A `kindFirst` tier rolls the kind and then one of its
 * steps; the others roll all their steps alike, which is ours: their live weights aren't published.
 */
function rollStep(tier, player, random) {
  const catalogue = data(tier);
  const steps = League.openSteps(player, catalogue.rollable);
  if (!tier.kindFirst) return pick(steps, random);
  const kind = pick([...new Set(steps.map(step => kindOf(catalogue, step)))], random);
  return pick(steps.filter(step => kindOf(catalogue, step) === kind), random);
}

/** Every master cryptic but Falo's, Jorral's and Watson's is a part of a three-part step. */
function isPart(catalogue, step) {
  return catalogue.oneItem && step.family === "cryptic" && !step.falo && !MASTER_PARTS.hotColdStarters.includes(step.key);
}

/** A part this server can finish: not one master-parts.json leaves out, and an NPC that is spawned. */
function partRollable(step) {
  if (MASTER_PARTS.unrolled[step.key]) return false;
  return step.target !== "npc" || step.npcIds.some(id => worldSpawned().has(id));
}

/**
 * Whether `player` may be given a part. A part whose master-parts.json condition names a
 * `requirementEvent` (Viggora: Curse of the Empty Lord up to him) asks its content, which sets
 * `ready`; with no player to ask, it is left out.
 */
function partOffered(player, step) {
  const event = MASTER_PARTS.conditions[step.key]?.requirementEvent;
  if (!event) return true;
  if (!player) return false;
  const request = { player, npc: null, ready: false, here: false };
  api?.emitCustomEvent?.(event, request);
  return request.ready === true;
}

/** A new step's own state: a three-part step draws its three parts, from those the player may get. */
function stepState(tier, step, random = Math.random, player = null) {
  if (!isThreePart(data(tier), step)) return {};
  // Parts the player's unlocked areas allow come first; with fewer than three, every offered part is kept.
  const offered = data(tier).parts.filter(part => partOffered(player, part));
  const unlocked = League.unlockedAreas(player);
  const allowed = offered.filter(part => League.stepOpen(player, part, unlocked));
  const pool = allowed.length >= 3 ? allowed : offered, parts = [];
  while (parts.length < 3) parts.push(pool.splice(Math.floor(random() * pool.length), 1)[0].row);
  return { parts, found: [false, false, false] };
}

function tierOfItem(id) {
  return TIERS.find(tier => data(tier).byItem.has(id)) ?? null;
}

function trailLength(tier, random = Math.random, player = null) {
  const [minimum, maximum] = tier.length;
  const length = minimum + Math.floor(random() * (maximum - minimum + 1));
  if (!player) return length;
  // Content may set a new trail's length within its tier's ("treasure-trails:trail-length", a league relic's shortest trails).
  const request = { player, tier: tier.name, length, minimum, maximum };
  api?.emitCustomEvent?.("treasure-trails:trail-length", request);
  return Number.isInteger(request.length) ? Math.max(minimum, Math.min(maximum, request.length)) : length;
}

/**
 * "treasure-trails:requirement-waived" { player, kind, waived }: content may lift a step's item
 * requirement (a league relic): `kind` is "emote" (what to wear), "falo" (the item to show) or
 * "charlie" (the item to bring).
 */
function requirementWaived(player, kind, itemId = null) {
  const request = { player, kind, itemId, waived: false };
  api?.emitCustomEvent?.("treasure-trails:requirement-waived", request);
  return request.waived === true;
}

function validState(tier, item, state) {
  // The meta's row is the step; on master's one clue scroll it is the only way to know it.
  const step = data(tier).byRow.get(state?.row);
  const [minimum, maximum] = tier.length;
  return state?.version === 1 && step && step.itemId === item.getId() && typeof state.token === "string" &&
    Number.isInteger(state.length) && state.length >= minimum && state.length <= maximum &&
    Number.isInteger(state.completed) && state.completed >= 0 && state.completed < state.length;
}

/** The step item for `state`, carrying it; every step of a trail is a different cache item. */
function stepItem(tier, step, state) {
  return new core.Item(step.itemId, 1).setMetaValue(metaKey(tier), { ...state, row: step.row });
}

function stateOf(player, slot, random = Math.random) {
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  const tier = item && tierOfItem(item.getId());
  if (!tier) return null;
  const current = item.getMetaValue(metaKey(tier));
  if (isExtra(tier, item.getId()))
    return trails(player).find(trail => trail.state.token === current?.token && trail.state.revision === current?.revision) ?? null;
  if (validState(tier, item, current)) {
    const kept = { tier, item, slot, state: current, step: data(tier).byRow.get(current.row) };
    if (!player || League.stepOpen(player, kept.step)) return kept;
    // A step in an area the player has since lost is rolled again; the progress is kept.
    const { state, step } = rerollLocked(tier, current, random, player);
    const replacement = stepItem(tier, step, state);
    inventory.setItem(slot, replacement);
    inventory.refreshItems();
    return { tier, item: replacement, slot, state, step };
  }
  // A clue without a trail (a drop, box or vessel) starts one on a random step of its tier.
  const step = rollStep(tier, player, random);
  const state = { version: 1, token: randomUUID(), revision: 0, completed: 0, length: trailLength(tier, random, player), row: step.row, ...stepState(tier, step, random, player) };
  const replacement = stepItem(tier, step, state);
  inventory.setItem(slot, replacement);
  inventory.refreshItems();
  Tiers.trailStarted(api, player, tier.name);
  return { tier, item: replacement, slot, state, step };
}

function trailIn(item, slot) {
  const tier = item && item.getAmount() > 0 ? tierOfItem(item.getId()) : null;
  const state = tier ? item.getMetaValue(metaKey(tier)) : null;
  return tier && validState(tier, item, state) && data(tier).byItem.get(item.getId()).itemId === item.getId()
    ? [{ tier, item, slot, state, step: data(tier).byRow.get(state.row) }] : [];
}

function trails(player) {
  return player.getInventory().getItems().flatMap(trailIn);
}

function startedTrails(player) {
  // Interactions that need a held clue start the trail of any fresh scroll first.
  player.getInventory().getItems().forEach((item, slot) => { if (item && tierOfItem(item.getId())) stateOf(player, slot); });
  return trails(player);
}

function stillHeld(player, snapshot) {
  return trails(player).find(trail => trail.state.token === snapshot.state.token && trail.state.revision === snapshot.state.revision);
}

/** A challenge scroll, puzzle box or Sherlock's scroll: carried beside its clue, never a clue itself. */
function isExtra(tier, id) {
  const step = data(tier).byItem.get(id);
  return [step.challenge?.itemId, ...(step.puzzle?.itemIds ?? []), step.light?.itemId, step.skill?.itemId].includes(id);
}

function clicked(event) {
  const item = event.player.getInventory().getItems()[event.slot];
  return item && item.getAmount() > 0 && tierOfItem(item.getId()) && (!event.item || item === event.item) ? item : null;
}

function clueText(step) {
  if (step.family === "music") {
    const where = step.description.replace(/\.$/, "").replace(/^\w/, letter => letter.toLowerCase());
    const npc = core.CacheDefinitions.getNpc(step.npcIds[0])?.name ?? "";
    return `The clue reveals who to speak to:<br><br>I'd like to hear some music.<br>Come and see me ${where}, and play:<br>${step.track}<br>Thanks,<br>${npc}`;
  }
  if (step.family === "anagram") return `This anagram reveals<br>who to speak to next:<br><br>${step.text}`;
  if (step.family === "cipher") return `The cipher reveals who to speak to:<br><br>${step.text}`;
  if (step.family === "fairyring") return `The cryptic reveals where to dig:<br><br>${step.text}`;
  return step.text;
}

function auxiliarySlot(player, trail, kind) {
  const ids = trail.step[kind]?.itemIds ?? [trail.step[kind]?.itemId];
  return player.getInventory().getItems().findIndex(item => item && ids.includes(item.getId()) &&
    item.getMetaValue(metaKey(trail.tier))?.token === trail.state.token &&
    item.getMetaValue(metaKey(trail.tier))?.revision === trail.state.revision);
}
function challengeSlot(player, trail) { return auxiliarySlot(player, trail, "challenge"); }
function puzzleSlot(player, trail) { return auxiliarySlot(player, trail, "puzzle"); }
function lightSlot(player, trail) { return auxiliarySlot(player, trail, "light"); }
/** The step's puzzle or light box, whichever the NPC handed over. */
function boxSlot(player, trail) { return Math.max(puzzleSlot(player, trail), lightSlot(player, trail)); }
function holdsChallenge(player, trail) { return challengeSlot(player, trail) >= 0; }

function read(event) {
  if (!clicked(event)) return false;
  const sender = event.player.getPacketSender();
  const item = event.player.getInventory().getItems()[event.slot];
  const tier = tierOfItem(item.getId());
  const step = data(tier).byItem.get(item.getId());
  if ([step.challenge?.itemId, step.skill?.itemId].includes(item.getId())) {
    // A shared scroll (elite) stands for many rows: its own trail says which question or task.
    const meta = item.getMetaValue(metaKey(tier));
    const trail = trails(event.player).find(entry => entry.state.token === meta?.token);
    const own = trail?.step ?? step;
    const onScroll = own.challenge?.onScroll && item.getId() === own.challenge.itemId;
    if (onScroll && meta?.solved) { Dialogue.mesbox(event.player, Dialogue.ALREADY_SOLVED); return true; }
    const text = item.getId() === own.skill?.itemId ? data(tier).tasks.get(meta?.task)?.text : own.challenge?.question;
    const group = data(tier).textInterface;
    sender.sendInterface(group);
    sender.sendString(text ?? "", (group << 16) | 2);
    if (onScroll && trail && challengeSlot(event.player, trail) === event.slot) answerOnScroll(event.player, trail);
    return true;
  }
  const trail = stateOf(event.player, event.slot);
  event.player.setAttribute(LAST_READ_ATTRIBUTE, { tier: trail.tier.name, token: trail.state.token });
  if (trail.step.family === "map" && trail.step.interfaceId != null) {
    sender.sendInterface(trail.step.interfaceId);
    return true;
  }
  const group = data(trail.tier).textInterface;
  sender.sendInterface(group);
  sender.sendString(Array.isArray(trail.state.parts) ? partsText(trail) : isMasterTask(trail) ? masterTaskText(trail) :
    clueText(trail.step), (group << 16) | 2);
  return true;
}

/** A master clue that is one of Sherlock's tasks (elite carries its task on a scroll of its own). */
function isMasterTask(trail) {
  return trail.step.family === "skillchallenge" && !isThreePart(data(trail.tier), trail.step);
}

/** Its task shows once Sherlock has set it, struck through once done (rsprox 1034 ticks 1404, 1422, 1806; 1035 ticks 363, 381, 486). */
function masterTaskText({ step, state }) {
  if (state.taskDone === true) return `<str>${step.text}</str>`;
  return state.assigned === true ? step.text : SHOW_SHERLOCK;
}

/** A three-part step reads its three cryptics, each struck through once found (live captures). */
function partsText(trail) {
  return trail.state.parts.map((row, index) => {
    const text = data(trail.tier).byRow.get(row)?.text ?? "";
    return trail.state.found?.[index] ? `<str>${text}</str>` : text;
  }).join("<br><br>");
}

/**
 * rsprox captures (1057 and 21 more across every tier): "You have completed N steps on this <tier>
 * clue scroll." An elite challenge scroll's Check steps counts its clue's steps (1057 ticks 874, 3556).
 */
function checkSteps(event) {
  const item = clicked(event);
  if (!item) return false;
  const tier = tierOfItem(item.getId());
  // A challenge scroll counts its clue's steps; without its clue, the copy it was handed with.
  const completed = stateOf(event.player, event.slot)?.state.completed ?? item.getMetaValue(metaKey(tier))?.completed ?? 0;
  event.player.sendMessage(Tiers.stepsLine(completed, tier.name));
  return true;
}

/** Sherlock's scroll: whether its task is done (rsprox 1057 ticks 876 and 3446). */
function checkCompletion(event) {
  const item = clicked(event);
  if (!item) return false;
  const done = item.getMetaValue(metaKey(tierOfItem(item.getId())))?.taskDone === true;
  event.player.sendMessage(done ? "You have completed this challenge scroll." : "You are yet to complete this challenge scroll.");
  return true;
}

function dismissUri(player) {
  const active = uris.get(player);
  if (active) api.removeNpc(active.npc);
  uris.delete(player);
}

/** A step the player may no longer be given, rolled again: the same trail, its progress kept, its step's own progress reset. */
function rerollLocked(tier, current, random, player) {
  const { defeated, solved, image, assigned, taskDone, song, hotcold, previous, parts, found, ...carried } = current;
  const step = rollStep(tier, player, random);
  return { step, state: { ...carried, revision: current.revision + 1, row: step.row, ...stepState(tier, step, random, player) } };
}

/** What a finished step leaves: the next step's clue, or the casket after the last. */
function nextItem(trail, random = Math.random, player = null) {
  const completed = trail.state.completed + 1;
  if (completed >= trail.state.length) return { casket: true, item: new core.Item(data(trail.tier).casket, 1) };
  // A step's own progress (a fight, a puzzle, master's done task, Falo's song, a hot/cold target
  // and a three-part step's parts) ends with it.
  const { defeated, solved, image, assigned, taskDone, song, hotcold, previous, parts, found, ...carried } = trail.state;
  const step = rollStep(trail.tier, player, random);
  return { casket: false, item: stepItem(trail.tier, step, { ...carried, completed, revision: trail.state.revision + 1, ...stepState(trail.tier, step, random, player) }) };
}

/** `said` overrides the hand-over message, as the giving NPC's transcript words it: { clue, casket }. */
function advance(player, snapshot, random = Math.random, said = {}, show = true, removeUri = true) {
  const trail = stillHeld(player, snapshot);
  if (!trail) return false;
  const inventory = player.getInventory();
  const finalReward = trail.state.completed + 1 >= trail.state.length ? nextItem(trail, random, player) : null;
  const mergeCasket = finalReward && inventory.getItems().some(item => item && item.getId() === finalReward.item.getId() && item.getAmount() > 0);
  if (mergeCasket) {
    // Reserve this clue's slot while checking and crediting through the shared stack-aware API.
    // No refresh/callback can observe the temporary vacancy; refusal restores the exact clue.
    const clue = inventory.getItems()[trail.slot];
    let credited = false;
    inventory.setItem(trail.slot, new core.Item(-1, 0));
    try {
      if (inventory.getAddableAmount(finalReward.item) >= finalReward.item.getAmount()) {
        inventory.add(finalReward.item, false);
        credited = true;
      }
    } finally {
      if (!credited) inventory.setItem(trail.slot, clue);
    }
    if (!credited) { inventory.full(finalReward.item.getId()); return false; }
  }
  if (removeUri) dismissUri(player);
  dismissEncounter(player);
  for (const kind of ["challenge", "puzzle", "light", "skill"]) {
    const slot = auxiliarySlot(player, trail, kind);
    if (slot >= 0) inventory.setItem(slot, new core.Item(-1, 0));
  }
  const { casket, item: received } = finalReward ?? nextItem(trail, random, player);
  // Live captures: "You've found a new clue!" and "You've obtained a casket!", in a message box.
  // A dig passes its tier's own line (`digClueMessage`).
  const words = casket ? said.casket ?? "You've obtained a casket!" : said.clue ?? "You've found a new clue!";
  // The exact slot matters when scrolls of several tiers are carried.
  if (!mergeCasket) inventory.setItem(trail.slot, received);
  inventory.refreshItems();
  if (show) Dialogue.itemBox(player, received.getId(), words);
  Tiers.stepDone(api, player, trail.tier.name, trail.state.completed + 1, casket);
  return true;
}

function dialogue(player, npcId, lines, onEnd) {
  const chain = new core.DialogueChainBuilder();
  lines.forEach((text, index) => chain.add(new core.NpcDialogue(index, npcId, text)));
  if (onEnd) chain.add(new core.ActionDialogue(lines.length, { execute: onEnd }));
  chain.add(new core.EndDialogue(lines.length + 1));
  player.getDialogueManager().startDialogues(chain);
}

function isUri(npcId) {
  return TIERS.some(tier => data(tier).uri === npcId);
}

function talk(event) {
  if (event.handled) return;
  const { player, npcId, npc } = event;
  const definition = event.definition ?? npc.getCurrentDefinition?.(player);
  if (definition?.getActions?.()[event.clickType - 1] !== "Talk-to") return;
  if (isUri(npcId)) {
    const active = uris.get(player);
    if (!active || active.npc !== npc) return;
    const trail = stillHeld(player, active.trail);
    if (!trail) { dismissUri(player); return; }
    event.handled = true;
    meetUri(player, npc, npcId, trail);
    return;
  }
  // Sherlock's skill challenges, Falo and Jorral (hot/cold) have their own units.
  const trail = startedTrails(player).find(entry => ["anagram", "cryptic", "cipher", "music"].includes(entry.step.family) &&
    entry.step.target === "npc" && !entry.step.skill && !entry.step.falo && !MASTER_PARTS.hotColdStarters.includes(entry.step.key) &&
    entry.step.npcIds.includes(npcId));
  if (!trail) return;
  event.handled = true;
  if (trail.step.family === "music") { hearSong(player, npcId, trail); return; }
  if (trail.step.puzzle?.itemId != null || trail.step.light?.itemId != null) {
    if (boxSlot(player, trail) >= 0) puzzleAgain(player, npc, npcId, trail);
    else handOutPuzzle(player, npc, npcId, trail);
    return;
  }
  if (trail.step.challenge?.itemId != null) { question(player, npc, npcId, trail); return; }
  const steps = Dialogue.firstTalkTranscript(player, npc, npcId, trail.tier.name);
  let said = Dialogue.lines(steps, Math.random, npcName(npcId));
  if (!said.length) said = Dialogue.rewardSpeech(steps, trail.state.completed + 1 >= trail.state.length);
  // The talk began beside the NPC; a wandering NPC (Elder Torgan) may step away during it.
  Dialogue.play(player, npcId, said.length ? said : [{ npc: "Well done, you've found me!" }], () => advance(player, trail, Math.random,
    { clue: Dialogue.message(steps) ?? `${npcName(npcId)} has given you another clue scroll!`, casket: Dialogue.message(steps, true) ?? "You've obtained a casket!" }));
}

/** Uri (Wiki transcript): wrong attire or a missing emote gets his refusal; otherwise a random phrase. */
function meetUri(player, npc, npcId, trail) {
  const active = uris.get(player);
  const ready = emoteReady(player, trail.step) && active.done >= trail.step.emotes.length;
  if (!ready) {
    const refusal = Dialogue.lines(Dialogue.transcript(player, npc, npcId, URI_REFUSAL), Math.random, npcName(npcId));
    Dialogue.play(player, npcId, refusal.length ? refusal : [{ npc: "I do not believe we have any business, Comrade." }]);
    return;
  }
  const steps = Dialogue.transcript(player, npc, npcId, URI_STANDARD);
  const said = steps ? Dialogue.lines(steps, Math.random, npcName(npcId)) : [];
  // The standard variant is a random phrase, then the player's "What?" and the hand-over.
  const what = steps?.find(step => typeof step.player === "string");
  const casket = trail.state.completed + 1 >= trail.state.length;
  const words = (!casket && trail.tier.uriClueMessage) || Dialogue.message(steps, casket) || (casket ? "You've obtained a casket!" : "You have been given a new clue!");
  if (!advance(player, trail, Math.random, {}, false, false)) return;
  const received = casket ? data(trail.tier).casket : trail.tier.uriClueDisplay ? core.CacheDefinitions.getObjId(trail.tier.uriClueDisplay) : player.getInventory().getItems()[trail.slot].getId();
  Dialogue.play(player, npcId, what ? [...said, { player: what.player }] : said,
    () => {
      if (uris.get(player)?.npc === npc) dismissUri(player);
      Dialogue.itemBox(player, received, words);
    });
}

function npcName(npcId) {
  return core.CacheDefinitions.getNpc(npcId)?.name ?? "";
}

/**
 * The words of a question for an NPC whose own aren't written down: the ones most transcripts of the tier share. The
 * recordings of Captain Tobias and Charlie the Tramp have medium's "I have a question for you." and "Correct!".
 */
const QUESTION_WORDS = {
  medium: { first: [{ npc: "I have a question for you." }], right: "Correct!", wrong: "No, try again." },
  hard: { first: [{ npc: "Ah! Here you go!" }, { player: "What?" }, { npc: "I need you to answer this for me." }],
    right: "Spot on!", wrong: "How can that be? Go check again!" },
};

/** The step's challenge scroll: handed out, then its answer asked for. */
function question(player, npc, npcId, trail) {
  if (trail.step.challenge.onScroll) scrollChallenge(player, npc, npcId, trail);
  else if (holdsChallenge(player, trail)) askAnswer(player, npc, npcId, trail);
  else handOutChallenge(player, npc, npcId, trail);
}

/** The challenge is carried alongside its clue; it does not count as another trail step. */
function handOutChallenge(player, npc, npcId, trail) {
  const steps = Dialogue.firstTalkTranscript(player, npc, npcId, trail.tier.name);
  const said = Dialogue.lines(steps, Math.random, npcName(npcId));
  Dialogue.play(player, npcId, said.length ? said : QUESTION_WORDS[trail.tier.name].first, () => {
    const scroll = giveChallenge(player, trail);
    if (scroll) Dialogue.itemBox(player, scroll.getId(), Dialogue.message(steps) ?? `${npcName(npcId)} has given you a challenge scroll!`);
  });
}

/** Puts the challenge scroll beside its clue; null when it is held already or there is no room. */
function giveChallenge(player, trail) {
  const current = stillHeld(player, trail);
  // The talk began beside the NPC; a wandering NPC (the flax keeper) may have stepped away since.
  if (!current || holdsChallenge(player, current)) return null;
  const inventory = player.getInventory();
  const slot = inventory.getItems().findIndex(item => !item || item.getAmount() <= 0);
  if (slot < 0) { player.sendMessage("You need a free inventory space to receive a challenge scroll."); return null; }
  const scroll = new core.Item(current.step.challenge.itemId, 1).setMetaValue(metaKey(current.tier), { ...current.state });
  inventory.setItem(slot, scroll);
  inventory.refreshItems();
  return scroll;
}

/**
 * Elite (rsprox 571 ticks 2062-2069, 91, 1768, 1862): the scroll comes with the NPC's line and no item box, is
 * answered by reading it, and brings the next clue once the player talks to the NPC again.
 */
function scrollChallenge(player, npc, npcId, trail) {
  const scroll = player.getInventory().getItems()[challengeSlot(player, trail)];
  if (scroll?.getMetaValue(metaKey(trail.tier))?.solved !== true) {
    if (!scroll && !giveChallenge(player, trail)) return;
    const [asked] = Dialogue.speech(Dialogue.firstTalkTranscript(player, npc, npcId, trail.tier.name));
    Dialogue.play(player, npcId, [asked ?? { npc: "Answer this, please." }]);
    return;
  }
  const said = Dialogue.speech(Dialogue.answeredTranscript(player, npc, npcId));
  Dialogue.play(player, npcId, said.length ? said : [{ npc: "Well done." }], () => {
    const latest = stillHeld(player, trail);
    const held = latest && player.getInventory().getItems()[challengeSlot(player, latest)];
    if (held?.getMetaValue(metaKey(latest.tier))?.solved !== true) return;
    advance(player, latest, Math.random, { clue: "You've been given a new clue!" });
  });
}

/** Asks for the answer over the open scroll. A wrong one costs nothing (Wiki): it is asked again. */
function answerOnScroll(player, trail) {
  player.setEnteredAmountAction({ acceptsZero: true, execute: amount => {
    const current = stillHeld(player, trail);
    const scroll = current && player.getInventory().getItems()[challengeSlot(player, current)];
    if (!scroll) return;
    if (!isAnswer(player, current.step.challenge, amount)) { answerOnScroll(player, current); return; }
    scroll.setMetaValue(metaKey(current.tier), { ...scroll.getMetaValue(metaKey(current.tier)), solved: true });
    player.getInventory().refreshItems();
    player.getPacketSender().sendInterfaceRemoval();
    Dialogue.mesbox(player, Dialogue.SOLVED);
  } });
  player.getPacketSender().sendEnterAmountPrompt("Please answer the question:");
}

/** Whether `amount` answers the question. The zoo gains an animal with Eagles' Peak (Wiki, challenge scroll guide: 51, not 50). */
function isAnswer(player, challenge, amount) {
  let answer = challenge.answer;
  if (challenge.laterAnswer != null) {
    const quest = { player, key: "eagles_peak", complete: null };
    api.emitCustomEvent("quest:is-complete", quest);
    if (quest.complete === true) answer = challenge.laterAnswer;
  }
  return Number(amount) === Number(answer);
}

/**
 * A puzzle box remains linked to the held clue, like its question challenge. Master's NPCs hand
 * over a puzzle or a light box (the cache's "puzzle_or_light"); the Wiki doesn't say how one is
 * chosen, so it is even. Each master image has its own box item, and each hard box its own image. A hard box comes with the NPC's last
 * line and master's with the item box after it (every handover in the rsprox recordings).
 */
function handOutPuzzle(player, npc, npcId, trail, random = Math.random) {
  const steps = Dialogue.transcript(player, npc, npcId, `treasure-trails-${trail.tier.name}`);
  const give = () => {
    const current = stillHeld(player, trail);
    if (!current || boxSlot(player, current) >= 0) return null;
    const inventory = player.getInventory(), slot = inventory.getItems().findIndex(item => !item || item.getAmount() <= 0);
    const light = current.step.light?.itemId != null && (current.step.puzzle?.itemId == null || random() < 0.5);
    const kind = light ? "light box" : "puzzle box";
    if (slot < 0) return () => player.sendMessage(`You need a free inventory space to receive a ${kind}.`);
    let box;
    if (light) box = new core.Item(current.step.light.itemId, 1).setMetaValue(metaKey(current.tier), { ...current.state, solved: false });
    else {
      const image = current.step.puzzle.image ?? pick(current.tier.puzzleImages, random);
      const itemId = current.tier.puzzleBoxes ? core.CacheDefinitions.getObjId(current.tier.puzzleBoxes[image]) : current.step.puzzle.itemId;
      box = new core.Item(itemId, 1).setMetaValue(metaKey(current.tier), { ...current.state, image, solved: false });
    }
    inventory.setItem(slot, box);
    player.getInventory().refreshItems();
    // Master's NPCs (live captures): "Wingstone hands you a light puzzle box." or "… a puzzlebox!", with the box shown.
    const words = current.step.light ? `${npcName(npcId)} hands you a ${light ? "light puzzle box." : "puzzlebox!"}` :
      Dialogue.message(steps) ?? `${npcName(npcId)} has given you a ${kind}!`;
    return () => Dialogue.itemBox(player, box.getId(), words);
  };
  const spoken = Dialogue.speech(steps);
  if (trail.step.light) { Dialogue.play(player, npcId, spoken, () => give()?.()); return; }
  const last = spoken.splice(-1);
  Dialogue.play(player, npcId, spoken, () => {
    const show = give();
    Dialogue.play(player, npcId, last, () => show?.());
  });
}

/** With the box solved the NPC gives the next clue; unsolved, it asks again. */
function puzzleAgain(player, npc, npcId, trail) {
  const box = player.getInventory().getItems()[boxSlot(player, trail)];
  const solved = box?.getMetaValue(metaKey(trail.tier))?.solved === true;
  const steps = Dialogue.puzzleTranscript(player, npc, npcId, trail.tier.name, solved);
  const said = Dialogue.lines(steps);
  if (!solved) {
    Dialogue.play(player, npcId, said.length ? said : [{ npc: "Sorry but you haven't solved the puzzle yet." }]);
    return;
  }
  Dialogue.play(player, npcId, said, () => {
    const latest = stillHeld(player, trail);
    if (!latest) return;
    const box = player.getInventory().getItems()[boxSlot(player, latest)];
    if (box?.getMetaValue(metaKey(latest.tier))?.solved !== true) return;
    const casket = latest.state.completed + 1 >= latest.state.length;
    const words = Dialogue.message(steps, casket);
    advance(player, latest, Math.random, casket ? { casket: words ?? "You've obtained a casket!" } :
      { clue: words ?? `${npcName(npcId)} has given you another clue scroll!` });
  });
}

/** Talking again asks for the answer; a wrong one costs nothing (Wiki "Challenge scroll"). */
function askAnswer(player, npc, npcId, trail) {
  const steps = Dialogue.againTranscript(player, npc, npcId, trail.tier.name);
  const prompt = Dialogue.lines(steps, Math.random, npcName(npcId));
  const ask = prompt.find(line => line.npc)?.npc ?? "Please enter the answer to the question.";
  Dialogue.play(player, npcId, prompt.length ? prompt : [{ npc: ask }], () => {
    // Charlie the Tramp's answer is 0.
    player.setEnteredAmountAction({ acceptsZero: true, execute: amount => answered(player, npc, npcId, trail, steps, amount) });
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  });
}

function answered(player, npc, npcId, trail, steps, amount) {
  const current = stillHeld(player, trail);
  if (!current || !holdsChallenge(player, current)) return;
  if (!isAnswer(player, current.step.challenge, amount)) {
    const wrong = Dialogue.lines(Dialogue.wrongBranch(steps), Math.random, npcName(npcId));
    Dialogue.play(player, npcId, wrong.length ? wrong : [{ npc: QUESTION_WORDS[current.tier.name].wrong }]);
    return;
  }
  const correct = Dialogue.correctBranch(steps);
  const said = Dialogue.lines(correct, Math.random, npcName(npcId));
  Dialogue.play(player, npcId, said.length ? said : [{ npc: QUESTION_WORDS[current.tier.name].right }], () => {
    const latest = stillHeld(player, current);
    if (!latest || !holdsChallenge(player, latest)) return;
    const casket = latest.state.completed + 1 >= latest.state.length;
    const words = Dialogue.message(correct, casket);
    advance(player, latest, Math.random, casket ? { casket: words ?? "You've obtained a casket!" } :
      { clue: words ?? `${npcName(npcId)} has given you another clue scroll!` });
  });
}

/**
 * The ids `objectId` may stand for: itself and, for drawers LocTeleports opens and closes for
 * everyone, its other state. The clue rows list only the closed drawers, which another player
 * may have left open. Only the open drawers' Search counts; their Close still closes them.
 */
function locStates(objectId, clickType) {
  const request = { objectId, clickType, states: [objectId] };
  api?.emitCustomEvent?.("loc-swaps:states", request);
  return request.states;
}

/** Cache clue targets can name an interior tile, not the loc's south-west origin.
 * Use the clicked object's real footprint (including rotation), never a nearby radius. */
function searchTargetAt(event, target) {
  if (distance(event.location, target) === 0) return true;
  return event.object?.footprintDistance?.(new core.Location(target.x, target.y, target.z)) === 0;
}

/** Map clues identify a container at a tile, but some helper rows name an older
 * cache variant. Match its container name only for maps, after the exact footprint
 * check, while cryptic/key clues retain their explicit loc/state requirements.
 * The packet listener lower-cases the option ("search"), so compare without case. */
function searchLocMatches(event, step, states) {
  if (states.some(id => step.locIds.includes(id))) return true;
  if (step.family !== "map" || step.target !== "loc" || String(event.option).toLowerCase() !== "search") return false;
  const name = core.CacheDefinitions.getObject(event.objectId)?.name;
  return !!name && step.locIds.some(id => core.CacheDefinitions.getObject(id)?.name === name);
}

/** The NPC whose head and transcript a loc that asks a question speaks with. */
function locSpeaker(player, step) {
  const { npc, after } = LOC_SPEAKERS[step.key];
  const quest = { player, key: after?.quest, complete: null };
  if (after) api.emitCustomEvent("quest:is-complete", quest);
  return core.CacheDefinitions.getNpcId(quest.complete === true ? after.npc : npc);
}

function search(event) {
  if (event.handled) return;
  const { player, objectId } = event;
  const here = !event.location ? [] : startedTrails(player).filter(entry => ["loc", "key"].includes(entry.step.target) && searchTargetAt(event, entry.step.location));
  if (!here.length) return;
  const states = locStates(objectId, event.clickType);
  const trail = here.find(entry => searchLocMatches(event, entry.step, states));
  if (!trail) return;
  const inventory = player.getInventory();
  if (trail.step.challenge?.itemId != null) {
    // The spirit tree's Travel and Last-destination are not talk.
    if (String(event.option).toLowerCase() !== "talk-to") return;
    event.handled = true;
    question(player, null, locSpeaker(player, trail.step), trail);
    return;
  }
  event.handled = true;
  // The exact locked-note wording is not in the cache; its helper supplies the key's source.
  if (trail.step.target === "key" && !inventory.getItems().some(item => item && item.getId() === trail.step.keyItem)) {
    player.sendMessage(`It is locked. ${trail.step.description}`);
    return;
  }
  if (trail.step.target === "key") inventory.delete(trail.step.keyItem, 1);
  advance(player, trail);
}

/** Killing one of a keyed step's NPCs drops its key while the player has none (Wiki cryptic clues). */
function keyDrop({ player, npcId, drops }) {
  if (!player || !Array.isArray(drops)) return;
  const trail = trails(player).find(entry => entry.step.target === "key" && entry.step.npcIds.includes(npcId));
  if (!trail || player.getInventory().getItems().some(item => item && item.getId() === trail.step.keyItem)) return;
  drops.push({ itemId: trail.step.keyItem, amount: 1 });
}

/**
 * A kill step's NPC drops the next clue, or the casket, for its killer (Wiki cryptic clues:
 * "pick up the clue or casket that it drops"). The clue in hand goes, so the drop is never a
 * second clue of the tier; the drop keeps the trail's meta.
 */
function killDrop({ killer, npc, npcId }) {
  const trail = killer && trails(killer).find(entry => entry.step.target === "kill" && entry.step.npcIds.includes(npcId));
  if (!trail) return;
  const next = nextItem(trail, Math.random, killer);
  killer.getInventory().deleteAtSlot(trail.slot, 1);
  core.ItemOnGroundManager.registerLocation(killer, next.item, npc.getLocation().clone(), npc.getPrivateArea() && killer.getPrivateArea());
  // As live captures show it.
  killer.sendMessage("<col=ff0000>You spot a new clue falling to the floor.</col>");
}

function dig(event) {
  const { player } = event;
  if (!isDig(core, event, itemId => player.getInventory().getItems().some(item => item && item.getId() === itemId))) return;
  const trail = startedTrails(player).find(entry => ["map", "cryptic", "coordinate", "fairyring"].includes(entry.step.family) &&
    entry.step.target === "coord" && distance(location(player), entry.step.location) === 0);
  if (!trail) return;
  event.allow = false;
  playDig(core, event);
  // Wiki coordinates guide: the dig summons the step's wizard, who must be beaten before digging again.
  if (trail.step.encounter && trail.state.defeated !== true) {
    if (!encounterOn(player, trail)) summon(player, trail);
    return;
  }
  advance(player, trail, Math.random, { clue: trail.tier.digClueMessage });
}

const alive = npc => (typeof npc.isRegistered !== "function" || npc.isRegistered()) && npc.getHitpoints() > 0;

function liveEncounter(player, trail) {
  const active = encounters.get(player);
  return active && active.token === trail.state.token && active.npcs.some(alive) ? active : null;
}

// Out of hitpoints but still in the world: the kill counts once its death ends (encounterDied).
const dying = npc => (typeof npc.isRegistered !== "function" || npc.isRegistered()) && npc.getHitpoints() <= 0;

/** A fight a new dig or emote leaves alone: one of it dying, or alive, and for a Brassican Mage still after the player (ours). */
function encounterOn(player, trail) {
  const active = encounters.get(player);
  if (!active || active.token !== trail.state.token) return null;
  return active.npcs.some(npc => dying(npc) || alive(npc) && (!active.mage || Mage.fights(npc, player))) ? active : null;
}

function freeTiles(player) {
  const origin = player.getLocation();
  const region = api.getRegionManager();
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => new core.Location(origin.getX() + dx, origin.getY() + dy, origin.getZ()))
    .filter(tile => !region.blocked(tile, player.getPrivateArea?.()) && region.canMovestart(origin, tile, 1, 1, player.getPrivateArea?.()));
}

function freeTile(player) {
  return freeTiles(player)[0];
}

/**
 * Spawns the step's fight for the player alone and sets it on them: every NPC the cache's
 * encounter lists, so master's three Ancient Wizards come together (Wiki "a three-on-one fight").
 */
function summon(player, trail) {
  dismissEncounter(player);
  // A Brassican Mage appears further off, without the wizards' puff and arrow, and leaves by itself (Mage.TreasureTrails.js).
  const mage = trail.step.encounter.npcIds.every(Mage.isMage);
  const away = mage ? Mage.spawnTile(player, api.getRegionManager()) : null;
  const spots = away ? [away] : freeTiles(player);
  if (!spots.length) return null;
  const npcs = trail.step.encounter.npcIds.map((id, index) => {
    const spot = spots[index % spots.length];
    const npc = api.spawnNpc({ id, x: spot.getX(), y: spot.getY(), z: spot.getZ(), owner: player, ownerOnly: true, wanderRadius: 0 });
    // Wiki and recordings: each calls out its line as it appears.
    if (npc) {
      if (mage) Mage.shout(npc);
      else {
        Wizards.shout(npc, id);
        Wizards.closeIn(npc, id);
        appear(player, spot, trail.step.family !== "emote");
      }
    }
    return npc;
  }).filter(Boolean);
  if (!npcs.length) return null;
  const hinted = trail.step.family !== "emote" && !mage;
  sendClueHelperNpc(player, npcs[0]);
  if (hinted) {
    sendVarbit(player, HINT_ARROW_VARBIT, HINT_ARROW_NPC);
    player.getPacketSender().clearHintArrow().sendEntityHint(npcs[0]);
  }
  const active = { npcs, token: trail.state.token, hinted, mage };
  encounters.set(player, active);
  if (mage) Mage.follow(npcs[0], player, () => encounters.get(player) === active && npcs.some(alive), () => dismissEncounter(player));
  for (const npc of npcs) {
    encounterOwners.set(npc, player);
    npc.getCombat?.().attack(player);
  }
  return npcs[0];
}

/** The smoke puff an encounter NPC appears in; only its owner sees the NPC, so only they see the puff. */
function appear(player, tile, dug) {
  const id = core.CacheDefinitions.getSpotanimId(SPAWN_SMOKE);
  if (id != null) player.getPacketSender().sendGraphic(core.Graphic.atHeight(id, SPAWN_SMOKE_HEIGHT), tile);
  if (dug) player.getPacketSender().sendAreaSound(SPAWN_SMOKE_SOUND, tile.getX(), tile.getY(), tile.getZ(), 1, 0, SPAWN_SMOKE_SOUND_RANGE);
}

function sendVarp(player, name, value) {
  const id = core.CacheDefinitions.getVarpId(name);
  if (id != null) player.getPacketSender().sendConfig(id, value);
}

function sendVarbit(player, name, value) {
  const id = core.CacheDefinitions.getVarbitId(name);
  if (id != null) player.getPacketSender().sendVarbit(id, value);
}

/**
 * The master clue's own varbits: the steps left, whether its step's fight is won (the clue helper then marks Uri instead of a
 * double agent) and the device's last distance, carried or banked; all 0 without one (rsprox 236/3929 ticks 497-559 and 783-1190,
 * 236/3931 ticks 2610 and 3029).
 */
function sendMasterProgress(player) {
  const master = trail => data(trail.tier).oneItem;
  const state = (trails(player).find(master)
    ?? player.getBanks().flatMap(bank => bank?.getItems().flatMap(trailIn) ?? []).find(master))?.state;
  sendVarbit(player, "trail_length_master", state ? state.length - state.completed : 0);
  sendVarbit(player, "master_clue_progress", state?.defeated === true ? 1 : 0);
  sendVarbit(player, "master_clue_prev_distance", Math.min(state?.previous ?? 0, MAX_PREV_DISTANCE));
}

/** The fight is over: the arrow varbit and the clue-helper NPC varp go back as on the death tick. */
function resetEncounterVars(player, active, clearNpc = true) {
  // A dead or departed Brassican Mage stays in the varp until the next trail NPC (rsprox 1034 ticks 3744-3764, 3931 ticks 3947-4092).
  if (active.mage) return;
  if (active.hinted) sendVarbit(player, HINT_ARROW_VARBIT, 0);
  if (clearNpc) sendVarp(player, CLUEHELPER_NPC_VARP, -1);
}

/** cluehelper_npc_id names the trail NPC the player was given: its type in the high 16 bits, its index in the low. */
function sendClueHelperNpc(player, npc) {
  const index = npc.getIndex?.();
  if (Number.isInteger(index) && index >= 0) sendVarp(player, CLUEHELPER_NPC_VARP, (npc.getId() << 16) | (index & 0xffff));
}

function dismissEncounter(player) {
  const active = encounters.get(player);
  const live = (active?.npcs ?? []).filter(alive);
  for (const npc of live) api.removeNpc(npc);
  // The arrow points at a dug-up NPC that is now gone (the player died to it, or the trail moved on).
  if (active && live.length) {
    resetEncounterVars(player, active);
    if (active.hinted) player.getPacketSender().clearHintArrow();
  }
  encounters.delete(player);
}

/** A fight is beaten once all of its NPCs are dead; a double agent's death also brings Uri. */
function encounterDied({ npc }) {
  const player = encounterOwners.get(npc);
  const active = player && encounters.get(player);
  if (!active || !active.npcs.includes(npc) || active.npcs.some(other => other !== npc && alive(other))) return;
  encounters.delete(player);
  const trail = trails(player).find(entry => entry.state.token === active.token);
  let uri = null;
  if (trail) {
    const state = { ...trail.state, defeated: true, revision: trail.state.revision + 1 };
    trail.item.setMetaValue(metaKey(trail.tier), state);
    player.getInventory().refreshItems();
    if (data(trail.tier).oneItem) sendMasterProgress(player);
    if (trail.step.family === "emote" && emoteReady(player, trail.step)) uri = spawnUri(player, { ...trail, state });
  }
  // A double agent's death hands cluehelper_npc_id straight to Uri, with no -1 between (227/01768.txt tick 10821).
  resetEncounterVars(player, active, !uri);
  if (active.hinted) player.getPacketSender().clearHintArrow();
}

function wearing(player, requirement) {
  if (requirement.emptySlot != null)
    return !player.getEquipment().getItems().some(item => item && item.getId() > 0 && core.ItemDefinition.forId(item.getId()).getEquipmentType().getSlot() === requirement.emptySlot);
  return player.getEquipment().getItems().some(item => item && (requirement.anyOf ? requirement.anyOf.includes(item.getId()) :
    core.CacheDefinitions.getItem(item.getId())?.params?.get?.(Catalogue.TRAIL_ITEM_GROUP_PARAM) === requirement.group));
}

function emoteReady(player, step) {
  return step.family === "emote" && distance(location(player), step.location) <= EMOTE_RADIUS &&
    (Catalogue.outfitsOf(step).some(outfit => outfit.every(requirement => wearing(player, requirement))) || (step.equipment.length > 0 && requirementWaived(player, "emote")));
}

function emote({ player, slot }) {
  // Medium steps ask for a second emote after Uri appears, before he is spoken to.
  const active = uris.get(player);
  const pending = active && stillHeld(player, active.trail);
  if (pending && active.done < pending.step.emotes.length && pending.step.emotes[active.done] === slot && emoteReady(player, pending.step)) {
    active.done++;
    return;
  }
  const trail = startedTrails(player).find(entry => entry.step.family === "emote" && entry.step.emotes[0] === slot && emoteReady(player, entry.step));
  if (!trail) return;
  // Wiki "Double agent": hard steps send the agent first, unless the emote is the trail's first step.
  // Master sends it on the first step too (Tiers.TreasureTrails.js).
  if (trail.step.encounter && trail.state.defeated !== true && (trail.state.completed > 0 || trail.tier.agentOnFirstStep === true)) {
    if (!encounterOn(player, trail)) { dismissUri(player); summon(player, trail); }
    return;
  }
  spawnUri(player, trail);
}

function spawnUri(player, trail) {
  dismissUri(player);
  const spot = freeTile(player);
  if (!spot) return;
  const npc = api.spawnNpc({ id: data(trail.tier).uri, x: spot.getX(), y: spot.getY(), z: spot.getZ(), owner: player, ownerOnly: true, wanderRadius: 0 });
  if (!npc) return null;
  uris.set(player, { npc, trail, done: 1 });
  // Uri takes cluehelper_npc_id too, on the tick he is added (227/01768.txt tick 10821, 237/01149.txt).
  sendClueHelperNpc(player, npc);
  return npc;
}

function songPlayed({ player, trackId }) {
  if (player) playing.set(player, trackId);
}

/** Wiki Transcript:Cecilia: select the requested song, then speak to her again. */
function hearSong(player, npcId, trail) {
  if (playing.get(player) !== trail.step.midi) {
    dialogue(player, npcId, ["Select the song I asked you to play, and speak to me again."]);
    return;
  }
  dialogue(player, npcId, ["Thank you, I love that song!"], () => {
    if (playing.get(player) === trail.step.midi && distance(location(player), trail.step.location) <= MUSIC_RADIUS) advance(player, trail);
  });
}

function restore({ player }) {
  for (const tier of TIERS) {
    const varbit = core.CacheDefinitions.getVarbitId(`collection_clues_${tier.name}_completed`);
    if (varbit != null) player.getPacketSender().sendVarbit(varbit, Number(player.getAttribute(completedAttribute(tier))) || 0);
  }
  // The Uri transform emote (emotes tab slot 45) unlocks at 300 hard clues: the cache's lock text
  // and the Wiki's Uri transform page. The emotes plugin leaves count-based unlocks to their owner.
  const uri = core.CacheDefinitions.getVarbitId("emote_uri_transform");
  const hard = Number(player.getAttribute(completedAttribute({ name: "hard" }))) || 0;
  if (uri != null && hard >= URI_TRANSFORM_HARD_CLUES) player.getPacketSender().sendVarbit(uri, 1);
  sendMasterProgress(player);
}

function categoryCount(request) {
  if (request.category === "Shared Treasure Trail Rewards") {
    request.count = sharedCompletedCount(request.player);
    return;
  }
  const tier = TIERS.find(entry => request.category === clueCategoryName(entry) || request.category === rareClueCategoryName(entry));
  if (tier) request.count = Number(request.player.getAttribute(completedAttribute(tier))) || 0;
}

function leave({ player }) { dismissUri(player); dismissEncounter(player); }

function readActions() {
  return { Read: read, "Check steps": checkSteps };
}

/**
 * "treasure-trails:holds-kill-step" { player, npcId, holds, tokens }: the player carries a started
 * clue whose step is to kill `npcId` (a boss whose gatekeeper lets a clue holder in, as Elder Nama
 * does for the Shellbane gryphon); `tokens` names each such trail, so a permission given for one
 * clue is not reused by another.
 */
function holdsKillStep(request) {
  if (!request?.player || !Number.isInteger(request.npcId)) return;
  const tokens = trails(request.player)
    .filter(entry => entry.step.target === "kill" && entry.step.npcIds.includes(request.npcId))
    .map(entry => entry.state.token);
  if (!tokens.length) return;
  request.holds = true;
  request.tokens = [...(request.tokens ?? []), ...tokens];
}

/** The trail whose clue the player read last ("treasure-trails:current-step"). */
const LAST_READ_ATTRIBUTE = "treasure-trails:last-read";

/**
 * "treasure-trails:current-step" { player, location, target }: where the clue the player read last
 * leads (a league relic's clue compass), while that trail is still carried; `target` is the step's
 * kind of goal ("npc", "loc", "kill", "coord", ...) and `family` its step's ("hotcold", "emote", ...).
 */
function currentStep(request) {
  if (!request?.player) return;
  const last = request.player.getAttribute(LAST_READ_ATTRIBUTE);
  const trail = last && trails(request.player).find((entry) => entry.tier.name === last.tier && entry.state.token === last.token);
  if (!trail?.step?.location) return;
  request.location = trail.step.location;
  request.target = trail.step.target ?? null;
  request.family = trail.step.family ?? null;
}

module.exports = function attachTreasureTrails(pluginApi) {
  api = pluginApi;
  League.init(api);
  api.persistAttribute?.(LAST_READ_ATTRIBUTE, null);
  api.onCustomEvent("treasure-trails:current-step", currentStep);
  api.onCustomEvent("treasure-trails:holds-kill-step", holdsKillStep);
  core = api.core;
  // Build before gameplay so the first object/NPC click cannot stall a game tick.
  catalogues = new Map(TIERS.map(tier => [tier.name, loadCatalogue(tier)]));
  for (const tier of TIERS) api.persistAttribute(completedAttribute(tier), 0);
  Dialogue.attach(api);
  for (const tier of TIERS) api.onItemAction(`Clue scroll (${tier.name})`, readActions());
  for (const tier of TIERS) api.onItemAction(`Challenge scroll (${tier.name})`, { Read: read, "Check steps": checkSteps, "Check completion": checkCompletion });
  api.onCustomEvent("treasure-trails:clue-gained", ({ player }) => { startedTrails(player); });
  api.onCustomEvent("npc-drops:add", keyDrop);
  api.onBeforeNpcInteraction(talk);
  api.onBeforeObjectInteraction(search);
  attachDig(api, dig);
  api.onCustomEvent("player:emote", emote);
  api.onCustomEvent("audio:play-song", songPlayed);
  api.onCustomEvent("collection-log:category-count", categoryCount);
  api.onPlayerLogin(restore);
  const progressed = ({ player, tier }) => { if (tier === "master") sendMasterProgress(player); };
  api.onCustomEvent("treasure-trails:trail-started", progressed);
  api.onCustomEvent("treasure-trails:step-done", progressed);
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onPlayerDeath(leave);
  api.onNpcDeath(encounterDied);
  api.onNpcDeath(killDrop);
};

Object.assign(module.exports, { sendMasterProgress, META_PREFIX, EMOTE_RADIUS, MUSIC_RADIUS, data, tierOfItem, trailLength, stateOf, trails, read, checkSteps,
  advance, nextItem, partOffered, puzzleSlot, lightSlot, boxSlot, auxiliarySlot, handOutPuzzle, summon, liveEncounter, encounterOn, partsText, wearing, TORN_PARTS, MASTER_PARTS, startedTrails, stillHeld, rollable, talk, search, keyDrop, killDrop, holdsKillStep, dig, emote, encounterDied,
  songPlayed, emoteReady, answered, clueText, isMasterTask, restore, categoryCount, completedAttribute, metaKey, requirementWaived, stepState });
