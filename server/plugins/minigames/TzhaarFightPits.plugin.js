// TzHaar Fight Pit: safe free-for-all, last player standing is champion.
// Rules: https://oldschool.runescape.wiki/w/TzHaar_Fight_Pit
// Overlay: interface 373 (TZHAAR_FIGHTPIT). Its script 70 renders varp 560 as
// "Foes Remaining: N", or "You're the Winner!" at 0.
// Room and arena tiles were read from the cache's collision map for region 9552.
// Since 25 March 2026 TzHaar-Mej-Kah's Talk-to can disable combat experience inside the pit.
const Entering = require("../combat/EnteringInCombat");
const { gone } = require("../world/ScopedTalks");

let core;
let api;

const WAITING = { minX: 2394, maxX: 2404, minY: 5169, maxY: 5175 };
const ARENA = { minX: 2376, maxX: 2422, minY: 5129, maxY: 5167 };
// Mor Ul Rek and its outskirts; walking or teleporting out of it costs the champion skull.
const TZHAAR = { minX: 2368, maxX: 2559, minY: 5056, maxY: 5183 };
const WAITING_DROP = { x: 2399, y: 5170 };
const ARENA_SIDE = { x: 2399, y: 5167 };

const OVERLAY_HUD_UID = (161 << 16) | 8;
/** The client shows "Attack" on players from player option slot 1 (sendPlayerOption). */
const ATTACK_OPTION_SLOT = 1;
const OVERLAY = 373;
const CHAMPION_TEXT_UID = (OVERLAY << 16) | 3;
const FOES_VARP = 560;
const DEFAULT_CHAMPION = "TzHaar-Xil-Huz";
const FIGHT_PIT_SKULL_ICON = 1;
/** A prayer's head icon when it has none (PrayerData.hint): not an overhead prayer. */
const NO_HEAD_ICON = -1;
const CHAMPION_SKULL_TICKS = 6000; // One hour.
const MIN_PLAYERS = 2;
const START_DELAY_TICKS = 20;
const GAS_TICKS = 1150; // 11.5 minutes.
const SPAWN_INTERVAL_TICKS = 50;
const MAX_MONSTERS = 10;
/** TzHaar-Mej-Kah's Talk-to toggle (25 March 2026). */
const XP_DISABLED_ATTRIBUTE = "fight-pits:combat-xp-disabled";
const DISABLE_XP_PROMPT = "Disable XP gains?";
const ENABLE_XP_PROMPT = "Enable XP gains?";
const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
/** The TokKul a champion has won and not collected yet. Saved, so a logout or a restart keeps it. */
const TOKKUL_OWED_ATTRIBUTE = "fight-pits:tokkul-owed";
/** TzHaar-Mej-Kah to the champion, with the chat animation sent (rsprox 1754 t365, t382). */
const WIN_LINE = ["Well done you were the last person in the pit and won that fight! The next round will start soon, wait for my signal before fighting.", 569];
const TOKKUL_LINE = ["Well done in the pit, here take TokKul as reward.", 567];

const state = {
  phase: "idle", // idle | countdown | active
  ticks: 0,
  champion: DEFAULT_CHAMPION,
  participants: new Set(),
  defeatedLevels: 0,
  monsters: new Set(),
};
const present = new Set();
const displays = new WeakMap();
const retired = new WeakSet();
const BUSY = 12393;

// A countdown can outlive a trip, a movement lock or a busy action, even one
// that started and ended between pit ticks. Play only redraws the display.
const entrants = new Map();
const stopped = new Set();
let pitTask;

function checkpoint(player) {
  return {
    teleport: player.getTeleportSerial?.(),
    forced: player.getForceMovementGeneration?.(),
    blocked: player.getMovementQueue?.().getBlockMovementGeneration?.(),
    opened: player.getPacketSender().getInterruptibleInterfaceOpens?.(),
    busy: player.getPacketSender().getBusyWrites?.(),
  };
}

