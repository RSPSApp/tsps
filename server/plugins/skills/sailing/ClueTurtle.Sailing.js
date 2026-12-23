/**
 * The clue turtle, an ocean encounter (OSRS Wiki: Clue turtle, Ocean encounters).
 *
 * Encounters: while a player's own boat is moving with them aboard, a 120 tick timer (115 with a
 * keg of kraken ink stout on the boat) counts down. At zero an encounter spawns on a 1/6 chance,
 * 2/6 after one failed roll and so on, sure after six. The timer pauses while the boat is still,
 * restarts on a spawn, gets 20 ticks back (up to its full length) each time the player
 * disembarks, and starts over on login. The encounter is one of the Wiki's list by its share;
 * strong winds (StrongWinds.Sailing) are about 60% of them, the mysterious glow (MysteriousGlow.Sailing)
 * 12%, lost crates (LostCrate.Sailing) 12%, castaways (Castaway.Sailing) and the giant clam (GiantClam.Sailing) 6% each, the clue turtle
 * 2.5% and Ocean Man (OceanMan.Sailing) 1.2%. An encounter appears ahead of the bow and is gone after a minute. Ours: the lost casket doesn't exist yet,
 * so its share spawns nothing, and only the turtle comes in a Barracuda Trial.
 *
 * Retrieve: from the boat's deck, within reach of it (EncounterReach.Sailing), facing it.
 * Then the turtle swims three tiles towards them; on its last stroke the player plays
 * human_pickupfloor_and_wave and the turtle dives. A tick later the clue (a scroll box after X
 * Marks the Spot) is in the inventory with 50 Sailing XP and the box "You find a bottle attached
 * to the turtle. ..." showing it; the turtle is gone the tick after.
 * - The tier, by Sailing level: easy only from 5; at 30 easy 8/20, medium 12/20; at 50 easy 9/20,
 *   medium 6/20, hard 5/20; at 70 easy 9/20, medium 6/20, hard 3/20, elite 2/20.
 * - Under the boat: "You can't interact with something under the boat!"
 * - Another player's turtle, or a tier at its clue limit: the clue warning (if set) and "You can't
 *   take that clue scroll from this turtle." Ours: as a game message; the turtle stays, no XP.
 */
const { hasKeg } = require("./Kegs.Sailing");
const seaCommon = require("./seacombat/Common.SeaCombat");
const Creatures = require("./seacombat/Creatures.SeaCombat");
const Castaway = require("./Castaway.Sailing");
const EncounterReach = require("./EncounterReach.Sailing");
const GiantClam = require("./GiantClam.Sailing");
const LostCrate = require("./LostCrate.Sailing");
const MysteriousGlow = require("./MysteriousGlow.Sailing");
const OceanMan = require("./OceanMan.Sailing");
const StrongWinds = require("./StrongWinds.Sailing");
const { runs: trialRuns } = require("./barracudatrials/Common.BarracudaTrials");

const { approach, fromDeck, later, underTheBoat } = EncounterReach;

const CLUE_TURTLE = 15124;
const ENCOUNTER_TICKS = 120;
const STOUT_ENCOUNTER_TICKS = 115;
const DISEMBARK_TICKS = 20;
const ROLL_SIDES = 6;
/** Ocean encounters by their share of spawns (Wiki: Ocean encounters). The lost casket doesn't exist yet. */
const ENCOUNTERS = Object.freeze([
  { key: "strong_winds", share: 60 },
  { key: "mysterious_glow", share: 12 },
  { key: "lost_crate", share: 12 },
  { key: "castaway", share: 6 },
  { key: "giant_clam", share: 6 },
  { key: "clue_turtle", share: 2.5 },
  { key: "ocean_man", share: 1.2 },
  { key: "lost_casket", share: 0.1 },
]);
/** An encounter's lifetime: a minute. */
const LIFETIME_TICKS = 100;
/** Ours, as live spawns them: 22 to 28 tiles ahead of the bow, near its line. */
const SPAWN_AHEAD = Object.freeze({ min: 22, max: 28 });
const SPAWN_SIDEWAYS = 4;
const SWIM_STEPS = 3;
const XP = 50;
const MIN_LEVEL = 5;
const ANIM_PICK_UP_AND_WAVE = 13078;
const ANIM_DIVE = 13552;
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const TIERS = Object.freeze([
  { level: 70, weights: { easy: 9, medium: 6, hard: 3, elite: 2 } },
  { level: 50, weights: { easy: 9, medium: 6, hard: 5 } },
  { level: 30, weights: { easy: 8, medium: 12 } },
  { level: MIN_LEVEL, weights: { easy: 1 } },
]);
const REFUSED = "You can't take that clue scroll from this turtle.";

