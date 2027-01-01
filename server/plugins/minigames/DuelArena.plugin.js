/**
 * The Emir's Arena: Challenge, the Legacy Duel's two screens and its stakes, and the parts in duelarena/.
 *
 * A Legacy Duel as captured (rsprox 1591-1604, rev 225.1, October 2024; sixteen duels): "Challenging X...", and
 * Challenge back opens the options (pvp_arena_legacyduel_options) for both. An option is changed by either: the
 * other reads "Duel Option change - <name> ON!" and that they should check. Accepting is refused for 3 ticks after a
 * change; once both have accepted, what the options can't be fought with is said on the screen, or the confirm screen
 * (pvp_arena_legacyduel_confirm) opens, whose accept waits 4 ticks. Closing either cancels the challenge for both. The
 * fight is LegacyFight.DuelArena.js, what the options allow LegacyRules.DuelArena.js.
 * The stakes are this server's own (DuelStaking): live has had none since 2022, and its screens show without them.
 */
const { shutRemoteSupplies, PRESETS_AND_RARES } = require("../interface/RemoteSupplies");
const WindowItems = require("../interface/WindowItems");
const { CombatFactory } = require("../../src/main/typescript/elvarg/game/content/combat/CombatFactory");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Boundary } = require("../../src/main/typescript/elvarg/game/model/Boundary");
const { World } = require("../../src/main/typescript/elvarg/game/World");
const { DuelRule, DuelState } = require("../../src/main/typescript/elvarg/game/content/Duelling");
const { WORLD_ZONE_BOUNDARIES } = require("../../src/main/typescript/elvarg/game/definition/WorldDefinition");
const { PlayerStatus } = require("../../src/main/typescript/elvarg/game/model/PlayerStatus");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { FLAG_OP1, TYPE_GRAPHIC, TYPE_TEXT, createWidgetGroup } = require("../interface/widgetGroup");
const { EQUIPMENT_SLOTS, addEquipmentWidgets } = require("../modes/pvp/PresetsWidget.PvpMode");
const Scoreboard = require("./duelarena/Scoreboard.DuelArena");
const Hospital = require("./duelarena/Hospital.DuelArena");
const Matchmaking = require("./duelarena/Matchmaking.DuelArena");
const Common = require("./duelarena/Common.DuelArena");
const Stash = require("./duelarena/Stash.DuelArena");
const Loadouts = require("./duelarena/Loadouts.DuelArena");
const Battle = require("./duelarena/Battle.DuelArena");
const UnrankedDuel = require("./duelarena/UnrankedDuel.DuelArena");
const Rules = require("./duelarena/LegacyRules.DuelArena");
const LegacyFight = require("./duelarena/LegacyFight.DuelArena");
const Entering = require("../combat/EnteringInCombat");

// Cache 237: confirmation group 756 and rule config varp 286.
const ARENA = new Boundary(3326, 3383, 3197, 3295, 0);
// The offer stage is server-defined; the cache-native confirmation screen remains group 756.
const OPTIONS = 30011;
const CACHE_OPTIONS = 755;
const CACHE_ACCEPT = 86;
const CACHE_DECLINE = 87;
const COINS = 995;
const PVP_LAYOUT_SCRIPT = 386;
const VARBIT_PVPA_BATTLEAREA_STATUS = 14017;
const VARBIT_PVPA_TRANSMIT_CHALLENGE_OR_BATTLEAREA = 14022;
const CACHE_HIDDEN = [2, 3, 5, 29, 42, 70, 82, 83, 84, 88, 98]
  .map(component => (CACHE_OPTIONS << 16) | component);
const CONFIRM = 756;
const MAIN_MODAL_UID = (161 << 16) | 16;
const SIDE_MODAL_UID = (161 << 16) | 74;
/** The inventory beside both of the cache's screens, and the if_setevents bits the captures give its slots. */
const DUEL_SIDE = 268;
const DUEL_SIDE_EVENTS = 0x120002;
/** The inventory beside the staking window (interface.equipment_side), with the options that stake from it. */
const STAKE_SIDE = 85;
const STAKE_OPTIONS = ["Stake-1", "Stake-5", "Stake-10", "Stake-All", "Stake-X"];
const STAKE_EVENTS = 1180734;
/** The options screen's line of text, its two "this is what you have" marks and the presets they belong to. */
const OPTIONS_STATUS = 83;
const SAVED_MARK = 91;
const LAST_MARK = 93;
const SAVE_PRESET = 89;
const LOAD_PRESET = 90;
const LOAD_LAST = 92;
const WHIP_PRESET = 94;
const BOXING_PRESET = 96;
const CONFIRM_STATUS = 49;
/** Cache scripts the captures run: the opponent's name, a preset's tick, a changed option, a held accept button. */
const PARTNER_SCRIPT = 209;
const SET_GRAPHIC_SCRIPT = 44;
const OPTION_CHANGED_SCRIPT = 6176;
const HOLD_ACCEPT_SCRIPT = 6213;
const HOLD_ACCEPT_TICKS = 5;
const TICKED = 699;
const UNTICKED = 698;
const CONFIRM_TEXT_SCRIPT = 6193;
const OPPONENT_INVENTORY_SCRIPT = 6189;
const OPPONENT_WORN_SCRIPT = 6190;
/** The opponent's things on the confirm screen: the two components, the cache enum of the worn slots' own, and Examine. */
const OPPONENT_INVENTORY = 13;
const OPPONENT_WORN = 14;
const OPPONENT_WORN_ENUM = 4387;
const EXAMINE = 10;
const EXAMINE_EVENTS = 0x400;
const UI = {
  ROOT: 0, TITLE: 6,
  YOUR_STAKE_LABEL: 10, OPPONENT_STAKE_LABEL: 11,
  YOUR_ITEMS: 12, YOUR_SCROLLBAR: 13, OPPONENT_ITEMS: 14, OPPONENT_SCROLLBAR: 15,
};
const EQUIPMENT_UI = { backgroundStart: 100, placeholderStart: 120, itemStart: 140 };
const RULE_ROWS = [
  [30, DuelRule.NO_RANGED, "No Ranged", 15, 164],
  [31, DuelRule.NO_MELEE, "No Melee", 15, 186],
  [32, DuelRule.NO_MAGIC, "No Magic", 15, 208],
  [33, DuelRule.NO_SPECIAL_ATTACKS, "No Sp. Atk", 15, 230],
  [34, DuelRule.FUN_WEAPONS, "Fun Weapons", 15, 252],
  [35, DuelRule.NO_FORFEIT, "No Forfeit", 15, 274],
  [36, DuelRule.NO_POTIONS, "No Drinks", 364, 171],
  [37, DuelRule.NO_FOOD, "No Food", 364, 193],
  [38, DuelRule.NO_PRAYER, "No Prayer", 364, 215],
  [39, DuelRule.NO_MOVEMENT, "No Movement", 364, 237],
  [40, DuelRule.LOCK_WEAPON, "No Weapon Switching", 364, 259],
  [41, DuelRule.SHOW_INVENTORIES, "Show Inventories", 364, 281],
].map(([component, rule, text, x, y]) => ({ component, rule, text, x, y }));
const OPTION_RULE_BUTTONS = new Map(RULE_ROWS.map(({ component, rule }) => [component, rule]));
const RULE_ICON_START = 220;
const RULE_CHECK_START = 240;
const RULE_LABEL_START = 260;
for (const [index, { rule }] of RULE_ROWS.entries()) {
  for (const component of [RULE_ICON_START + index, RULE_CHECK_START + index, RULE_LABEL_START + index]) {
    OPTION_RULE_BUTTONS.set(component, rule);
  }
}
const DUEL_INTERFACE = buildDuelInterface();
/**
 * The Emir's Arena's player options, as the PvP Arena world shows them: 1 Challenge (an
 * unranked duel, or on a normal world the choice of one or a Legacy Duel), 4 Load-outs.
 */