function ready(player) {
  if (gone(player) || player.isLeavingWorld?.() || player.isQueuedToLeave?.() ||
      player.busy?.() || player.hasBlockingInterface?.() ||
      player.getMovementQueue?.().isMovementBlocked?.() || player.getPacketSender().getVarbit?.(BUSY)) return false;
  const before = entrants.get(player);
  if (!before) return true;
  const now = checkpoint(player);
  return before.teleport === now.teleport && before.forced === now.forced &&
    before.blocked === now.blocked && before.busy === now.busy && before.opened === now.opened;
}

function retireDisplay(player) {
  const display = displays.get(player);
  displays.delete(player);
  if (display) retired.add(display.mount);
  return display;
}

function ownsDisplay(player, display) {
  return display && !retired.has(display.mount) &&
    player.getPacketSender().getSubInterfaceAt(OVERLAY_HUD_UID) === display.mount;
}

function showDisplay(player) {
  const sender = player.getPacketSender();
  if ((sender.getSubInterfaceAt?.(OVERLAY_HUD_UID) || sender.isSubInterfaceOpen?.(OVERLAY)) &&
      !ownsDisplay(player, displays.get(player))) return;
  retireDisplay(player);
  const mount = sender.mountSubInterface?.(OVERLAY_HUD_UID, OVERLAY, 1);
  if (mount) displays.set(player, { mount, view: null });
}

function redrawPit({ player }) {
  if (core.Server?.isShuttingDown?.() || !present.has(player) || !ownsDisplay(player, displays.get(player)) || player.isLeavingWorld?.() ||
      !(inside(player, WAITING) || inside(player, ARENA))) return;
  showDisplay(player);
  syncOverlay(player);
}

function forgetPlayer(player) {
  present.delete(player);
  entrants.delete(player);
  if (state.phase === "countdown" && present.size < MIN_PLAYERS) {
    entrants.clear();
    state.phase = "idle";
  }
  const display = retireDisplay(player);
  if (display && player.isRegistered?.() !== false) player.getPacketSender().closeSubInterfaceMount(display.mount);
}

/** Champion -> expiry task, independent of the pit being occupied. The skull is its own: it never touches the real skull timer. */
const champions = new WeakMap();
/** The target state of the toggle prompt the player is looking at (true = enable). */
const pendingXpToggle = new WeakMap();

function inside(player, zone) {
  const location = player.getLocation();
  return location.getZ() === 0
    && location.getX() >= zone.minX && location.getX() <= zone.maxX
    && location.getY() >= zone.minY && location.getY() <= zone.maxY;
}

function tile({ x, y }) {
  return new core.Location(x, y, 0);
}

function say(player, [text, expression]) {
  const { DialogueChainBuilder, EndDialogue, NpcDialogue, NpcIdentifiers } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, NpcIdentifiers.TZHAAR_MEJ_KAH, text, undefined, expression),
    new EndDialogue(1),
  ));
}

// Monsters join the arena on the wiki's timeline; past each mark the newest kind keeps
// arriving every 30 seconds. ponytail: one monster per interval and a cap of ten - the wiki
// gives the start times only, not how many come.
function monsterSchedule() {
  const { NpcIdentifiers: Npcs } = core;
  return [
    [950, Npcs.TZTOK_JAD], // 9.5 minutes
    [750, Npcs.KET_ZEK], // 7.5 minutes
    [550, Npcs.TOK_XIL_4], // 5.5 minutes
    [350, Npcs.TZ_KEK_3], // 3.5 minutes
    [150, Npcs.TZ_KIH_3], // 90 seconds
  ];
}

function randomArenaTile() {
  const { Misc, RegionManager } = core;
  for (let attempt = 0; attempt < 50; attempt++) {
    const x = Misc.randomInclusive(ARENA.minX, ARENA.maxX);
    const y = Misc.randomInclusive(ARENA.minY, ARENA.maxY);
    if (RegionManager.getClipping(x, y, 0, null) === 0) return { x, y };
  }
  return ARENA_SIDE;
}

