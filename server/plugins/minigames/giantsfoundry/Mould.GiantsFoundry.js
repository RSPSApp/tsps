"use strict";

/**
 * The mould jig and its setup interface (718).
 *
 * The parts, their levels and their stats are the cache's own: enums 4373 (forte), 4374 (blade)
 * and 4375 (tip) list each part's struct, which carries its name (param 1621), Smithing level
 * (1622) and stats on the Broad-Narrow (1625), Heavy-Light (1626) and Spiked-Flat (1627)
 * axes. The client's scripts read the same data; the server checks a pick as script 6100 does
 * (bought and high enough level) and echoes it into the selection varbits (rsprox captures:
 * each click is answered with its varbit on the same tick).
 *
 * - Tabs: side_menu (718:12) sub / 9 is the tab, 0 forte, 1 blade, 2 tip.
 * - Parts: content (718:9) sub / 17 + 1 is the part's index in the tab's enum (script 6098).
 * - Set (718:6) needs all three parts and a commission; it sets the jig up (mould_state 0 -> 1).
 */

const Shared = require("./Shared.GiantsFoundry");

const TABS = [
  { varbit: Shared.VARBIT.MOULD_FORTE, enumId: 4373, firstLocked: 4297, unlockFirst: Shared.VARBIT.UNLOCK_FORTE_FIRST },
  { varbit: Shared.VARBIT.MOULD_BLADE, enumId: 4374, firstLocked: 4308, unlockFirst: Shared.VARBIT.UNLOCK_BLADE_FIRST },
  { varbit: Shared.VARBIT.MOULD_TIP, enumId: 4375, firstLocked: 4319, unlockFirst: Shared.VARBIT.UNLOCK_TIP_FIRST },
];
/** Five moulds of each kind are bought from Kovac (script 6099); the rest are there from the start. */
const LOCKED_PER_TAB = 5;

const PARAM = { NAME: 1621, LEVEL: 1622, BROAD: 1625, HEAVY: 1626, SPIKED: 1627 };
/** Commission words (enum 4372): 1-3 read an axis' negative end, 4-6 its positive end. */
const WORD_AXIS = [null, PARAM.BROAD, PARAM.HEAVY, PARAM.SPIKED, PARAM.BROAD, PARAM.HEAVY, PARAM.SPIKED];

const COMPONENT = { RESET: 5, SET: 6, CONTENT: 9, SIDE_MENU: 12 };
const SIDE_MENU_PER_TAB = 9;
const CONTENT_PER_PART = 17;
const SIDE_MENU_LAST = 63;
const CONTENT_LAST = 544;
const IF_EVENT_OP1 = 1 << 1;
const SCRIPT_MAINMODAL_OPEN = 2524;

const MESSAGE = {
  NO_COMMISSION: "You need a commission before you can set up the mould.",
  TALK_TO_KOVAC: "Maybe I should talk with Kovac first before messing around with anything.",
};

let parts = null;

/** Each tab's parts by index (1-based, as the enums and selection varbits count them). */
function allParts() {
  if (parts) return parts;
  const { CacheDefinitions } = Shared.core();
  parts = TABS.map((tab) => {
    const byIndex = new Map();
    for (const [index, structId] of CacheDefinitions.getEnumValues(tab.enumId)) {
      const params = CacheDefinitions.getStructParams(Number(structId));
      byIndex.set(Number(index), {
        index: Number(index),
        structId: Number(structId),
        name: String(params.get(PARAM.NAME) ?? ""),
        level: Number(params.get(PARAM.LEVEL)) || 1,
        stats: {
          [PARAM.BROAD]: Number(params.get(PARAM.BROAD)) || 0,
          [PARAM.HEAVY]: Number(params.get(PARAM.HEAVY)) || 0,
          [PARAM.SPIKED]: Number(params.get(PARAM.SPIKED)) || 0,
        },
      });
    }
    return byIndex;
  });
  return parts;
}

function part(tab, index) {
  return allParts()[tab]?.get(index) ?? null;
}

/** The unlock varbit a bought mould sets, or null for a part every player has (script 6099). */
function unlockVarbit(tab, structId) {
  const spec = TABS[tab];
  const offset = structId - spec.firstLocked;
  return offset >= 0 && offset < LOCKED_PER_TAB ? spec.unlockFirst + offset : null;
}

function isUnlocked(player, tab, structId) {
  const varbit = unlockVarbit(tab, structId);
  return varbit === null || Shared.get(player, varbit) !== 0;
}