const DUEL_OPTION = 1;
const LOADOUTS_OPTION = Loadouts.LOADOUTS_OPTION;
const uid = (group, child) => (group << 16) | child;
const CACHE_RULE_BUTTONS = new Map([
  [30, DuelRule.NO_RANGED], [31, DuelRule.NO_MELEE], [32, DuelRule.NO_MAGIC], [33, DuelRule.NO_SPECIAL_ATTACKS], [34, DuelRule.FUN_WEAPONS], [35, DuelRule.NO_FORFEIT], [36, DuelRule.NO_PRAYER], [37, DuelRule.NO_POTIONS], [38, DuelRule.NO_FOOD], [39, DuelRule.NO_MOVEMENT], [40, DuelRule.LOCK_WEAPON], [41, DuelRule.SHOW_INVENTORIES], [48, DuelRule.NO_HELM], [49, DuelRule.NO_CAPE], [50, DuelRule.NO_AMULET], [51, DuelRule.NO_WEAPON], [52, DuelRule.NO_BODY], [53, DuelRule.NO_SHIELD], [54, DuelRule.NO_LEGS], [55, DuelRule.NO_GLOVES], [56, DuelRule.NO_BOOTS], [57, DuelRule.NO_RING], [58, DuelRule.NO_AMMUNITION],
]);
const sessions = new Map();
const requests = new WeakMap();
const requestDelay = new WeakMap();
const DUEL_REQUEST_DELAY_TICKS = 4;
const menuState = new WeakMap();
/** The options a player saved, and their last duel's. Live keeps both between visits (rsprox 1591, 1604). */
const SAVED_OPTIONS_ATTRIBUTE = "duel-arena:saved-options";
const LAST_OPTIONS_ATTRIBUTE = "duel-arena:last-options";
const duelIconVisible = new WeakMap();
let pluginApi;
let stakingEnabled = false;
function enableStaking() { stakingEnabled = true; }

function buildDuelInterface() {
  const { widgets, add } = createWidgetGroup(OPTIONS);
  const root = add(UI.ROOT, -1, {
    rawWidth: 0, rawHeight: 0, widthMode: 1, heightMode: 1,
    width: 508, height: 330, xPositionMode: 1, yPositionMode: 1,
  });

  const text = (component, x, y, width, value, overrides = {}) => add(component, root, {
    type: TYPE_TEXT, rawX: x, rawY: y, rawWidth: width, rawHeight: 16,
    width, height: 16, text: value, fontId: 494, textColor: 0xffff00,
    textShadowed: true, yTextAlignment: 1, ...overrides,
  });
  text(UI.TITLE, 9, 8, 440, "Dueling with:", { textColor: 0xffb83f });
  const panel = (labelComponent, title, view, scrollbar, x, width) => {
    text(labelComponent, x + 4, 35, width - 8, title);
    const viewWidth = width - 22;
    add(view, root, {
      rawX: x + 2, rawY: 54, rawWidth: viewWidth, rawHeight: 102,
      width: viewWidth, height: 102, scrollWidth: viewWidth, scrollHeight: 252,
    });
    add(scrollbar, root, {
      rawX: x + width - 18, rawY: 36, rawWidth: 16, rawHeight: 122,
      width: 16, height: 122, noClickThrough: true,
    });
  };
  panel(UI.YOUR_STAKE_LABEL, "Your Stake:", UI.YOUR_ITEMS, UI.YOUR_SCROLLBAR, 5, 158);
  panel(UI.OPPONENT_STAKE_LABEL, "Opponents Stake:", UI.OPPONENT_ITEMS, UI.OPPONENT_SCROLLBAR, 334, 152);

  addEquipmentWidgets(add, root, 178, 35, {
    ...EQUIPMENT_UI, columnPitch: 56, rowPitch: 40,
  });

  for (const widget of widgets) {
    if ([113, 133, 153].includes(widget.fileId)) widget.rawX -= 16;
  }

  for (const [index, row] of RULE_ROWS.entries()) {
    add(RULE_ICON_START + index, root, {
      type: TYPE_GRAPHIC, rawX: row.x + 4, rawY: row.y + 1, rawWidth: 16, rawHeight: 16,
      width: 16, height: 16, spriteId: 697, actions: ["Toggle"], flags: FLAG_OP1,
    });
    add(RULE_CHECK_START + index, root, {
      type: TYPE_GRAPHIC, rawX: row.x + 4, rawY: row.y + 1, rawWidth: 16, rawHeight: 16,
      width: 16, height: 16, spriteId: 699, isHidden: true, hidden: true,
      actions: ["Toggle"], flags: FLAG_OP1,
    });
    text(RULE_LABEL_START + index, row.x + 24, row.y + 2, 112, row.text, {
      actions: ["Toggle"], flags: FLAG_OP1,
    });
  }

  return {
    groupId: OPTIONS,
    widgets,
    scroll: [
      { viewComponent: UI.YOUR_ITEMS, scrollbarComponent: UI.YOUR_SCROLLBAR, contentHeight: 252 },
      { viewComponent: UI.OPPONENT_ITEMS, scrollbarComponent: UI.OPPONENT_SCROLLBAR, contentHeight: 252 },
    ],
  };
}

// The cache-native duel controls retain their textured backing and hover behaviour.
function renderAccept(player, accepted = false) {
  player.getPacketSender().sendInterfaceScript(2425, [
    accepted ? "<col=9f9f9f>Accepted</col>" : "<col=00ff00>Accept</col>", uid(CACHE_OPTIONS, CACHE_ACCEPT), 495, 0,
  ]);
}
function stakeText(player) {
  const amounts = new Map();
  for (const item of sessions.get(player).offers.get(player).values()) {
    const name = item.getDefinition().getName();
    amounts.set(name, (amounts.get(name) ?? 0) + item.getAmount());
  }
  return [...amounts].map(([name, amount]) => `${name} x ${amount.toLocaleString("en-US")}`).join(", ") || "Nothing";
}
function renderStakes(player, session) {
  for (const [component, owner, inventoryId] of [
    [UI.YOUR_ITEMS, player, 2001],
    [UI.OPPONENT_ITEMS, session.players.find(p => p !== player), 2002],
  ]) {
    const own = owner === player;
    const slots = [...session.offers.get(owner).values()].map((item, slot) =>
      ({ slot, itemId: item.getId(), quantity: item.getAmount() }));
    player.getPacketSender().sendInterfaceScript(149,
      [uid(OPTIONS, component), inventoryId, 4, 7, 1, -1,
        ...["Remove-1", "Remove-5", "Remove-10", "Remove-All", "Remove-X"].map(action => own ? action : "")],
      undefined, undefined, { [inventoryId]: { capacity: 28, slots } })
      .sendInterfaceFlagsRange(uid(OPTIONS, component), 0, 27, own ? STAKE_EVENTS : 0);
  }
}
/** Content may refuse a stake (an Ironman cannot stake); the offer screen itself stays usable. */
function allowStake(player, session) {
  const request = { player, session, allow: true, message: null };
  pluginApi.emitCustomEvent("duelarena:can-stake", request);
  if (request.allow !== false) return true;
  if (request.message) player.sendMessage(request.message);
  return false;
}
/**
 * The inventory slots an amount is staked from or taken back from, as a trade picks them (Trading.moveItems): a stack
 * only from the clicked slot; anything else from there and on through the others with the same item, each with its own data.
 */