function alive() {
  return [...state.participants].filter((player) =>
    !player.isLeavingWorld?.() && player.isRegistered() && player.getHitpoints() > 0 && inside(player, ARENA));
}

function startGame(waiting, arena) {
  state.phase = "active";
  state.ticks = 0;
  state.defeatedLevels = 0;
  state.participants = new Set([...waiting, ...arena]);
  for (const player of waiting) player.moveTo(tile(randomArenaTile()));
}

function spawnMonster(id, fighters) {
  const at = randomArenaTile();
  const npc = api.spawnNpc({ id, x: at.x, y: at.y, z: 0 });
  if (!npc) return;
  npc.__skipDefaultRespawn = true;
  state.monsters.add(npc);
  npc.getCombat().attack(core.Misc.randomElement(fighters));
}

function runGame() {
  const { HitDamage, HitMask, Misc } = core;
  state.ticks++;
  const fighters = alive();
  if (fighters.length <= 1) {
    endGame(fighters[0] ?? null);
    return;
  }
  for (const npc of state.monsters) {
    if (npc.getHitpoints() <= 0 || !npc.isRegistered()) state.monsters.delete(npc);
    else if (npc.getCombat().getTarget() == null) npc.getCombat().attack(Misc.randomElement(fighters));
  }
  const unlocked = monsterSchedule().find(([at]) => state.ticks >= at);
  if (unlocked && (state.ticks - unlocked[0]) % SPAWN_INTERVAL_TICKS === 0 && state.monsters.size < MAX_MONSTERS) {
    spawnMonster(unlocked[1], fighters);
  }
  if (state.ticks >= GAS_TICKS) {
    for (const player of fighters) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(1, HitMask.RED)]);
  }
}

/**
 * Put a fighter back in the waiting room and close the arena HUD. Used when a game ends or a
 * fighter forfeits; the winner is left in the arena, as the Wiki lets them wait there for the
 * next game.
 */
function restoreFighter(player) {
  forgetPlayer(player);
  // A logout hook runs after MobileList has already unregistered the player, but the move still
  // decides where the save places them; only the packets are pointless once they have gone.
  if (inside(player, ARENA)) player.moveTo(tile(WAITING_DROP));
  if (player.isRegistered?.() === false) return;
  const sender = player.getPacketSender?.();
  sender?.sendPlayerOption(ATTACK_OPTION_SLOT, "", false);
}

/**
 * A fighter leaves before the game ends (logout or disconnect): they forfeit rather than
 * counting as defeated, and the last remaining fighter wins. Walking out is blocked by the
 * arena door instead.
 */
function forfeitFight(player) {
  if (state.phase !== "active" || !state.participants.delete(player)) return;
  if (core.Server?.isShuttingDown?.()) {
    shutdown();
    return;
  }
  if (inside(player, ARENA)) restoreFighter(player);
  const remaining = alive();
  if (remaining.length <= 1) endGame(remaining[0] ?? null);
}