/** Script 6100: a part can be picked once bought and with the Smithing level for it. */
function canUse(player, tab, candidate) {
  return candidate !== null && isUnlocked(player, tab, candidate.structId)
    && Shared.currentLevel(player, "SMITHING") >= candidate.level;
}

/** Script 6105: one part's score for one commission word. */
function wordScore(candidate, word) {
  const axis = WORD_AXIS[word];
  if (!axis || !candidate) return 0;
  const value = candidate.stats[axis];
  if (word <= 3) return value < 0 ? -value : 0;
  return value > 0 ? value : 0;
}

/** The mould's score for the commission: every selected part's match with both words. */
function score(selection, words) {
  let total = 0;
  for (let tab = 0; tab < TABS.length; tab++) {
    const candidate = part(tab, selection[tab]);
    for (const word of words) total += wordScore(candidate, word);
  }
  return total;
}

function eligibleSelection(player, selection) {
  return selection.every((index, tab) => canUse(player, tab, part(tab, index)));
}

/** The Smithing level a mould asks for: its highest part's. */
function levelOf(selection) {
  return Math.max(...selection.map((index, tab) => part(tab, index)?.level ?? 0));
}

function selectionOf(player) {
  return TABS.map((tab) => Shared.get(player, tab.varbit));
}

function playerScore(player) {
  const words = [Shared.get(player, Shared.VARBIT.COMMISSION_WORD_1), Shared.get(player, Shared.VARBIT.COMMISSION_WORD_2)];
  return score(selectionOf(player), words);
}

function clearSelection(player) {
  for (const tab of TABS) Shared.set(player, tab.varbit, 0);
}

function hasCommission(player) {
  return Shared.get(player, Shared.VARBIT.COMMISSION_WORD_1) !== 0;
}

const MAIN = (161 << 16) | 16;
const BUSY = 12393;
const sessions = new Map();

function retire({ player }) {
  const visit = sessions.get(player);
  if (!visit) return;
  sessions.delete(player);
  const sender = player.getPacketSender();
  if (visit.busy && sender.getBusyWrites() === visit.writes) sender.sendVarbit(BUSY, 0);
  if (visit.mount) sender.closeSubInterfaceMount(visit.mount);
  if (player.getInterfaceId() === Shared.INTERFACE.MOULD && player.getInterfaceOpens() === visit.opens
      && !sender.getSubInterfaceAt(MAIN)) player.setInterfaceId(-1);
}

function closed({ player, interfaceId }) {
  if (interfaceId === Shared.INTERFACE.MOULD) retire({ player });
}

function shutdown() {
  for (const player of sessions.keys()) retire({ player });
}

function current(player) {
  const visit = sessions.get(player);
  if (!visit) return;
  const sender = player.getPacketSender();
  if (player.getInterfaceId() !== Shared.INTERFACE.MOULD || sender.getSubInterfaceAt(MAIN) !== visit.mount
      || !Shared.inRoom(player.getLocation()) || !Shared.atStation(player, visit)
      || visit.state !== Shared.get(player, Shared.VARBIT.MOULD_STATE)) return retire({ player });
  return visit;
}

function input({ player, packet }) {
  if (!sessions.has(player)) return;
  if (["move", "emote", "inventory_action", "interface_close"].includes(packet.type)
      || (packet.type === "movement_input" && packet.active)) retire({ player });
  else current(player);
}

function clicked({ player, action, clickedMount }) {
  const visit = current(player);
  return visit && action === 1 && (clickedMount === undefined || clickedMount === (visit.mount ?? null));
}

function open(player) {
  retire({ player });
  const sender = player.getPacketSender();
  const group = Shared.INTERFACE.MOULD;
  const busy = !sender.getVarbit(BUSY);
  if (busy) sender.sendVarbit(BUSY, 1);
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -3]);
  sender.sendInterface(group);
  sessions.set(player, { ...Shared.station(player), busy, mount: sender.getSubInterfaceAt(MAIN),
    state: Shared.get(player, Shared.VARBIT.MOULD_STATE) });
  sender.sendInterfaceFlagsRange((group << 16) | COMPONENT.SIDE_MENU, 0, SIDE_MENU_LAST, IF_EVENT_OP1);
  sender.sendInterfaceFlagsRange((group << 16) | COMPONENT.CONTENT, 0, CONTENT_LAST, IF_EVENT_OP1);
}