function stakeSlots(player, offer, clicked, removing) {
  const items = player.getInventory().getItems();
  const item = items[clicked];
  if (item.getDefinition().isStackable()) return [clicked];
  const others = removing ? [...offer.keys()] : items.map((_, slot) => slot).filter(slot => items[slot].isTradeable());
  return [clicked, ...others.filter(slot => slot !== clicked && items[slot].getId() === item.getId())];
}
function handleStake(event) {
  event.handled = true;
  const { player, buttonId, itemId, slot } = event;
  const session = sessions.get(player);
  if (!session || session.stage !== "options" || player.getInterfaceId() !== OPTIONS) return;
  if (session.players.some((p, i) => snapshot(p) !== session.snapshots[i])) {
    return showOptions(session, "Items changed. Please review the duel again.");
  }
  if (!Number.isInteger(slot) || slot < 0 || slot >= 28) return;
  const removing = buttonId === uid(OPTIONS, UI.YOUR_ITEMS);
  // Removing is always allowed: a stake that is already offered must be takeable back.
  if (!removing && !allowStake(player, session)) return;
  const offer = session.offers.get(player);
  const inventorySlot = removing ? [...offer.keys()][slot] : slot;
  const item = removing ? offer.get(inventorySlot) : player.getInventory().getItems()[slot];
  if (!item?.isValid() || item.getId() !== itemId) return;
  if (item.getId() !== COINS && !item.isTradeable()) {
    player.sendMessage("You cannot stake that item.");
    return;
  }
  const action = event.opId ?? event.action;
  if (![1, 2, 3, 4, 5].includes(action)) return;
  const snapshots = session.players.map(snapshot);
  const revision = session.revision;
  const change = amount => {
    if (sessions.get(player) !== session || session.revision !== revision || session.stage !== "options"
        || player.getInterfaceId() !== OPTIONS || session.offers.get(player) !== offer
        || session.players.some((p, i) => snapshot(p) !== snapshots[i])) return;
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    let left = amount;
    for (const from of stakeSlots(player, offer, inventorySlot, removing)) {
      const held = player.getInventory().getItems()[from];
      const previous = offer.get(from)?.getAmount() ?? 0;
      const moved = Math.min(left, removing ? previous : held.getAmount() - previous);
      if (moved === 0) continue;
      left -= moved;
      const quantity = removing ? previous - moved : previous + moved;
      if (quantity) offer.set(from, held.clone().setAmount(quantity));
      else offer.delete(from);
    }
    if (left === amount) return;
    setRules(session, session.mask);
    session.changedAt = World.getProcessCycle();
    session.snapshots = session.players.map(snapshot);
    for (const viewer of session.players) renderStakes(viewer, session);
  };
  if (action === 5) {
    player.setEnteredAmountAction({ execute: change });
    player.getPacketSender().sendEnterAmountPrompt(removing ? "Remove how many?" : "Stake how many?");
  } else change([0, 1, 5, 10, 2147483647][action]);
}

function renderEquipment(player) {
  const sender = player.getPacketSender();
  const equipment = player.getEquipment().getItems();
  for (const slot of EQUIPMENT_SLOTS) {
    const item = equipment[slot];
    const valid = item?.isValid?.() ?? item?.getId?.() > 0;
    sender.sendItemOnInterfaces(uid(OPTIONS, EQUIPMENT_UI.itemStart + slot), valid ? item.getId() : -1, valid ? item.getAmount() : 1);
    sender.sendInterfaceDisplayState(uid(OPTIONS, EQUIPMENT_UI.placeholderStart + slot), valid);
  }
}

function renderRules(player, mask) {
  for (const [index, row] of RULE_ROWS.entries()) {
    const checked = (mask & row.rule.getConfigId()) !== 0;
    player.getPacketSender().sendInterfaceDisplayState(uid(OPTIONS, RULE_CHECK_START + index), !checked);
  }
}