// The last one standing wins Tokkul worth the combat levels of everyone beaten this game (collectTokkul),
// and the red champion skull.
function endGame(winner) {
  // The final blow lands before its victim's death hook runs, so count anyone still falling.
  for (const player of state.participants) {
    if (player !== winner && player.isRegistered() && player.getHitpoints() <= 0) {
      state.defeatedLevels += player.getSkillManager().getCombatLevel();
    }
  }
  // Restore fighters the game leaves in the arena. The winner stays (Wiki); anyone who has left
  // the arena was already cleaned up by leaveArena/leavePit, so touching them here would clear
  // another activity's 161:8 overlay and Attack option. A fighter at 0 hp is still mid-death:
  // pitDeath keeps their items and moves them out safely, so leave them for it.
  for (const player of [...state.participants]) {
    if (player === winner && winner) continue;
    if (!inside(player, ARENA)) continue;
    if (player.isRegistered() && player.getHitpoints() <= 0) continue;
    restoreFighter(player);
  }
  state.monsters.forEach((npc) => api.removeNpc(npc));
  state.monsters.clear();
  state.participants.clear();
  state.phase = "idle";
  if (!winner) return;
  state.champion = winner.getDisplayName();
  api.emitCustomEvent("fight-pits:champion", { player: winner });
  winner.setAttribute(TOKKUL_OWED_ATTRIBUTE, (winner.getAttribute(TOKKUL_OWED_ATTRIBUTE) ?? 0) + state.defeatedLevels);
  say(winner, WIN_LINE);
  // Wiki (Skull (status)): the champion's skull "is purely cosmetic and has no effect on gameplay or items kept on
  // death", so it is drawn on its own and never sets (or, going, clears) a real PvP skull.
  champions.get(winner)?.stop();
  const expiry = new (class extends core.Task {
    execute() { dropChampionSkull({ player: winner }); }
  })(CHAMPION_SKULL_TICKS);
  champions.set(winner, expiry);
  core.TaskManager.submit(expiry);
  winner.setSkullIconOverride(FIGHT_PIT_SKULL_ICON, true);
}

/**
 * The champion is given their Tokkul as they come back to the waiting room, not as the fight ends: rsprox 1754 wins at t365,
 * steps out at t381 and has it that tick; the Wiki too has it collected there. Ours: what the pack has no room for
 * falls at their feet, as other rewards do.
 */
function collectTokkul({ player }) {
  const owed = player.getAttribute(TOKKUL_OWED_ATTRIBUTE);
  if (!(owed > 0)) return;
  player.setAttribute(TOKKUL_OWED_ATTRIBUTE, 0);
  player.getInventory().forceAdd(player, new core.Item(core.ItemIdentifiers.TOKKUL, owed));
  say(player, TOKKUL_LINE);
}

function syncOverlay(player) {
  const display = displays.get(player);
  if (!ownsDisplay(player, display)) return;
  const fighters = state.phase === "active" ? alive() : [];
  const foes = state.participants.has(player) ? Math.max(0, fighters.length - 1) : fighters.length;
  const view = `${foes}|${state.champion}`;
  if (display.view === view) return;
  display.view = view;
  player.getPacketSender().sendConfig(FOES_VARP, foes);
  if (ownsDisplay(player, display)) player.getPacketSender().sendString(`Current Champion: ${state.champion}`, CHAMPION_TEXT_UID);
}

function countdown() {
  const eligible = [...present].filter(ready);
  if (eligible.length < MIN_PLAYERS) {
    state.phase = "idle";
    entrants.clear();
    return;
  }
  if (state.phase === "idle") {
    state.phase = "countdown";
    state.ticks = START_DELAY_TICKS;
    for (const player of eligible) entrants.set(player, checkpoint(player));
    return;
  }
  // Late arrivals can join, but an interrupted entry cannot inherit its old clearance.
  for (const player of eligible) {
    if (!entrants.has(player)) entrants.set(player, checkpoint(player));
  }
  if (--state.ticks > 0) return;
  entrants.clear();
  startGame(eligible.filter((player) => inside(player, WAITING)), eligible.filter((player) => inside(player, ARENA)));
}

function tick() {
  for (const player of present) {
    if (!player.isRegistered() || player.isLeavingWorld?.() ||
        !(inside(player, WAITING) || inside(player, ARENA))) forgetPlayer(player);
  }
  if (state.phase === "active") runGame();
  else countdown();
  present.forEach(syncOverlay);
}

// One clock for the occupied pit. A cancelled shutdown can leave players
// on their original waiting tile, so their zone entry will not run again.
function processPits() {
  if (core.Server?.isShuttingDown?.()) return;
  for (const player of stopped) {
    if (!player.isRegistered() || player.isLeavingWorld?.() || !(inside(player, WAITING) || inside(player, ARENA))) {
      stopped.delete(player);
    } else if (inside(player, WAITING) && !gone(player)) {
      enterPit({ player });
    }
  }
  if (present.size) tick();
  if (!present.size && !stopped.size) pitTask?.stop();
}