let api;
let core;
/** player -> their encounter timer: `{ ticks, failures }`. */
const timers = new WeakMap();
/** turtle npc -> `{ owner, expiresAt, retrieving, walking }`: `walking` is the player on their way to it. */
const turtles = new Map();
let tick = 0;

/** The clue tier a turtle has for this Sailing level, or null below level 5. */
function rollTier(level, random = Math.random) {
  const row = TIERS.find((candidate) => level >= candidate.level);
  if (!row) return null;
  const entries = Object.entries(row.weights);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [tier, weight] of entries) {
    if ((roll -= weight) < 0) return tier;
  }
  return entries[entries.length - 1][0];
}

/** Which encounter a successful roll spawns, by share. */
function rollEncounter(random = Math.random) {
  const total = ENCOUNTERS.reduce((sum, encounter) => sum + encounter.share, 0);
  let roll = random() * total;
  for (const encounter of ENCOUNTERS) {
    if ((roll -= encounter.share) < 0) return encounter.key;
  }
  return ENCOUNTERS[ENCOUNTERS.length - 1].key;
}

function timerOf(player, interval = ENCOUNTER_TICKS) {
  let timer = timers.get(player);
  if (!timer) timers.set(player, timer = { ticks: interval, failures: 0 });
  return timer;
}

/**
 * One tick of a moving boat's encounter timer. True when an encounter spawns; the timer starts
 * again either way, a failed roll raising the next one's chance.
 */
function countDown(timer, interval, random = Math.random) {
  timer.ticks = Math.min(timer.ticks, interval) - 1;
  if (timer.ticks > 0) return false;
  timer.ticks = interval;
  if (random() * ROLL_SIDES < timer.failures + 1) {
    timer.failures = 0;
    return true;
  }
  timer.failures = Math.min(ROLL_SIDES - 1, timer.failures + 1);
  return false;
}

function intervalFor(owned) {
  return hasKeg(owned, "kraken_ink_stout") ? STOUT_ENCOUNTER_TICKS : ENCOUNTER_TICKS;
}

/** A sea tile ahead of the boat's bow for an encounter, or null if none there is open water. */
function spawnTile(boat, random = Math.random) {
  const radians = (boat.angle * Math.PI) / 1024;
  const ahead = { x: -Math.sin(radians), y: -Math.cos(radians) };
  for (let attempt = 0; attempt < 8; attempt++) {
    const distance = SPAWN_AHEAD.min + random() * (SPAWN_AHEAD.max - SPAWN_AHEAD.min);
    const sideways = (random() * 2 - 1) * SPAWN_SIDEWAYS;
    const x = Math.round(boat.tileX + ahead.x * distance - ahead.y * sideways);
    const y = Math.round(boat.tileY + ahead.y * distance + ahead.x * sideways);
    if (core.BoatManager.isSailable(x, y, boat.level)) return { x, y, z: boat.level };
  }
  return null;
}

/** Spawns a clue turtle for a player ahead of their boat. */
function spawnTurtle(player, boat, random = Math.random) {
  const tile = spawnTile(boat, random);
  if (!tile) return null;
  const npc = api.spawnNpc({ id: CLUE_TURTLE, ...tile, wanderRadius: 0 });
  if (!npc) return null;
  turtles.set(npc, { owner: player, expiresAt: tick + LIFETIME_TICKS, retrieving: false });
  return npc;
}

