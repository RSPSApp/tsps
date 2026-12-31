/**
 * The Soul Wars lobby, as recorded (rsprox 229/00668, 227/00078, 00129, 00079; soul-wars.json
 * `lobby`):
 * - the Soul Wars Portals in Edgeville and the Ferox Enclave bring players to the Nomad's camp
 *   (ours: not during combat with another player, EnteringInCombat.js);
 *   the leave portal asks "Where would you like to go?" (Edgeville / Ferox Enclave / Nowhere);
 * - the waiting-area barrier lets players in (not "while wearing something on your back") and out
 *   ("Are you sure you want to leave?");
 * - the lobby HUD (434) shows "N/20" below the minimum and the count above it, with the
 *   countdown; it runs 290 ticks once 20 wait, with "The next Soul Wars game will start shortly."
 *   20 ticks before the start.
 * Wiki: total level 500 and combat 40 to play, after the Nomad's demonstration; food, potions and followers aren't allowed in
 * the waiting area, nor are the poisoned. World config `SoulWars:minPlayers` lowers the minimum
 * for small worlds.
 */
const Common = require("./Common.SoulWars");
const Sessions = require("./Sessions.SoulWars");
const Match = require("./Match.SoulWars");
const Entering = require("../../combat/EnteringInCombat");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");

const MIN_PLAYERS_CONFIG = "SoulWars:minPlayers";
const PORTAL_SOUND = 200;
const LEAVE_PORTAL = "soul_wars_leave_soulwars_portal";
const WAITING_BARRIER = "soul_wars_main_waiting_area_barrier";
const ENTRY_PORTALS = ["soul_wars_edgeville_portal", "soul_wars_enclave_portal"];

/** Players with the lobby HUD up. */
const hud = new Map();
/** The lobby's registered Area (so only its own players are looked at). */
let lobbyArea = null;
/** Who's in the lobby (the area's players; a test can swap it). */
const source = { players: () => lobbyArea?.getPlayers?.() ?? [] };
let countdown = null;

/** Never request more players than the world can register. */
function minPlayers() {
  const configured = Number(Common.api.getPluginConfig?.(MIN_PLAYERS_CONFIG, Common.data.minPlayers));
  const requested = Number.isFinite(configured) ? Math.floor(configured) : Common.data.minPlayers;
  return Math.max(Common.data.minPlayersFloor, Math.min(Common.core.World.getPlayers().capacityReturn() - 1, requested));
}

function locId(name) {
  return Common.core.CacheDefinitions.getLocId(name);
}

function inLobby(player) {
  const at = player.getLocation();
  return at.getZ() === 0 && Common.inBox(at, Common.data.lobby.bounds);
}

function waiting(player) {
  const at = player.getLocation();
  return at.getZ() === 0 && Common.inBox(at, Common.data.lobby.waiting) && !Match.gameOf(player);
}

/** Wiki, Snow: snow cannot fall in Soul Wars' waiting area or in a game ("snow:allowed" from the holiday toys). */
function noSnow(request) {
  if (Match.gameOf(request.player) || (request.location.getZ() === 0 && Common.inBox(request.location, Common.data.lobby.waiting))) request.allowed = false;
}

function waitingPlayers() {
  return [...source.players()].filter((player) => player?.isRegistered?.() && waiting(player) && Sessions.available(player) && !player.getMovementQueue?.().isMovementBlocked?.());
}

function enterPortal({ player, object }) {
  if (!ENTRY_PORTALS.some((name) => locId(name) === object?.getId())) return false;
  if (!Sessions.available(player) || Entering.refused(player)) return true;
  player.moveTo(Common.toLocation(Common.data.lobby.arrive));
  player.getPacketSender().sendSound?.(PORTAL_SOUND, 100, 0);
  player.getPacketSender().sendSong?.(Common.data.music.lobby);
  return true;
}

function leaveTo(player, where) {
  closeHud(player);
  player.moveTo(Common.toLocation(Common.data.lobby[where]));
  player.getPacketSender().sendSound?.(PORTAL_SOUND, 100, 0);
}