function startClock() {
  if (pitTask?.isRunning()) return;
  pitTask = new (class extends core.Task {
    execute() { processPits(); }
  })();
  core.TaskManager.submit(pitTask);
}

function enterPit({ player }) {
  if (present.has(player) || player.isLeavingWorld?.() || core.Server?.isShuttingDown?.()) return;
  startClock();
  present.add(player);
  showDisplay(player);
  if (!stopped.delete(player)) api.emitCustomEvent("fight-pits:entered", { player });
}

function leavePit({ player }) {
  if (inside(player, WAITING) || inside(player, ARENA)) return;
  stopped.delete(player);
  forgetPlayer(player);
  // The last two fighters can both leave between passes. With no observer
  // left there would be no further pit tick to retire the live monsters.
  if (state.phase !== "active") return;
  state.participants.delete(player);
  finishEmptyRound();
}

function finishEmptyRound() {
  if (state.phase === "active" && !present.size && !alive().length) endGame(null);
}

function enterArena(event) {
  enterPit(event);
  event.player.getPacketSender().sendPlayerOption(ATTACK_OPTION_SLOT, "Attack", true);
}

function leaveArena(event) {
  const combat = event.player.getCombat?.();
  combat?.setUnderAttack?.(null); // The pit's fight is over: they can enter another game at once.
  combat?.getHitQueue?.()?.clear?.();
  event.player.getPacketSender().sendPlayerOption(ATTACK_OPTION_SLOT, "", false);
  leavePit(event);
}

/** The pit's two hot vent doors, asked before Mor Ul Rek walks a player through one. */
function askDoors(event) {
  if (event.handled) return;
  const { HOT_VENT_DOOR_2: ARENA_DOOR, HOT_VENT_DOOR_3: CITY_DOOR } = core.ObjectIdentifiers;
  if (event.objectId === CITY_DOOR) event.handled = !inside(event.player, WAITING) && Entering.refused(event.player);
  if (event.objectId === ARENA_DOOR) event.handled = arenaShut(event.player);
}

// Fighters are let in by the game, not the door; the arena can only be left between games.
function arenaShut(player) {
  if (inside(player, WAITING)) player.sendMessage("You'll have to wait for the next fight to begin.");
  else if (state.participants.has(player)) player.sendMessage("You can't leave the pit in the middle of a fight.");
  else return false;
  return true;
}

function pitDeath(event) {
  const player = event.player;
  if (!inside(player, ARENA)) return;
  event.handled = true;
  if (state.participants.delete(player)) state.defeatedLevels += player.getSkillManager().getCombatLevel();
  player.moveTo(tile(WAITING_DROP));
}

function keepItemsInPit(event) {
  if (inside(event.player, ARENA)) event.shouldDrop = false;
}

function pitCanAttack(event) {
  const attacker = event.attacker?.getAsPlayer?.();
  const target = event.target?.getAsPlayer?.();
  if (!attacker || !target || !(inside(attacker, ARENA) || inside(target, ARENA))) return;
  event.allow = state.phase === "active" && state.participants.has(attacker) && state.participants.has(target);
}

function describeSafePvp(event) {
  const { attacker, target } = event;
  if (state.phase === "active" && state.participants.has(attacker) && state.participants.has(target)
    && !attacker.getPrivateArea() && !target.getPrivateArea()
    && inside(attacker, ARENA) && inside(target, ARENA)) Object.assign(event, { safe: true, place: "TzHaar Fight Pit" });
}

// TzHaar-Mej-Kah's transcript asks these two prose conditions before offering the toggle.
function fightPitXpEnabled({ player, npcId, text }) {
  if (npcId !== core.NpcIdentifiers.TZHAAR_MEJ_KAH) return null;
  if (/Fight Pit experience gain is .*disabled:/i.test(text)) {
    return player.getAttribute(XP_DISABLED_ATTRIBUTE) === true;
  }
  if (/Fight Pit experience gain is .*enabled:/i.test(text)) {
    return player.getAttribute(XP_DISABLED_ATTRIBUTE) !== true;
  }
  return null;
}