function inZone(player) {
  return WORLD_ZONE_BOUNDARIES.duel.some(boundary => boundary.inside(player.getLocation()));
}
function nearby(a, b) {
  return a.getLocation().getZ() === b.getLocation().getZ()
    && a.getPrivateArea() === b.getPrivateArea()
    && a.getLocation().getDistance(b.getLocation()) <= 16;
}
function hasRule(player, rule) {
  return player.getDueling().getRules()[rule.getButtonId()] === true;
}
function opponentOf(session, player) {
  return session.players.find(p => p !== player);
}
/** A player on the Legacy Duel's arena copy, from the arrival until they leave it. */
function inLegacyFight(player) {
  return Battle.fightFor(player)?.mode.own === true;
}
/** The options as they stand, for both: nobody has accepted these yet. */
function setRules(session, mask) {
  session.revision = (session.revision ?? 0) + 1;
  session.mask = mask;
  session.accepted.clear();
  for (const player of session.players) {
    const state = player.getDueling();
    for (let bit = 0; bit < 28; bit++) state.getRules()[bit] = (mask & (1 << bit)) !== 0;
    state.setState(DuelState.DUEL_SCREEN);
    player.getPacketSender().sendConfig(286, mask).sendConfig(3465, 0);
    if (player.getInterfaceId() === OPTIONS) {
      renderRules(player, mask);
      renderAccept(player);
    }
  }
}
/** The options screen's line of text. The staking window covers it, so there it is said in the chat. */
function tellOnOptions(player, text) {
  if (!stakingEnabled) player.getPacketSender().sendString(text, uid(CACHE_OPTIONS, OPTIONS_STATUS));
  else if (text) player.sendMessage(text);
}
/** Which of the player's own option sets, and of the two presets, these are. */
function markPresets(player, mask) {
  if (stakingEnabled) return;
  const sender = player.getPacketSender();
  const { whip, boxing } = Common.data.legacy;
  sender.sendInterfaceDisplayState(uid(CACHE_OPTIONS, SAVED_MARK), mask !== Common.number(player, SAVED_OPTIONS_ATTRIBUTE))
    .sendInterfaceDisplayState(uid(CACHE_OPTIONS, LAST_MARK), mask !== Common.number(player, LAST_OPTIONS_ATTRIBUTE))
    .sendInterfaceScript(SET_GRAPHIC_SCRIPT, [uid(CACHE_OPTIONS, WHIP_PRESET + 1), mask === whip ? TICKED : UNTICKED])
    .sendInterfaceScript(SET_GRAPHIC_SCRIPT, [uid(CACHE_OPTIONS, BOXING_PRESET + 1), mask === boxing ? TICKED : UNTICKED]);
}
/** `player` changed the options: the other one is told, and warned not to accept what they haven't read. */
function changeOptions(session, player, mask, rule = null) {
  if (mask === session.mask) return;
  // Whoever pressed keeps their line of text (captured), except the one that says they had accepted.
  if (session.accepted.has(player)) tellOnOptions(player, "");
  setRules(session, mask);
  session.changedAt = World.getProcessCycle();
  const other = opponentOf(session, player);
  if (rule) {
    const on = (mask & rule.getConfigId()) !== 0;
    if (on && (rule === DuelRule.NO_WEAPON || rule === DuelRule.NO_SHIELD)) {
      for (const p of session.players) Common.chat(p, Common.CHAT.TRADE, Common.message("noTwoHanded"));
    }
    Common.chat(other, Common.CHAT.TRADE, Rules.changeLine(rule, on));
  }
  for (const p of session.players) markPresets(p, mask);
  if (stakingEnabled) return; // its window has none of what follows; the line above is in the chat
  tellOnOptions(other, Common.message("optionWarning"));
  const sender = other.getPacketSender();
  if (rule) sender.sendInterfaceScript(OPTION_CHANGED_SCRIPT, [rule.getButtonId()]);
  sender.sendInterfaceScript(HOLD_ACCEPT_SCRIPT, [HOLD_ACCEPT_TICKS, uid(CACHE_OPTIONS, 84), uid(CACHE_OPTIONS, 85)]);
}
function updateMenu({ player }) {
  // A fight's arena sets its own options (Battle.DuelArena.js).
  if (UnrankedDuel.inFight(player)) return;
  const mode = inZone(player) && !Common.arenaClosed(player) ? "offer" : "none";
  if (menuState.get(player) === mode) return;
  menuState.set(player, mode);
  player.getPacketSender().sendPlayerOption(DUEL_OPTION, mode === "offer" ? "Challenge" : "", false)
    .sendPlayerOption(LOADOUTS_OPTION, mode === "offer" ? "Load-outs" : "");
}
/** Back from a fight: the Emir's Arena's options again. */
function refreshMenu(player) {
  menuState.delete(player);
  updateMenu({ player });
}
/** Whether option 1 reads Challenge (and 4 Load-outs) for this player now; in an arena it's Fight. */
function offersChallenge(player) {
  return menuState.get(player) === "offer" && !UnrankedDuel.inFight(player) && inZone(player);
}
/** Challenge (option 1 while the menu offers it): walk up, then UnrankedDuel asks which duel. */
function routeChallenge(route) {
  if (route.option !== DUEL_OPTION || !offersChallenge(route.player)) return;
  route.handled = true;
  const { player, target } = route;
  player.getMovementQueue().walkToEntity(target, () => UnrankedDuel.challenge(player, target));
}
/** Whether `target` has asked `player` for a Legacy Duel (Challenge back accepts it). */
function legacyPending(player, target) {
  return requests.get(target) === player;
}
function legacyBusy(player) {
  return sessions.has(player);
}
function syncDuelIcon(player) {
  const visible = inZone(player) || inLegacyFight(player);
  if (duelIconVisible.get(player) === visible) return;
  const sender = player.getPacketSender();
  if (visible) {
    // pvp_icons is mounted for the whole session by the Wilderness plugin, which also owns
    // the block's visibility. Re-mounting it here reset every widget in the group to its
    // cache defaults behind that plugin's back, stranding a crossed skull and a level row.
    sender.sendVarbit(VARBIT_PVPA_BATTLEAREA_STATUS, 0)
      .sendVarbit(VARBIT_PVPA_TRANSMIT_CHALLENGE_OR_BATTLEAREA, 1)
      .sendClientScript(PVP_LAYOUT_SCRIPT);
  } else {
    sender.sendVarbit(VARBIT_PVPA_TRANSMIT_CHALLENGE_OR_BATTLEAREA, 0)
      .sendClientScript(PVP_LAYOUT_SCRIPT);
  }
  duelIconVisible.set(player, visible);
}
function resetCombat(player) {
  const combat = player.getCombat();
  combat.reset();
  combat.getHitQueue().clear();
  combat.setUnderAttack(null);
  combat.getKiller(true);
}
function inCombat(player) {
  return CombatFactory.inCombat(player) || player.getCombat().getHitQueue().hasPendingWork() || Entering.inPlayerFight(player);
}
function resetState(player) {
  const state = player.getDueling();
  if (state.getRules().some(Boolean)) player.getPacketSender().sendConfig(286, 0);
  state.setState(DuelState.NONE);
  state.setInteract(null);
  state.getRules().fill(false);
  state.getButtonDelay().stop();
  requests.delete(player);
  requestDelay.delete(player);
}
/** As a trade: when one of them can't be saved, no stake changes hands. */
function canSettle(session) {
  if (![...session.offers.values()].some(offer => offer.size)) return true;
  const check = { players: session.players, allowed: true };
  pluginApi.emitCustomEvent("persistence:can-save", check);
  return check.allowed;
}
/** Theirs again, or won: into the inventory, and what it has no room for beside it until they are out of the arena copy. */
function give(player, session, owners) {
  if (!owners.some(owner => session.offers.get(owner).size)) return;
  const winnings = { player, session, owners, handled: false };
  pluginApi.emitCustomEvent("duelarena:settle-winnings", winnings);
  if (winnings.handled) return;
  const stakes = owner => [...session.offers.get(owner).values()].map(item => item.clone());
  const won = owners.filter(owner => owner !== player).flatMap(stakes);
  if (won.length > 0) pluginApi.emitCustomEvent("duelarena:winnings", { player, items: won });
  WindowItems.hold(player, [...owners.includes(player) ? stakes(player) : [], ...won]);
  if (!player.isLeavingWorld?.()) pluginApi.emitCustomEvent("window-items:return", { player });
}
/** The fight's result: the record, and both stakes to the winner. With nobody beaten each has their own back. */
function settle(session, loser) {
  if (sessions.get(session.players[0]) !== session) return;
  const winner = loser ? opponentOf(session, loser) : null;
  const wins = winner != null && canSettle(session);
  // Both links go before anything else: a death, a closed window or a lost connection may come back here.
  for (const player of session.players) sessions.delete(player);
  if (winner) pluginApi.emitCustomEvent("duelarena:duel-won", { winner, loser });
  for (const player of session.players) resetState(player);
  for (const player of session.players) give(player, session, !wins ? [player] : player === winner ? session.players : []);
  // Without a winner each has only their own stake back.
  const saves = wins ? [{ players: session.players }] : session.players.map(player => ({ player }));
  for (const save of saves) pluginApi.emitCustomEvent("persistence:save", { ...save, reason: "duel-settlement" });
}
/** Off before the fight: `player` cancelled it, by any way of closing the screen or by leaving. */
function cancel(session, player) {
  for (const p of session.players) sessions.delete(p);
  Common.chat(player, Common.CHAT.TRADE, Common.message("cancelling"));
  Common.chat(opponentOf(session, player), Common.CHAT.TRADE, Common.message("cancelled", { name: player.getDisplayName() }));
  for (const p of session.players) {
    resetState(p);
    p.getCombat().reset();
    p.getPacketSender().sendClientScript(PARTNER_SCRIPT, "");
    p.getPacketSender().sendInterfaceRemoval();
    p.setStatus(PlayerStatus.NONE);
    menuState.delete(p);
    updateMenu({ player: p });
  }
}
/** Ends a duel at any stage. In the fight `loser` is out and has lost; without one nobody has, and both are out. */
function end(session, loser) {
  if (sessions.get(session.players[0]) !== session) return;
  if (session.stage !== "fight") return cancel(session, loser ?? session.players[0]);
  const { fight } = session;
  if (!fight) return settle(session, loser);
  if (loser) return fight.forfeit(loser);
  fight.draw();
  for (const player of fight.inArena()) fight.exit(player);
}
/** "persistence:window-items": a stake leaves the inventory as the fight starts, and is still its owner's until the end. */
function savedStake({ player, items }) {
  const session = sessions.get(player);
  if (session?.stage === "fight") items.push(...session.offers.get(player).values());
}
function snapshot(player) {
  return [player.getInventory(), player.getEquipment()].map(container =>
    container.getItems().map(item => `${item.getId()}:${item.getAmount()}:${JSON.stringify(item.getMeta?.() ?? null)}`).join(",")).join(";");
}
function inventorySnapshot(container) {
  return { capacity: container.capacity(), slots: container.getItems().map((item, slot) =>
    ({ slot, itemId: item.getId(), quantity: item.getAmount() })) };
}
/** `value` as the captures colour an opponent's level: green below your own, red above it, white when they are the same. */
function coloured(value, own) {
  const colour = value < own ? "0dc10d" : value > own ? "ff0000" : "ffffff";
  return `<col=${colour}>${value}</col>`;
}
function combatLevel(player, other) {
  return `Combat level: ${coloured(other.getSkillManager().getCombatLevel(), player.getSkillManager().getCombatLevel())}`;
}
/** One of the cache's two screens over the main modal, with the inventory beside it. */
function openScreen(player, layout) {
  player.getPacketSender().sendConfiguredInterface(layout)
    .sendSubInterface(SIDE_MODAL_UID, DUEL_SIDE, 0)
    .sendInterfaceFlagsRange(uid(DUEL_SIDE, 0), 0, 27, DUEL_SIDE_EVENTS);
  player.setStatus(PlayerStatus.DUELING);
}
function showOptions(session, info = "") {
  if (session.snapshots && session.players.some((p, i) => snapshot(p) !== session.snapshots[i])) {
    for (const player of session.players) session.offers.set(player, new Map());
  }
  session.stage = "options";
  setRules(session, session.mask);
  session.snapshots = session.players.map(snapshot);
  for (const player of session.players) {
    if (stakingEnabled) showStaking(player, session, info);
    else showCacheOptions(player, session, info);
    updateMenu({ player });
  }
}
function showCacheOptions(player, session, info) {
  const other = opponentOf(session, player);
  openScreen(player, "duel-offer");
  const sender = player.getPacketSender();
  const [mine, theirs] = [player.getSkillManager(), other.getSkillManager()];
  sender.sendString(other.getDisplayName(), uid(CACHE_OPTIONS, 6)).sendString(combatLevel(player, other), uid(CACHE_OPTIONS, 7));
  for (const [i, skill] of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS, Skill.PRAYER, Skill.RANGED, Skill.MAGIC].entries()) {
    sender.sendString(`${coloured(theirs.getCurrentLevel(skill), mine.getCurrentLevel(skill))}<br>${coloured(theirs.getMaxLevel(skill), mine.getMaxLevel(skill))}`,
      uid(CACHE_OPTIONS, 10 + i * 3));
  }
  tellOnOptions(player, info);
  for (const child of [...CACHE_RULE_BUTTONS.keys(), CACHE_ACCEPT, CACHE_DECLINE, SAVE_PRESET, LOAD_PRESET, LOAD_LAST, WHIP_PRESET, BOXING_PRESET]) {
    sender.sendInterfaceFlags(uid(CACHE_OPTIONS, child), 2);
  }
  markPresets(player, session.mask);
}
/** This server's staking window over the cache's frame, and beside it the inventory the stakes come from. */
function showStaking(player, session, info) {
  player.setInterfaceId(OPTIONS);
  player.getPacketSender()
    .sendSubInterface(MAIN_MODAL_UID, CACHE_OPTIONS, 0, {
      hiddenUids: CACHE_HIDDEN,
      postScripts: [{ scriptId: 227, args: [uid(CACHE_OPTIONS, 1), ""] }],
    })
    .sendSubInterface(uid(CACHE_OPTIONS, 0), OPTIONS, 1)
    .sendSubInterface(SIDE_MODAL_UID, STAKE_SIDE, 0)
    .sendInterfaceScript(149, [uid(STAKE_SIDE, 0), 93, 4, 7, 1, -1, ...STAKE_OPTIONS])
    .sendInterfaceFlagsRange(uid(STAKE_SIDE, 0), 0, 27, STAKE_EVENTS)
    .sendString(`Dueling with: ${opponentOf(session, player).getDisplayName()}`, uid(OPTIONS, UI.TITLE));
  player.setStatus(PlayerStatus.DUELING);
  if (info) player.sendMessage(info);
  renderStakes(player, session);
  renderEquipment(player);
  renderRules(player, session.mask);
}
/** The opening line's red goes by the chatbox's background: so in all 22 of them in rsprox 1591-1604. */
function unofficialColour(player) {
  const { opaque, transparent } = Common.data.legacy.unofficialColour;
  return player.getPacketSender().getVarbit(Common.varbitId("chatbox_transparency")) === 1 ? transparent : opaque;
}
function request({ player, target }) {
  // Revalidate both players after walking; zone edits and other requests can race the route.
  if (!target || player === target || !inZone(player) || !inZone(target) || !nearby(player, target) || player.getPrivateArea() != null) return;
  if (sessions.has(player) || sessions.has(target) || player.busy() || target.busy() || player.isTeleportingReturn() || target.isTeleportingReturn()
      || player.getHitpoints() <= 0 || target.getHitpoints() <= 0 || inCombat(player) || inCombat(target)) {
    player.sendMessage("That player is currently busy.");
    return;
  }
  const reciprocal = requests.get(target) === player;
  if (!reciprocal && World.getProcessCycle() < (requestDelay.get(player) ?? 0)) return;
  requestDelay.set(player, World.getProcessCycle() + DUEL_REQUEST_DELAY_TICKS);
  const line = requests.has(player) ? "cancellingPrevious" : "challenging";
  requests.set(player, target);
  player.getDueling().setState(DuelState.REQUESTED_DUEL);
  if (reciprocal) {
    const session = {
      players: [player, target], mask: 0, accepted: new Set(), stage: "options", changedAt: -Infinity, fight: null,
      offers: new Map([[player, new Map()], [target, new Map()]]),
    };
    for (const p of session.players) {
      sessions.set(p, session);
      requests.delete(p);
      p.getMovementQueue().reset();
      resetCombat(p);
      p.getDueling().setInteract(p === player ? target : player);
      p.sendMessage(Common.message("legacyUnofficial", { colour: unofficialColour(p) }));
      p.getPacketSender().sendClientScript(PARTNER_SCRIPT, opponentOf(session, p).getDisplayName());
    }
    showOptions(session);
  } else {
    Common.chat(player, Common.CHAT.TRADE, Common.message(line, { name: target.getDisplayName() }));
    Common.chat(target, Common.CHAT.CHALREQ_TRADE, Common.message("legacyInvited", { name: player.getDisplayName() }), player);
  }
}
/** Whether each could carry what they stand to win, beside all they wear. A duel without stakes always passes. */
function roomForWinnings(session) {
  for (const player of session.players) {
    const winnings = [...session.offers.get(opponentOf(session, player)).values()];
    if (winnings.length === 0 && session.offers.get(player).size === 0) continue;
    const capacity = { player, session, winnings, handled: false };
    pluginApi.emitCustomEvent("duelarena:validate-winnings", capacity);
    if (capacity.handled) continue;
    // ponytail: reserve one slot per offered stack and worn item; simulate stacking if too restrictive.
    const required = winnings.reduce((n, item) => n + (item.getDefinition().isStackable() ? 1 : item.getAmount()), 0)
      + player.getEquipment().getValidItems().length;
    if (player.getInventory().getFreeSlots() < required) {
      player.sendMessage(`Leave ${required} inventory slots free for winnings and equipment.`);
      return false;
    }
    for (const item of winnings) {
      const total = player.getInventory().getAmount(item.getId()) + player.getEquipment().getAmount(item.getId())
        + winnings.filter(i => i.getId() === item.getId()).reduce((n, i) => n + i.getAmount(), 0);
      if (total > 2147483647) {
        player.sendMessage("Your winnings would exceed the item stack limit.");
        return false;
      }
    }
  }
  return true;
}
function showConfirm(session) {
  session.stage = "confirm";
  session.shownAt = World.getProcessCycle();
  session.accepted.clear();
  for (const player of session.players) {
    player.getDueling().setState(DuelState.CONFIRM_SCREEN);
    player.getPacketSender().sendConfig(3465, 0);
    openScreen(player, "duel-confirm");
    for (const child of [50, 51]) player.getPacketSender().sendInterfaceFlags(uid(CONFIRM, child), 2);
    const other = opponentOf(session, player);
    // The cache renders your worn items from inventory 94.
    player.getPacketSender().sendInterfaceScript(6177,
      [uid(CONFIRM, 0), uid(CONFIRM, 11), uid(CONFIRM, 12), uid(CONFIRM, 13), uid(CONFIRM, 14), uid(CONFIRM, 31), uid(CONFIRM, 51), uid(CONFIRM, 50), uid(CONFIRM, 56)],
      { 286: session.mask }, undefined, { 94: inventorySnapshot(player.getEquipment()) });
    tellOnConfirm(player, Common.message("checkOptions"));
    // Script 6193 writes the opponent and what the options do; 6189 and 6190 what they carry and wear, or -1 throughout.
    const shown = Rules.has(session.mask, "SHOW_INVENTORIES");
    const ids = container => container.getItems().map(item => (shown && item.isValid() ? item.getId() : -1));
    player.getPacketSender()
      .sendInterfaceScript(CONFIRM_TEXT_SCRIPT, [opponentText(player, other), session.mask,
        Common.number(player, SAVED_OPTIONS_ATTRIBUTE), Common.number(player, LAST_OPTIONS_ATTRIBUTE)])
      .sendInterfaceScript(OPPONENT_INVENTORY_SCRIPT, ids(other.getInventory()))
      .sendInterfaceScript(OPPONENT_WORN_SCRIPT, ids(other.getEquipment()));
    if (!shown) continue;
    player.getPacketSender().sendInterfaceFlagsRange(uid(CONFIRM, OPPONENT_INVENTORY), 0, 27, EXAMINE_EVENTS)
      .sendInterfaceFlagsRange(uid(CONFIRM, OPPONENT_WORN), 0, 13, EXAMINE_EVENTS);
  }
}
/** Examine on what Show Inventories shows of the opponent (rsprox 1592 t388). The screen has no amounts, nor has this. */
function examineOpponents(player, session, { buttonId, slot }) {
  if (session.stage !== "confirm" || !Rules.has(session.mask, "SHOW_INVENTORIES")) return;
  const other = opponentOf(session, player);
  const worn = [...pluginApi.core.CacheDefinitions.getEnumValues(OPPONENT_WORN_ENUM)].find(([, component]) => component === buttonId);
  const item = worn ? other.getEquipment().getItems()[worn[0]]
    : buttonId === uid(CONFIRM, OPPONENT_INVENTORY) ? other.getInventory().getItems()[slot] : null;
  if (item?.isValid()) pluginApi.core.examineItem(player, item.getId(), 1);
}
function tellOnConfirm(player, text) {
  player.getPacketSender().sendString(text, uid(CONFIRM, CONFIRM_STATUS));
}
/** Who is fought: name, combat level and levels as captured, and any stakes. */
function opponentText(player, other) {
  const skills = other.getSkillManager();
  const levels = [["Attack", Skill.ATTACK], ["Defence", Skill.DEFENCE], ["Strength", Skill.STRENGTH], ["Hitpoints", Skill.HITPOINTS],
    ["Prayer", Skill.PRAYER], ["Ranged", Skill.RANGED], ["Magic", Skill.MAGIC]]
    .map(([name, skill]) => `${name}: ${skills.getCurrentLevel(skill)}/${skills.getMaxLevel(skill)}`);
  const staked = [player, other].some(p => sessions.get(p).offers.get(p).size > 0);
  return [other.getDisplayName(), combatLevel(player, other), ...levels,
    ...(staked ? [`Your stake: ${stakeText(player)}`, `Opponent stake: ${stakeText(other)}`] : [])].join("<br>");
}
/** Both have accepted twice: the stakes leave the inventories and the two fight on an arena copy of their own. */
function start(session) {
  const { players } = session;
  if (players.some(player => Stash.stashed(player) || Battle.fightFor(player))) return end(session);
  // Who gets which side is random (captured): neither the challenger nor the first to accept.
  const fight = Battle.create(Math.random() < 0.5 ? players : [...players].reverse(), null, LegacyFight.mode(session.mask, {
    begun: () => { for (const player of players) if (sessions.get(player) === session) player.getDueling().setState(DuelState.IN_DUEL); },
    decided: loser => settle(session, loser),
    left: player => player.getCombat().getKiller(true),
  }));
  if (!fight) return showOptions(session, "No space is currently available in the arena.");
  for (const player of players) {
    for (const [slot, item] of session.offers.get(player)) player.getInventory().deleteAtSlot(slot, item.getAmount(), false);
    player.getInventory().refreshItems();
  }
  session.stage = "fight";
  for (const player of players) {
    player.setAttribute(LAST_OPTIONS_ATTRIBUTE, session.mask);
    player.getDueling().setState(DuelState.STARTING_DUEL);
    player.setStatus(PlayerStatus.NONE);
  }
  // The session has the fight before anybody arrives: what a hook asks on the way in is answered by it.
  session.fight = fight;
  fight.begin();
}
/** Who has walked off, fallen, been attacked or lost their connection while the screens were open, if anybody. */
function notReady(session) {
  return session.players.find(p => !inZone(p) || p.getHitpoints() <= 0 || inCombat(p) || p.isQueuedToLeave())
    ?? (nearby(...session.players) ? null : session.players[0]);
}
function accept(player, session) {
  const absent = notReady(session);
  if (absent) return end(session, absent);
  if (session.players.some((p, i) => snapshot(p) !== session.snapshots[i])) return showOptions(session, "Items changed. Please review the duel again.");
  // Either side's stake commits both: an Ironman refuses a staked duel even when the stake is
  // the opponent's, so they can never win it. Re-check both players on every acceptance, since
  // a mode can change between the two final confirmations. A free duel is still fine.
  if ([...session.offers.values()].some(offer => offer.size)
      && !session.players.map(p => allowStake(p, session)).every(Boolean)) return;
  if (!roomForWinnings(session)) return;
  if (session.accepted.has(player)) return;
  session.accepted.add(player);
  const confirm = session.stage === "confirm";
  player.getDueling().setState(confirm ? DuelState.ACCEPTED_CONFIRM_SCREEN : DuelState.ACCEPTED_DUEL_SCREEN);
  player.getPacketSender().sendVarbit(confirm ? 14030 : 14027, 1);
  if (session.accepted.size === 2) return confirm ? start(session) : bothAccepted(session);
  const tell = confirm ? tellOnConfirm : tellOnOptions;
  const other = opponentOf(session, player);
  tell(player, Common.message("waitingFor", { name: other.getDisplayName() }));
  tell(other, Common.message("hasAccepted", { name: player.getDisplayName() }));
  if (!confirm && stakingEnabled) renderAccept(player, true);
}
/** Only now is it said what the options can't be fought with (captured); both then accept again. */
function bothAccepted(session) {
  const refusals = Rules.startRefusals(session.players, session.mask, session.offers);
  if (refusals.length === 0) return showConfirm(session);
  setRules(session, session.mask);
  for (const [player, name] of refusals) tellOnOptions(player, Common.message(name));
}
/** An accept pressed too soon after the options changed, or after the second screen opened, is refused. */
function pressAccept(player, session) {
  const { acceptDelay, confirmDelay } = Common.data.legacy;
  const now = World.getProcessCycle();
  const early = session.stage === "options" ? now - session.changedAt < acceptDelay && "acceptTooSoon"
    : now - session.shownAt < confirmDelay && "confirmTooSoon";
  if (early) return Common.chat(player, Common.CHAT.TRADE, Common.message(early));
  accept(player, session);
}
function pressOption(player, session, rule) {
  const refusals = Rules.pressRefusals(session.mask, rule);
  if (refusals.length === 0) return changeOptions(session, player, session.mask ^ rule.getConfigId(), rule);
  for (const name of refusals) Common.chat(player, Common.CHAT.TRADE, Common.message(name));
}
function handleInterface(event) {
  const { player, buttonId } = event;
  const group = buttonId >>> 16;
  const child = buttonId & 0xffff;
  if (stakingEnabled && (buttonId === uid(STAKE_SIDE, 0) && sessions.has(player)
      || group === OPTIONS && child === UI.YOUR_ITEMS)) return handleStake(event);
  if (group !== CACHE_OPTIONS && group !== CONFIRM && (group !== OPTIONS || !stakingEnabled)) return;
  event.handled = true;
  const session = sessions.get(player);
  if (!session || session.stage === "fight") return;
  if (player.getInterfaceId() !== (session.stage === "options" ? (stakingEnabled ? OPTIONS : CACHE_OPTIONS) : CONFIRM)) return;
  if (event.opId === EXAMINE) return examineOpponents(player, session, event);
  if (event.opId !== undefined && event.opId !== 1) return;
  if (session.stage === "options" && group !== (stakingEnabled ? OPTIONS : CACHE_OPTIONS) && group !== CACHE_OPTIONS
      || session.stage === "confirm" && group !== CONFIRM) return;
  if (child === (group === CACHE_OPTIONS ? CACHE_DECLINE : group === CONFIRM ? 50 : -1)
      || child === 1) return end(session, player);
  if (child === (group === CACHE_OPTIONS ? CACHE_ACCEPT : group === CONFIRM ? 51 : -1)) {
    return pressAccept(player, session);
  }
  if (group !== (stakingEnabled ? OPTIONS : CACHE_OPTIONS)) return;
  const rule = (stakingEnabled ? OPTION_RULE_BUTTONS : CACHE_RULE_BUTTONS).get(child);
  if (rule) return pressOption(player, session, rule);
  // The cache screen's preset row: keep the options as they are, recall them, recall the last
  // duel's, and the two presets. Only that screen has these components - showCacheOptions
  // flags them clickable - so the staking window never reaches them. Nobody pressed one in the
  // captures: what the other player is told of it is an option's change without its name.
  if (group !== CACHE_OPTIONS) return;
  const { whip, boxing } = Common.data.legacy;
  if (child === SAVE_PRESET) {
    player.setAttribute(SAVED_OPTIONS_ATTRIBUTE, session.mask);
    markPresets(player, session.mask);
  } else if (child === LOAD_PRESET || child === LOAD_LAST) {
    changeOptions(session, player, Common.number(player, child === LOAD_PRESET ? SAVED_OPTIONS_ATTRIBUTE : LAST_OPTIONS_ATTRIBUTE));
  } else if (child === WHIP_PRESET || child === BOXING_PRESET) {
    changeOptions(session, player, child === WHIP_PRESET ? whip : boxing);
  }
}
/** A Legacy Duel challenge: the choice on a normal world, or Challenge back on their request. */
function legacyChallenge(player, target) {
  const session = sessions.get(player);
  const closed = session && closedScreen(session);
  if (closed) end(session, closed);
  if (sessions.has(player)) return;
  if (inZone(player) && inZone(target) && nearby(player, target)) request({ player, target });
}
/** Whoever of the two no longer has the duel's screen open, before the fight. */
function closedScreen(session) {
  if (session.stage === "fight") return null;
  const expected = session.stage === "options" ? (stakingEnabled ? OPTIONS : CACHE_OPTIONS) : CONFIRM;
  return session.players.find(p => p.getInterfaceId() !== expected || p.getStatus() !== PlayerStatus.DUELING) ?? null;
}
function processPlayer({ player }) {
  syncDuelIcon(player);
  const session = sessions.get(player);
  if (session && session.stage !== "fight") {
    const gone = session.players.find(p => !inZone(p)) ?? closedScreen(session);
    if (gone) end(session, gone);
  }
  if (!inZone(player) && !sessions.has(player)) resetState(player);
  updateMenu({ player });
}
/** A lost connection or a logout in the fight loses it. */
function disconnect({ player }) {
  const session = sessions.get(player);
  if (session) end(session, player);
  resetState(player);
  menuState.delete(player);
}
/** "player:removing-now": no one has lost; each has their own stake back. */
function callOff({ player }) {
  const session = sessions.get(player);
  if (session) end(session, session.stage === "fight" ? undefined : player);
}
/** The logout button in a Legacy Duel's arena, before and after its end (captured). */
function holdLogout(event) {
  if (!inLegacyFight(event.player)) return;
  event.allow = false;
  event.reason = Common.message("noLogout");
}
function preventDuringDuel(event) {
  if (sessions.has(event.player) || inLegacyFight(event.player)) event.allow = false;
}
/** Shops stay shut in a PvP Arena duel, like the Grand Exchange: ::shops and any other. */
function shopsInDuel(event) {
  if (!Stash.stashed(event.player)) return;
  event.allow = false;
  if ("message" in event) event.message = "You can't open shops here.";
}
function forbids(player, rule) {
  return player.getDueling().inDuel() && hasRule(player, rule);
}
function canEat(event) {
  if (forbids(event.player, DuelRule.NO_FOOD)) event.allow = false;
}
function canDrink(event) {
  if (forbids(event.player, DuelRule.NO_POTIONS)) event.allow = false;
}
/** The line for a bite or a dose refused by canEat or canDrink. */
function foodRefused(event) {
  if (forbids(event.player, DuelRule.NO_FOOD)) event.message = Common.message("useOff", { what: "food" });
}
function drinkRefused(event) {
  if (forbids(event.player, DuelRule.NO_POTIONS)) event.message = Common.message("useOff", { what: "potions" });
}
/** Mithril seeds in a Legacy Duel: refused with No Movement (rsprox 1604 t339, t341), elsewhere the flowers can't be picked (t191). */
function plantsFlowers(event) {
  if (!inLegacyFight(event.player)) return;
  event.canPick = false;
  if (forbids(event.player, DuelRule.NO_MOVEMENT)) event.refusal = Common.message("noFlowers");
}
/** The phoenix necklace asks without eating anything: a No Food duel stops it too. */
function necklaceEligible(event) {
  if (forbids(event.player, DuelRule.NO_FOOD)) event.blocked = true;
}
/**
 * What the options keep off. Taking a weapon off is never refused (captured in 1594 with No Weapon Switching and in 1604
 * with Fun Weapons): putting it back is. Fun Weapons keeps nothing off, only the attack (canAttack): in 1603 t188 a
 * Warped sceptre went on.
 */