function ask(player, title, ...options) {
  const sender = player.getPacketSender();
  Sessions.retire({ player });
  const owner = { prompt: true };
  const beforeSelect = () => Sessions.take(player, owner) && inLobby(player) && !Match.gameOf(player);
  if (sender.withChatboxOwner(owner, () =>
    Common.core.MultiChatboxPrompt.showPrompt("Soul Wars", player, title, options, beforeSelect))) {
    Sessions.track(owner, player);
  }
}

function leavePortal({ player, object, option }) {
  if (object?.getId() !== locId(LEAVE_PORTAL)) return false;
  if (!Sessions.available(player) || !inLobby(player) || Match.gameOf(player)) return true;
  if (option?.toLowerCase() === "edgeville") return leaveTo(player, "edgeville"), true;
  if (option?.toLowerCase() === "ferox enclave") return leaveTo(player, "ferox"), true;
  ask(player, Common.message("leavePortal"),
    "Edgeville.", () => leaveTo(player, "edgeville"),
    "Ferox Enclave.", () => leaveTo(player, "ferox"),
    "Nowhere.", () => {});
  return true;
}

/** Nomad checks the same minimum levels as the waiting area. */
function meetsLevels(player) {
  const { entry } = Common.data;
  const totalLevel = player.getSkillManager().getTotalLevel?.() ?? Infinity;
  const combat = player.getSkillManager().getCombatLevel?.() ?? 126;
  return totalLevel >= entry.totalLevel && combat >= entry.combat;
}

function refusal(player) {
  if (!meetsLevels(player)) return Common.message("requirements");
  if (!require("./Tutorial.SoulWars").finished(player)) return Common.message("needTutorial");
  if (require("./Supplies.SoulWars").banned(player)) return Common.message("banned");
  if ((player.getPoisonDamage?.() ?? 0) > 0) return Common.message("poisoned");
  return restrictedItems(player);
}

/** A cape, food, potions or a follower: kept out of the waiting area and the demonstration. */
function restrictedItems(player) {
  const cape = player.getEquipment().getItems?.()[1];
  if (cape && cape.getId() > 0) return Common.message("backSlot");
  const restricted = player.getInventory().getValidItems?.().some((item) => {
    const actions = Common.core.CacheDefinitions.getItem(item.getId())?.inventoryActions ?? [];
    return actions.includes("Eat") || actions.includes("Drink");
  });
  if (restricted) return Common.message("restricted");
  if (HiddenPets.refuses(Common.api, player) || HiddenPets.carried(Common.api, player)) return Common.message("follower");
  return null;
}

/**
 * The waiting-area barrier, in the east wall of the area: in from the east, and out (after asking)
 * from inside, through the barrier's tile to the lobby side (227/00078: (2199,2841) to (2200,2842)).
 */
function barrier({ player, object }) {
  if (object?.getId() !== locId(WAITING_BARRIER)) return false;
  if (!Sessions.available(player) || Match.gameOf(player)) return true;
  const [bx, by] = Common.data.lobby.barrier;
  if (waiting(player)) {
    ask(player, Common.message("leaveWaiting"),
      // The game can start while the question is open; Yes then must not walk them out of it.
      "Yes.", () => { if (waiting(player)) player.moveTo(new Common.core.Location(bx + 1, by, 0)); },
      "No.", () => {});
    return true;
  }
  const refused = refusal(player);
  if (refused) {
    player.sendMessage(refused);
    return true;
  }
  player.moveTo(new Common.core.Location(bx - 1, by, 0));
  return true;
}

function countdownText(left) {
  for (const [from, label] of [[200, "3 minutes"], [150, "2 minutes"], [100, "1 minute"], [50, "30 seconds"]]) {
    if (left >= from) return label;
  }
  return "10 seconds";
}

function openHud(player) {
  const target = Common.component("toplevel_osrs_stretch:overlay_hud");
  const sender = player.getPacketSender();
  if (sender.getSubInterfaceAt?.(target) || (!sender.getSubInterfaceAt && hud.has(player))) return;
  sender.sendSubInterface(target, Common.core.CacheDefinitions.getInterfaceId("soul_wars_lobby"), 1);
  hud.set(player, sender.getSubInterfaceAt?.(target));
}