/** Remember which way the "Disable/Enable XP gains?" prompt goes, so its Yes can act. */
function noteXpPrompt({ player, npcId, prompt }) {
  if (npcId !== core.NpcIdentifiers.TZHAAR_MEJ_KAH) return;
  if (prompt !== DISABLE_XP_PROMPT && prompt !== ENABLE_XP_PROMPT) pendingXpToggle.delete(player);
  else pendingXpToggle.set(player, prompt === ENABLE_XP_PROMPT);
}

function chooseXpToggle({ player, npcId, option }) {
  if (npcId !== core.NpcIdentifiers.TZHAAR_MEJ_KAH) return;
  const enable = pendingXpToggle.get(player);
  pendingXpToggle.delete(player);
  if (option === "Yes." && enable !== undefined) player.setAttribute(XP_DISABLED_ATTRIBUTE, !enable);
}

/** No combat experience inside the arena while the toggle is off. */
function blockFightPitXp(event) {
  if (event.player?.getAttribute?.(XP_DISABLED_ATTRIBUTE) !== true || !inside(event.player, ARENA)) return;
  if (COMBAT_SKILLS.some((name) => core.Skill[name] === event.skill)) event.allow = false;
}

// The champion's skull lasts an hour, but goes (Wiki) on a teleport of any kind, a change of
// weapons or armour after leaving the Fight Pits, an overhead prayer, logging out, monster
// damage - and here also on leaving Mor Ul Rek.
function dropChampionSkull({ player }) {
  if (!champions.has(player)) return;
  champions.get(player).stop();
  champions.delete(player);
  player.setSkullIconOverride(null);
}

// No hook marks a teleport as started, so the skull goes as one is checked (one leaving
// Mor Ul Rek takes it anyway). Leaves the decision to the other hooks.
function championTeleports({ player }) {
  dropChampionSkull({ player });
}

// Weapons and armour: any worn slot but the ammunition, changed outside the pits. An item that
// comes by itself isn't put on, so it doesn't cost the skull.
function championChangesGear(event) {
  const { player, slot } = event;
  if (slot === core.Equipment.AMMUNITION_SLOT || inside(player, WAITING) || inside(player, ARENA)) return;
  if (event.unprompted && champions.has(player)) event.allow = false;
  else dropChampionSkull({ player });
}

// Overhead prayers carry a head icon; the check runs as a prayer is switched on.
function championPrays({ player, prayer }) {
  if (prayer?.hint !== undefined && prayer.hint !== NO_HEAD_ICON) dropChampionSkull({ player });
}

function championHitByMonster({ attacker, target }) {
  if (attacker?.isNpc?.() && target?.isPlayer?.()) dropChampionSkull({ player: target.getAsPlayer() });
}

// Runs before the logout save: a fighter logging out or disconnecting forfeits and comes back
// in the waiting room, not mid-fight in the arena.
function leavePitsOnLogout({ player }) {
  stopped.delete(player);
  pendingXpToggle.delete(player);
  dropChampionSkull({ player });
  forgetPlayer(player);
  forfeitFight(player);
  finishEmptyRound();
  if (inside(player, ARENA)) restoreFighter(player);
}

function falling(player) {
  return player.getHitpoints() <= 0 || player.isFinishingDeath?.() || player.isDyingReturn?.();
}

// Safe deaths are excluded from ShutdownDeaths. Change only the saved tile:
// a refused save must leave the live death task in the arena for pitDeath.
function saveFallingFighter({ player, save }) {
  if (stopped.has(player) && core.Server.isShuttingDown() && inside(player, ARENA) && falling(player)) {
    save.setPosition(tile(WAITING_DROP));
  }
}