function spawnWinds(player, boat, random = Math.random) {
  const tile = spawnTile(boat, random);
  return tile && StrongWinds.spawn(player, tile, random);
}

function spawnGlow(player, boat, random = Math.random) {
  const tile = spawnTile(boat, random);
  return tile && MysteriousGlow.spawn(player, tile);
}

function spawnCrate(player, boat, random = Math.random, tier = undefined) {
  const tile = spawnTile(boat, random);
  return tile && LostCrate.spawn(player, tile, random, tier);
}

function spawnMan(player, boat, random = Math.random) {
  const tile = spawnTile(boat, random);
  return tile && OceanMan.spawn(player, tile);
}

function spawnCastaway(player, boat, random = Math.random) {
  const tile = spawnTile(boat, random);
  return tile && Castaway.spawn(player, tile, random);
}

function spawnClam(player, boat, random = Math.random) {
  const tile = spawnTile(boat, random);
  return tile && GiantClam.spawn(player, tile);
}

function remove(npc) {
  turtles.delete(npc);
  npc.setScriptedMovement?.(false);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, false);
  if (npc.isRegistered?.()) core.World.getRemoveNPCQueue().push(npc);
}

/** Every moving boat's encounter timer, and turtles whose minute is up. */
function onTick(random = Math.random) {
  tick++;
  StrongWinds.onTick(random);
  MysteriousGlow.onTick(random);
  LostCrate.onTick();
  OceanMan.onTick();
  GiantClam.onTick();
  Castaway.onTick(random);
  for (const [npc, turtle] of turtles) {
    if (!npc.isRegistered?.()) turtles.delete(npc);
    else if (!turtle.retrieving && tick >= turtle.expiresAt) remove(npc);
  }
  for (const boat of core.BoatManager.all()) {
    if (boat.static || boat.moveMode === core.BoatMoveMode.Stopped) continue;
    const player = core.World.getPlayers().get(boat.ownerPlayerId);
    if (!player || core.Sailing.instanceAboard(player) !== boat) continue;
    const interval = intervalFor(core.Sailing.activeBoat(player));
    if (!countDown(timerOf(player, interval), interval, random)) continue;
    const encounter = rollEncounter(random);
    if (encounter === "strong_winds" && !trialRuns.has(player)) spawnWinds(player, boat, random);
    if (encounter === "mysterious_glow" && !trialRuns.has(player)) spawnGlow(player, boat, random);
    if (encounter === "lost_crate" && !trialRuns.has(player) && LostCrate.canMeet(player)) spawnCrate(player, boat, random);
    if (encounter === "ocean_man" && !trialRuns.has(player)) spawnMan(player, boat, random);
    if (encounter === "castaway" && !trialRuns.has(player) && !Castaway.passengers.has(boat)) spawnCastaway(player, boat, random);
    if (encounter === "giant_clam" && !trialRuns.has(player) && GiantClam.canMeet(player)) spawnClam(player, boat, random);
    if (encounter !== "clue_turtle") continue;
    if (player.getSkillManager().getCurrentLevel(core.Skill.SAILING) < MIN_LEVEL) continue;
    spawnTurtle(player, boat, random);
  }
}

/** Disembarking gives 20 ticks back to the timer; logging out starts it over. */
function onLeft({ player, reason }) {
  if (reason === "logout") return void timers.delete(player);
  if (reason !== "disembark") return;
  const timer = timers.get(player);
  if (timer) timer.ticks = Math.min(ENCOUNTER_TICKS, timer.ticks + DISEMBARK_TICKS);
}

/** Retrieve is reached from the deck. */
function route(event) {
  if (event.npc?.getId?.() !== CLUE_TURTLE || !turtles.has(event.npc)) return;
  fromDeck(event);
}