function canEquip(event) {
  const { player, slot, item } = event;
  if (!player.getDueling().inDuel()) return;
  const weapon = slot === Equipment.WEAPON_SLOT;
  const disabled = Rules.slotRule(slot);
  const refusal = disabled && hasRule(player, disabled) ? "cantEquip"
    : weapon && hasRule(player, DuelRule.LOCK_WEAPON) ? "noSwitching"
      : weapon && hasRule(player, DuelRule.NO_SHIELD) && item.getDefinition().isDoubleHanded() ? "cantEquip" : null;
  if (!refusal) return;
  event.allow = false;
  if (!event.unprompted) player.sendMessage(Common.message(refusal));
}
function describeSafePvp(event) {
  const { attacker, target } = event;
  const fight = Battle.fightFor(attacker);
  if (fight && inLegacyFight(attacker) && Battle.fightFor(target) === fight && sessions.get(attacker)?.fight === fight
    && attacker.getDueling().getState() === DuelState.IN_DUEL && target.getDueling().getState() === DuelState.IN_DUEL) {
    Object.assign(event, { safe: true, place: "PvP Arena" });
  }
}
/**
 * Between the two while they fight. With Fun Weapons magic is off (rsprox 1603 t189, a Warped sceptre), and an attack
 * with anything else in hand, or nothing, walks up and is refused at each swing: the line came every 4 ticks with bare
 * hands until they walked off (1604 t107-t122).
 */