function shutdown() {
  const players = new Set([...present, ...state.participants]);
  state.phase = "idle";
  state.participants.clear();
  state.defeatedLevels = 0;
  state.ticks = 0;
  entrants.clear();
  for (const npc of state.monsters) api.removeNpc(npc);
  state.monsters.clear();
  for (const player of players) {
    stopped.add(player);
    pendingXpToggle.delete(player);
    dropChampionSkull({ player });
    if (inside(player, ARENA) && !falling(player)) restoreFighter(player);
    else forgetPlayer(player);
  }
}

/**
 * "presets:can-use": the Fight Pits are fought in the player's own gear, so no preset (this server's PvP loadouts) in
 * the waiting room or the arena: one would be fresh kit between or during rounds.
 */
function noPresetsInPits(event) {
  if (!event.player || !(inside(event.player, WAITING) || inside(event.player, ARENA))) return;
  event.allow = false;
  event.message = "Leave the Fight Pits before loading a preset.";
}

function allowBountyHunterWeapons(event) {
  if (inside(event.attacker, ARENA) && inside(event.target, ARENA)) event.allowed = true;
}

module.exports = {
  name: "TzhaarFightPits",
  description: "Adds the TzHaar Fight Pits: a waiting room, player-versus-player rounds against a champion, spawning monsters, gas and an XP toggle.",
  members: true,
  WAITING, ARENA, FOES_VARP, MIN_PLAYERS,
  _test: {
    enterArena, leaveArena, ATTACK_OPTION_SLOT, endGame, dropChampionSkull, forfeitFight, restoreFighter,
    championTeleports, championChangesGear, championPrays, championHitByMonster, processPits,
    fightPitXpEnabled, noteXpPrompt, chooseXpToggle, blockFightPitXp, XP_DISABLED_ATTRIBUTE,
    TOKKUL_OWED_ATTRIBUTE,
    isChampion: (player) => champions.has(player),
    state,
  },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.persistAttribute(XP_DISABLED_ATTRIBUTE, false);
    pluginApi.persistAttribute(TOKKUL_OWED_ATTRIBUTE, 0);
    pluginApi.onNpcDialogueCondition(fightPitXpEnabled);
    pluginApi.onCustomEvent("npc-dialogue:menu", noteXpPrompt);
    pluginApi.onCustomEvent("npc-dialogue:choice", chooseXpToggle);
    pluginApi.onCanGainExperience(blockFightPitXp);
    pluginApi.onZoneEnter(WAITING, enterPit);
    pluginApi.onZoneEnter(WAITING, collectTokkul);
    pluginApi.onZoneExit(WAITING, leavePit);
    pluginApi.onZoneEnter(ARENA, enterArena);
    pluginApi.onZoneExit(ARENA, leaveArena);
    pluginApi.onZoneExit(TZHAAR, dropChampionSkull);
    pluginApi.onBeforeObjectInteraction(askDoors);
    pluginApi.onPlayerDeath(pitDeath);
    pluginApi.onShouldDropItemsOnDeath(keepItemsInPit);
    pluginApi.onCanAttack(pitCanAttack);
    pluginApi.onCustomEvent("bounty-hunter:weapon-area", allowBountyHunterWeapons);
    pluginApi.onCustomEvent("combat:safe-pvp", describeSafePvp);
    pluginApi.onCustomEvent("presets:can-use", noPresetsInPits);
    pluginApi.onServerShutdown(shutdown);
    pluginApi.onCustomEvent("persistence:snapshot", saveFallingFighter);
    pluginApi.onCustomEvent("gameframe:ready", redrawPit);
    pluginApi.onPlayerLogout(leavePitsOnLogout);
    pluginApi.onPlayerDisconnect(leavePitsOnLogout);
    pluginApi.onCanTeleport(championTeleports);
    pluginApi.onCanEquip(championChangesGear);
    pluginApi.onCanUnequip(championChangesGear);
    pluginApi.onPrayerDisabled(championPrays);
    pluginApi.onCombatHitResolved(championHitByMonster);
  },
};
