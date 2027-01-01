"use strict";

const Interactions = require("./Interactions.BountyHunter");

/**
 * Getting into and out of Daimon's Crater (https://oldschool.runescape.wiki/w/Bounty_Hunter,
 * Transcript:Bounty_Hunter_portal, Transcript:Corrupted_Warrior_(Bounty_Hunter)):
 *
 * - the portal in Ferox Enclave asks "Teleport to Bounty Hunter?" and puts the player in Fort
 *   Daimon; it needs combat level 32 (no play-time requirement here). The first time, the Corrupted Warrior
 *   outside gives the rules instead (14 June 2023). The crater's portal asks "Leave Bounty
 *   Hunter?" and goes back to Ferox. Every world here counts as a Bounty Hunter world;
 * - the fort's Arena gates (Enter) put the player on a random demonic sigil in the arena, once
 *   their coffer holds the minimum deposit and the other units agree ("bounty-hunter:can-enter");
 *   the arena's Exit gates lead back into the fort, though not while dying or straight after a
 *   special attack (7 June 2023);
 * - where a world mode shuts the minigame ("minigame:closed"), the Ferox portal and the arena gates refuse. Whoever is
 *   already in the crater can still leave.
 *
 * Refusal messages other than the transcripts' are our wording.
 */

const MIN_COMBAT_LEVEL = 32;
// ponytail: the Wiki's PvP world rule says "a few seconds" after a special attack; 3 s here.
const SPECIAL_EXIT_DELAY_TICKS = 5;
const SPAWN_SEARCH_RADIUS = 2;
const SPAWN_MAX_RADIUS = 10;
const RULES_ATTRIBUTE = "bounty-hunter:rules-accepted";
const VARBIT_ARENA_ENTER_WARNING = "bh_arena_enter_warning";

const RULES = [
  "Excuse me! This area is different than the rest of the Wilderness, are you sure you understand the rules?",
  "I can tell you everything you need to know, but if you're in a rush then be warned my overlords will NOT be happy if they find you to be fighting with no honour.",
  "Just don't go doing anything silly like selling your soul to your opponent else there will be big trouble!",
];

let api;
let core;
let bh;
const spawnTiles = new Map();

function tile({ x, y }) {
  return new core.Location(x, y, 0);
}

function inCraterBox(location) {
  return bh.isArenaTile(location) || bh.isLobbyTile(location);
}

/** "minigame:closed" { player, minigame, closed }: a world mode may shut a minigame (the leagues' Bounty Hunter). */
function closedRefusal(player) {
  const shut = { player, minigame: "bounty-hunter", closed: false };
  api.emitCustomEvent("minigame:closed", shut);
  return shut.closed ? "Bounty Hunter is disabled on this world." : null;
}

function portalRefusal(player) {
  const closed = closedRefusal(player);
  if (closed) return closed;
  if (player.getSkillManager().getCombatLevel() < MIN_COMBAT_LEVEL) {
    return `You need a combat level of at least ${MIN_COMBAT_LEVEL} to enter Bounty Hunter.`;
  }
  return null;
}

function syncRules({ player }) {
  if (player.getAttribute(RULES_ATTRIBUTE) === true) player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(VARBIT_ARENA_ENTER_WARNING), 1);
}

function acceptRules(player) {
  player.setAttribute(RULES_ATTRIBUTE, true);
  syncRules({ player });
}

function rules(player) {
  const { DialogueChainBuilder, NpcDialogue, ActionDialogue, NpcIdentifiers } = core;
  const chain = new DialogueChainBuilder();
  RULES.forEach((line, index) => chain.add(new NpcDialogue(index, NpcIdentifiers.CORRUPTED_WARRIOR_3, line)));
  chain.add(new ActionDialogue(RULES.length, {
    execute: () => Interactions.ask(player, "Buying or selling kills within Bounty Hunter is against the rules.",
      "Yes, I acknowledge these rules.", () => acceptRules(player),
      "No.", () => {}),
  }));
  Interactions.show(player, chain);
}

function enterFromFerox(player) {
  const refusal = portalRefusal(player);
  if (refusal) {
    player.sendMessage(refusal);
    return;
  }
  if (player.getAttribute(RULES_ATTRIBUTE) !== true) {
    rules(player);
    return;
  }
  Interactions.ask(player, "Teleport to Bounty Hunter?",
    "Yes", () => { if (!portalRefusal(player)) player.moveTo(tile(bh.CRATER.lobbyArrival)); },
    "No", () => {});
}

function leaveToFerox(player) {
  Interactions.ask(player, "Leave Bounty Hunter?",
    "Yes", () => player.moveTo(tile(bh.CRATER.feroxArrival)),
    "No", () => {});
}