function canAttack(event) {
  const a = event.attacker.getAsPlayer?.();
  const b = event.target.getAsPlayer?.();
  if (!(a && sessions.has(a)) && !(b && sessions.has(b))) return;
  event.allow = !!a && !!b && a.getDueling().getState() === DuelState.IN_DUEL
    && b.getDueling().getState() === DuelState.IN_DUEL
    && a.getDueling().getInteract() === b && b.getDueling().getInteract() === a;
  if (!event.allow || !event.method || !hasRule(a, DuelRule.FUN_WEAPONS)) return;
  const { CombatType, CombatRange } = pluginApi.core;
  const magic = event.method.type() === CombatType.MAGIC;
  if (!magic && Rules.isFunWeapon(a.getEquipment().getItems()[Equipment.WEAPON_SLOT])) return;
  event.allow = false;
  event.response = magic ? "DUEL_MAGIC_DISABLED" : "COMBAT_METHOD_NOT_ALLOWED"; // the second keeps the target
  const combat = a.getCombat();
  if (magic || combat.getTarget() !== b || combat.getAttackDelay() > 0 || !CombatRange.canReach(a, event.method, b)) return;
  combat.setAttackDelay(event.method.attackSpeed(a));
  a.sendMessage(Common.message("onlyFunWeapons"));
}
function shutdown() {
  for (const session of new Set(sessions.values())) end(session);
}
function excludePvpStats(event) {
  if ([event.killer, event.victim].some(player => player?.isPlayer?.()
      && (sessions.has(player) || (player.getPrivateArea() == null && ARENA.inside(player.getLocation()))))) event.allow = false;
}