function retrieve(event) {
  const { player, npc } = event;
  const turtle = turtles.get(npc);
  if (npc?.getId?.() !== CLUE_TURTLE || !turtle) return false;
  event.handled = true;
  if (turtle.retrieving || turtle.walking === player || !core.BoatManager.getBoatAboard(player)) return true;
  approach(player, npc, turtle, () => turtles.has(npc), () => arrive(player, npc, turtle));
  return true;
}

function arrive(player, npc, turtle) {
  if (turtles.get(npc) !== turtle || turtle.retrieving) return;
  const tier = rollTier(player.getSkillManager().getCurrentLevel(core.Skill.SAILING));
  const allowed = { player, tier, allowed: null };
  if (tier) api.emitCustomEvent("treasure-trails:can-receive", allowed);
  if (!tier || turtle.owner !== player || allowed.allowed === false) {
    if (tier) api.emitCustomEvent("treasure-trails:missed-clue", { player, tier });
    player.sendMessage(REFUSED);
    return;
  }
  turtle.retrieving = true;
  npc.setScriptedMovement?.(true);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
  for (let stroke = 1; stroke <= SWIM_STEPS; stroke++) {
    later(npc, stroke, () => {
      if (turtles.get(npc) !== turtle) return;
      const towards = core.BoatManager.rootLocation(player);
      Creatures.step(npc, towards.getX(), towards.getY());
      if (stroke !== SWIM_STEPS) return;
      player.setPositionToFace(npc.getLocation());
      player.performAnimation(new core.Animation(ANIM_PICK_UP_AND_WAVE));
      npc.performAnimation(new core.Animation(ANIM_DIVE));
    });
  }
  later(player, SWIM_STEPS + 1, () => reward(player, tier));
  later(npc, SWIM_STEPS + 2, () => remove(npc));
}

/** The bottle's clue: a scroll box once X Marks the Spot is done. */
function reward(player, tier) {
  const award = { player, itemId: core.ItemIdentifiers[`CLUE_SCROLL_${tier.toUpperCase()}_`], box: false };
  api.emitCustomEvent("treasure-trails:clue-item", award);
  player.getInventory().forceAdd(player, new core.Item(award.itemId, 1));
  player.getSkillManager().addExperiences(core.Skill.SAILING, XP);
  const article = tier === "easy" || tier === "elite" ? "an" : "a";
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, award.itemId,
    `You find a bottle attached to the turtle. It has ${article} ${tier} clue scroll inside! You take the bottle and the turtle dives away. You give it a wave goodbye!`)));
}

/** ::clueturtle - a clue turtle ahead of the boat you're aboard. */
function command({ player }) {
  const boat = core.Sailing.instanceAboard(player) ?? core.BoatManager.getBoatAboard(player);
  if (!boat) return void player.sendMessage("Board a boat first.");
  if (!spawnTurtle(player, boat)) player.sendMessage("No open water ahead.");
}

/** ::strongwinds - strong winds ahead of the boat you're aboard. */
function windsCommand({ player }) {
  const boat = core.Sailing.instanceAboard(player);
  if (!boat) return void player.sendMessage("Board your own boat first.");
  if (!spawnWinds(player, boat)) player.sendMessage("No open water ahead.");
}

/** ::mysteriousglow - a mysterious glow ahead of the boat you're aboard. */
function glowCommand({ player }) {
  const boat = core.Sailing.instanceAboard(player);
  if (!boat) return void player.sendMessage("Board your own boat first.");
  if (!spawnGlow(player, boat)) player.sendMessage("No open water ahead.");
}

/** ::lostcrate [tier] - a lost crate ahead of the boat you're aboard. */
function crateCommand({ player, parts }) {
  const boat = core.Sailing.instanceAboard(player);
  if (!boat) return void player.sendMessage("Board your own boat first.");
  const tier = LostCrate.TIERS.find((candidate) => candidate.key === parts[1]?.toLowerCase());
  if (!spawnCrate(player, boat, Math.random, tier)) player.sendMessage("No open water ahead, or no crate for your level.");
}