function usePortal({ player, objectId }) {
  if (!Interactions.free(player)) return;
  const { BOUNTY_HUNTER_PORTAL, BOUNTY_HUNTER_PORTAL_2 } = core.ObjectIdentifiers;
  if (objectId === BOUNTY_HUNTER_PORTAL) enterFromFerox(player);
  else if (objectId === BOUNTY_HUNTER_PORTAL_2) leaveToFerox(player);
  else return false;
}

/** The coffer (Agent B's) and any other unit may refuse; an unanswered query lets the player in. */
function arenaRefusal(player) {
  const closed = closedRefusal(player);
  if (closed) return closed;
  const deposit = { player, amount: null };
  const coffer = { player, balance: null };
  api.emitCustomEvent("bounty-hunter:minimum-deposit", deposit);
  api.emitCustomEvent("bounty-hunter:coffer-balance", coffer);
  if (deposit.amount != null && coffer.balance != null && coffer.balance < deposit.amount) {
    return `You need at least ${deposit.amount.toLocaleString("en-GB")} coins in your coffer to enter the arena.`;
  }
  const request = { player, allowed: true, reason: null };
  api.emitCustomEvent("bounty-hunter:can-enter", request);
  return request.allowed === false ? request.reason ?? "You can't enter the arena right now." : null;
}

/** For Teleport to Target from the lobby, which lands in the arena without the gates. */
function answerArenaRefusal(request) {
  request.reason ??= arenaRefusal(request.player);
}

/** Tile clipping alone misses the empty pockets enclosed by the sigils' claw objects. */
function spawnTile() {
  const { Misc, RegionManager, RsmodRouteFinding } = core;
  const sigil = Misc.randomElement(bh.CRATER.sigils);
  let open = spawnTiles.get(sigil);
  if (!open) {
    const exits = bh.CRATER.exits.map((exit) => ({
      x: exit.x + Math.sign(exit.x - exit.to.x) * 2,
      y: exit.y + Math.sign(exit.y - exit.to.y) * 2,
    }));
    const routes = new RsmodRouteFinding();
    open = [];
    for (let radius = SPAWN_SEARCH_RADIUS; open.length === 0 && radius <= SPAWN_MAX_RADIUS; radius++) {
      for (let dx = -radius; dx <= radius + 1; dx++) {
        for (let dy = -radius; dy <= radius + 1; dy++) {
          const x = sigil.x + dx, y = sigil.y + dy;
          if (!bh.isArenaTile({ x, y }) || RegionManager.getClipping(x, y, 0, null) !== 0) continue;
          if (exits.some((exit) => routes.findRoute({ level: 0, srcX: x, srcY: y, srcSize: 1,
            destX: exit.x, destY: exit.y, moveNear: false }).success)) open.push({ x, y });
        }
      }
    }
    if (open.length === 0) throw new Error(`No open Bounty Hunter spawn beside ${sigil.x},${sigil.y}`);
    spawnTiles.set(sigil, open);
  }
  return tile(Misc.randomElement(open));
}

function enterArena({ player, location }) {
  if (!inCraterBox(location)) return false;
  if (!Interactions.free(player)) return;
  const refusal = arenaRefusal(player);
  if (refusal) {
    player.sendMessage(refusal);
    return;
  }
  player.moveTo(spawnTile());
}

function exitArena({ player, location }) {
  if (!inCraterBox(location)) return false;
  if (player.isDyingReturn?.()) return;
  if (core.World.getProcessCycle() - (bh.lastSpecialAt.get(player) ?? -Infinity) < SPECIAL_EXIT_DELAY_TICKS) {
    player.sendMessage("You can't leave so soon after using a special attack.");
    return;
  }
  const distance = (exit) => Math.abs(exit.x - location.x) + Math.abs(exit.y - location.y);
  const exit = bh.CRATER.exits.reduce((best, next) => (distance(next) < distance(best) ? next : best));
  player.moveTo(tile(exit.to));
}

module.exports = function attachEntry(pluginApi, state) {
  api = pluginApi;
  core = pluginApi.core;
  bh = state;
  spawnTiles.clear();
  api.persistAttribute(RULES_ATTRIBUTE, false);
  api.onPlayerLogin(syncRules);
  api.onObjectInteraction("Bounty Hunter portal", { Enter: usePortal });
  api.onObjectInteraction("Arena", { Enter: enterArena, Exit: exitArena });
  api.onCustomEvent("bounty-hunter:arena-refusal", answerArenaRefusal);
};

Object.assign(module.exports, { spawnTile, exitArena, _test: { portalRefusal, arenaRefusal, spawnTile, RULES_ATTRIBUTE } });