/** Asks whether the player may set up a mould; Sleeping Giants can also have them refuse to do it again (`refusal`). */
function access(player) {
  const request = { player, allowed: true, refusal: null };
  Shared.api().emitCustomEvent("giants-foundry:mould-access", request);
  return { ...request, allowed: Shared.questComplete(player) && request.allowed };
}

function canSetup(player) {
  return access(player).allowed;
}

function setupJig({ player }) {
  const { allowed, refusal, expression } = access(player);
  if (!allowed || refusal) {
    Shared.playerSays(player, allowed ? refusal : MESSAGE.TALK_TO_KOVAC, expression);
    return;
  }
  open(player);
}

/** "Check" on a jig already set up shows the setup again (no capture of this option). */
function checkJig({ player }) {
  if (!canSetup(player)) return false;
  if (require("./Crucible.GiantsFoundry").flowing(player)) return true;
  open(player);
  return true;
}

function selectTab(event) {
  const { player, slot } = event;
  if (!clicked(event)) return;
  if (!Number.isInteger(slot) || slot % SIDE_MENU_PER_TAB) return;
  const tab = slot / SIDE_MENU_PER_TAB;
  if (tab < 0 || tab >= TABS.length) return;
  Shared.set(player, Shared.VARBIT.MOULD_TAB, tab);
}

function selectPart(event) {
  const { player, slot } = event;
  if (!clicked(event) || Shared.get(player, Shared.VARBIT.MOULD_STATE) !== 0) return;
  const tab = Shared.get(player, Shared.VARBIT.MOULD_TAB);
  if (!Number.isInteger(slot) || slot < 0 || slot % CONTENT_PER_PART) return;
  const index = slot / CONTENT_PER_PART + 1;
  const candidate = part(tab, index);
  if (!canUse(player, tab, candidate)) return;
  Shared.set(player, TABS[tab].varbit, index);
}

function reset(event) {
  const { player } = event;
  if (!clicked(event) || (event.slot ?? -1) !== -1 || Shared.get(player, Shared.VARBIT.MOULD_STATE) !== 0) return;
  clearSelection(player);
}

function setMould(event) {
  const { player } = event;
  if (!clicked(event) || (event.slot ?? -1) !== -1 || !canSetup(player)) return;
  // Check opens the screen on a jig that is set already, where Set only closes it.
  if (Shared.get(player, Shared.VARBIT.MOULD_STATE) !== 0) {
    player.getPacketSender().sendInterfaceRemoval();
    return;
  }
  if (!hasCommission(player)) {
    player.getPacketSender().sendInterfaceRemoval();
    Shared.statement(player, MESSAGE.NO_COMMISSION);
    return;
  }
  const selection = selectionOf(player);
  if (!eligibleSelection(player, selection)) return;
  Shared.set(player, Shared.VARBIT.MOULD_STATE, 1);
  player.getPacketSender().sendInterfaceRemoval();
  Shared.step(player, "mould-set");
}

module.exports = function attachMould(api) {
  const group = Shared.INTERFACE.MOULD << 16;
  Shared.onTick(current);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("player:interaction-cleared", retire);
  api.onCustomEvent("player:death-announce", retire);
  api.onCustomEvent("giants-foundry:leave", retire);
  api.onPlayerLogout(retire);
  api.onServerShutdown(shutdown);
  api.onObjectInteraction("Mould jig (Empty)", { Setup: setupJig });
  api.onObjectInteraction("Mould jig (Setup)", { Check: checkJig });
  api.onInterfaceActionButton(group | COMPONENT.SIDE_MENU, selectTab);
  api.onInterfaceActionButton(group | COMPONENT.CONTENT, selectPart);
  api.onInterfaceActionButton(group | COMPONENT.RESET, reset);
  api.onInterfaceActionButton(group | COMPONENT.SET, setMould);
};

/** The screen's parts, as a client clicks them. */
const SCREEN = { tabs: COMPONENT.SIDE_MENU, list: COMPONENT.CONTENT, set: COMPONENT.SET, slotsPerTab: SIDE_MENU_PER_TAB, slotsPerPart: CONTENT_PER_PART };

Object.assign(module.exports, {
  SCREEN, TABS, allParts, part, unlockVarbit, isUnlocked, wordScore, score, selectionOf, playerScore, clearSelection,
  eligibleSelection, levelOf, hasCommission, MESSAGE,
});