/** ::oceanman - Ocean Man ahead of the boat you're aboard. */
function manCommand({ player }) {
  const boat = core.Sailing.instanceAboard(player);
  if (!boat) return void player.sendMessage("Board your own boat first.");
  if (!spawnMan(player, boat)) player.sendMessage("No open water ahead.");
}

/** ::castaway - a castaway ahead of the boat you're aboard. */
function castawayCommand({ player }) {
  const boat = core.Sailing.instanceAboard(player);
  if (!boat) return void player.sendMessage("Board your own boat first.");
  if (!spawnCastaway(player, boat)) player.sendMessage("No open water ahead.");
}

/** ::giantclam - a giant clam ahead of the boat you're aboard. */
function clamCommand({ player }) {
  const boat = core.Sailing.instanceAboard(player);
  if (!boat) return void player.sendMessage("Board your own boat first.");
  if (!spawnClam(player, boat)) player.sendMessage("No open water ahead.");
}

function onLogout({ player }) {
  timers.delete(player);
}

/** The encounter timers and turtle lifetimes run every tick. */
function startTicking() {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, false); }
    execute() { onTick(); }
  })());
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  seaCommon.init(api);
  StrongWinds.attach(api);
  MysteriousGlow.attach(api);
  EncounterReach.attach(api);
  LostCrate.attach(api);
  OceanMan.attach(api);
  GiantClam.attach(api);
  Castaway.attach(api);
}

module.exports = {
  CLUE_TURTLE,
  ENCOUNTERS,
  rollTier,
  rollEncounter,
  countDown,
  underTheBoat,
  turtles,
  timers,
  onTick,
  attach,
  register(pluginApi) {
    attach(pluginApi);
    api.onServerStartup(startTicking);
    api.onNpcRoute((event) => {
      route(event);
      LostCrate.route(event);
      OceanMan.route(event);
      GiantClam.route(event);
      Castaway.route(event);
    });
    api.onNpcInteraction(OceanMan.NAME, { "Talk-to": OceanMan.talk });
    api.onNpcInteraction(Castaway.NAME, { Rescue: Castaway.rescue, "Talk-to": Castaway.talk });
    api.onCustomEvent("sailing:left", Castaway.onLeft);
    api.onCustomEvent("sailing:coming-ashore", Castaway.onComingAshore);
    api.onAnyNpcInteraction({
      Retrieve: (event) => retrieve(event) || LostCrate.retrieve(event),
      Inspect: GiantClam.inspect,
      "Take-from": GiantClam.take,
    });
    api.onItemOnNpc(GiantClam.useItem);
    api.persistAttribute(GiantClam.ATTRIBUTE, null);
    api.onPlayerLogin(GiantClam.onLogin);
    api.onCustomEvent("sailing:left", onLeft);
    api.onPlayerLogout(onLogout);
    api.registerCommand("clueturtle", command, core.PlayerRights.DEVELOPER, "Spawn a clue turtle ahead of your boat");
    api.registerCommand("strongwinds", windsCommand, core.PlayerRights.DEVELOPER, "Spawn strong winds ahead of your boat");
    api.registerCommand("mysteriousglow", glowCommand, core.PlayerRights.DEVELOPER, "Spawn a mysterious glow ahead of your boat");
    api.registerCommand("lostcrate", crateCommand, core.PlayerRights.DEVELOPER, "Spawn a lost crate ahead of your boat: [tier]");
    api.registerCommand("oceanman", manCommand, core.PlayerRights.DEVELOPER, "Spawn Ocean Man ahead of your boat");
    api.registerCommand("castaway", castawayCommand, core.PlayerRights.DEVELOPER, "Spawn a castaway ahead of your boat");
    api.registerCommand("giantclam", clamCommand, core.PlayerRights.DEVELOPER, "Spawn a giant clam ahead of your boat");
  },
};