module.exports = {
  name: "DuelArena",
  description: "Adds the Emir's Arena duel challenges and load-outs, including the rules and staking interfaces for unranked and legacy duels.",
  config: {
    "DuelArena:pvpArenaWorld": {
      type: "boolean", label: "PvP Arena world", default: false,
      help: "Makes this a PvP Arena world: Challenge in the Emir's Arena always starts an unranked duel, with no Legacy Duel choice.",
    },
  },
  // After Shopkeepers, so the PvP Arena Rewards shop's currency is the Reward Points (Matchmaking).
  dependsOn: ["Shopkeepers"],
  enableStaking,
  register(api) {
    pluginApi = api;
    Common.attachCommon(api);
    api.registerCustomInterface(DUEL_INTERFACE);
    api.onPlayerLogin(processPlayer);
    api.onPlayerProcess(processPlayer);
    api.onInterfaceActionClick(handleInterface);
    api.onButtonClick(handleInterface);
    api.onPlayerDisconnect(disconnect);
    api.onPlayerLogout(disconnect);
    api.onCustomEvent("player:removing-now", callOff);
    api.onCanLogout(holdLogout);
    api.persistAttribute(SAVED_OPTIONS_ATTRIBUTE, 0);
    api.persistAttribute(LAST_OPTIONS_ATTRIBUTE, 0);
    api.onCustomEvent("persistence:window-items", savedStake);
    api.onCustomEvent("pvp:count-stats", excludePvpStats);
    api.onCustomEvent("combat:safe-pvp", describeSafePvp);
    api.onCanAttack(canAttack);
    api.onCanTeleport(preventDuringDuel);
    api.onCanTrade(preventDuringDuel);
    api.onCanBank(preventDuringDuel);
    api.onCanShop(preventDuringDuel);
    api.onCanShop(shopsInDuel);
    api.onCustomEvent("custom-shops:can-open", shopsInDuel);
    api.onCanEat(canEat);
    api.onCustomEvent("phoenix-necklace:eligible", necklaceEligible);
    api.onCanDrink(canDrink);
    api.onCanEquip(canEquip);
    api.onCustomEvent("food:refusal-line", foodRefused);
    api.onCustomEvent("potions:refusal-line", drinkRefused);
    api.onCustomEvent("mithril-seeds:can-plant", plantsFlowers);
    api.onServerShutdown(shutdown);
    Scoreboard.attach(api);
    Hospital.attach(api);
    Matchmaking.attach(api, { inArena: inZone });
    Stash.attachStash(api);
    shutRemoteSupplies(api, (player) => Boolean(Stash.stashed(player)), PRESETS_AND_RARES); // they fight with lent things
    shutRemoteSupplies(api, inLegacyFight);
    Loadouts.attachLoadouts(api, { offersLoadouts: offersChallenge, withAnother: UnrankedDuel.withAnother });
    Battle.attachBattle(api, { leftFight: refreshMenu });
    UnrankedDuel.attachUnranked(api, { request: legacyChallenge, pending: legacyPending, busy: legacyBusy });
    api.onCustomEvent("player:option-route", routeChallenge);
  },
  /** For the tests of server/tests/. */
  _test: { accept, end, shutdown, sessions, snapshot, legacyChallenge, routeChallenge, updateMenu },
};