function closeHud(player) {
  const mount = hud.get(player);
  hud.delete(player);
  if (mount) player.getPacketSender().closeSubInterfaceMount(mount);
}

function tick() {
  const min = minPlayers();
  const queued = waitingPlayers();
  if (!Match.current && queued.length >= min && countdown === null) countdown = Common.data.countdownTicks;
  if (countdown !== null && (queued.length < min || Match.current)) countdown = null;
  if (countdown !== null) {
    countdown--;
    if (countdown === Common.data.shortlyAt) for (const player of queued) player.sendMessage(Common.message("shortly"));
    if (countdown <= 0) {
      countdown = null;
      // Whatever they've put on or picked up while waiting is checked again (a cape would be lost).
      const ready = queued.filter((player) => {
        const refused = refusal(player);
        if (refused) player.sendMessage(refused);
        return !refused;
      });
      if (ready.length >= min) {
        for (const player of ready) {
          Sessions.retire({ player });
          closeHud(player);
        }
        new Match.Game(ready).start();
      }
    }
  }
  const players = queued.length >= min ? String(queued.length) : `${queued.length}/${min}`;
  const time = countdown === null ? "-" : countdownText(countdown);
  for (const player of source.players()) {
    if (!player?.isRegistered?.()) continue;
    if (!inLobby(player) || Match.gameOf(player)) {
      closeHud(player);
      continue;
    }
    openHud(player);
    Common.text(player, "soul_wars_lobby:players_text", players);
    Common.text(player, "soul_wars_lobby:time_text", time);
  }
}

function shutdown() {
  countdown = null;
  for (const player of hud.keys()) closeHud(player);
}

function forget({ player }) {
  closeHud(player);
}

function lobbyAreaClass() {
  return class SoulWarsLobby extends Common.core.Area {
    getName() {
      return "Soul Wars lobby";
    }

    /** The waiting area alone: a pet still follows round Nomad's camp. */
    hidesFollowers(player) {
      return waiting(player);
    }

    followerRefusal = Common.message("follower");

    postEnter(mobile) {
      if (mobile.isPlayer?.()) openHud(mobile.getAsPlayer());
    }

    postLeave(mobile) {
      if (!mobile.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      Sessions.retire({ player });
      closeHud(player);
    }
  };
}

function allowBountyHunterWeapons(event) {
  const game = Match.gameOf(event.attacker);
  if (game && !game.over && event.attacker.getPrivateArea() === game.area
    && event.target.getPrivateArea() === game.area) event.allowed = true;
}

function describeSafePvp(event) {
  const { attacker, target } = event;
  const game = Match.gameOf(attacker);
  if (game && !game.over && Match.gameOf(target) === game
    && game.area.contains(attacker.getLocation()) && game.area.contains(target.getLocation())
    && attacker.getArea() === game.area && target.getArea() === game.area
    && attacker.getPrivateArea() === game.area && target.getPrivateArea() === game.area) Object.assign(event, { safe: true, place: "Soul Wars" });
}

function attachLobby(api) {
  const [x0, y0, x1, y1] = Common.data.lobby.bounds;
  lobbyArea = new (lobbyAreaClass())([new Common.core.Boundary(x0, x1, y0, y1, 0)]);
  api.registerArea(lobbyArea);
  api.onObjectInteraction("Soul Wars Portal", { Enter: enterPortal });
  api.onObjectInteraction("Portal", { Enter: leavePortal, Edgeville: leavePortal, "Ferox Enclave": leavePortal });
  api.onObjectInteraction("Barrier", { Pass: barrier });
  api.onPlayerLogout(forget);
  api.onServerShutdown?.(shutdown);
  api.onCustomEvent("bounty-hunter:weapon-area", allowBountyHunterWeapons);
  api.onCustomEvent("combat:safe-pvp", describeSafePvp);
  api.onCustomEvent("snow:allowed", noSnow);
  Common.every(tick);
}

module.exports = { attachLobby, tick, meetsLevels, refusal, restrictedItems, barrier, countdownText, waitingPlayers, minPlayers, source };
