/**
 * Flying the balloons after Enlightened Journey (Wiki: Balloon_transport_system; the
 * assistants' transcripts):
 * - Fly on Auguste or an assistant, Use on a station's basket, or "Yes." to an assistant's
 *   "Do you want to use the balloon?" opens the balloon map (zep_balloon_map);
 * - a trip to an opened station costs one log of its type ("You need 1 [type] logs to make this
 *   trip.") and needs its Firemaking level; Entrana searches carried and worn items using its
 *   shared admission policy: the first time with the balloonist's line and the message box "You
 *   are quickly searched." (zep_already_searched set as it is continued), after that only the
 *   chat line (rsprox local enlightened-journey, rev 242, ticks 2241-2246 and 2967);
 * - from Entrana a station not yet opened is opened by flying the balloon controls there with
 *   10 of its logs (3 magic), for 2,000 Firemaking XP (Controls.BalloonTransport.js; rsprox
 *   226/01702 boards with "You board the balloon."); from anywhere else it is refused with the
 *   message box "You can only open new locations from Entrana." (rev 242 recording, tick 2223);
 * - no more than 40kg carried, the log aside, and no pet out (the quest's lines);
 * - the flight as recorded (rsprox 3225, rev 232; balloon-transport.json `flight`): the jingle,
 *   the map again with the balloon flying the route, the teleport to the recorded landing tile
 *   with "You board the balloon and fly to [place].", then the fade; the player held still; one
 *   at a time; a logout mid-flight lands them, a death ends it where they are. The same station
 *   is "You're already there!".
 * Opened routes are saved, and their baskets and assistants shown from the zep_multi_* varbits.
 * A trip's logs may come from the log storage (Storage.BalloonTransport.js) instead.
 */
const Common = require("./Common.BalloonTransport");
const Storage = require("./Storage.BalloonTransport");
const Controls = require("./Controls.BalloonTransport");
const { maySetOff, talkMaySetOff, tileOf } = require("../LastClick");

const { holdSceneClicks } = require("../../quests/QuestScenes");
const landings = new Map();
const { taken } = require("../Landing");
const MAIN_MODAL = (161 << 16) | 16;
const pendingMaps = new Map();

const { question, checkpoint, questions, endQuestion, pin } = require("./Questions.BalloonTransport");

/** The logical map can exist without a client mount. Keep both identities for its whole lifetime. */
function mapWindow(player, paid = false) {
  const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt?.(MAIN_MODAL);
  const opened = player.getInterfaceOpens?.(), here = checkpoint(player, null, paid);
  const owns = () => player.getInterfaceId?.() === Common.ids.map && player.getInterfaceOpens?.() === opened;
  const mounted = () => sender.getSubInterfaceAt?.(MAIN_MODAL) === mount
    && sender.hasModalInterface?.(Common.ids.map) !== true;
  const visible = () => (!player.getInterfaceId || owns()) && mounted();
  let closedByLogout = false;
  return {
    visible, mount,
    onLogoutClose() { closedByLogout = mounted(); },
    current: (logout) => here(logout) && (visible() || (logout && closedByLogout)),
    close() {
      const current = sender.getSubInterfaceAt?.(MAIN_MODAL);
      if (current?.groupId === Common.ids.map && current !== mount) return;
      if (mount?.groupId === Common.ids.map) sender.closeSubInterfaceMount(mount);
      if (owns()) player.setInterfaceId(-1);
    },
  };
}

function queueMap(player, from, npcId) {
  if (player.isLeavingWorld?.()) return;
  const current = checkpoint(player), at = tileOf(player);
  pendingMaps.set(player, current);
  Common.later(1, () => {
    if (pendingMaps.get(player) !== current) return;
    pendingMaps.delete(player);
    if (!current() || player.getPacketSender().hasModalInterface?.() || !maySetOff(player, { from: at })) return;
    openMap(player, from, npcId);
  });
}

function cancelMap({ player }) {
  pendingMaps.delete(player);
  const pending = openMaps.get(player);
  if (!pending) return;
  openMaps.delete(player);
  pending.window.close();
}

function watchMap(player, pending) {
  if (openMaps.get(player) !== pending) return;
  if (!pending.window.current()) return cancelMap({ player });
  Common.later(1, () => watchMap(player, pending));
}

const OPEN_MAP_TARGET = "Balloon transport system";
const BALLOONISTS = ["Auguste", "Assistant Stan", "Assistant Brock", "Assistant Serf", "Assistant Marrow", "Assistant Le Smith", "Assistant Lori"];
const BASKET = "Basket";
const ENTRANA = "entrana";
const GRAMS_PER_KG = 1000;
/** The Pets plugin's follower, readable by other plugins. */
const PET_ATTRIBUTE = "pets:current";
/** Entrana's first search is done (zep_already_searched, varbit 1833). */
const SEARCHED_ATTRIBUTE = "balloon-transport:searched";
const SEARCHED_VARBIT = "zep_already_searched";

/** Players with the map open -> { from, npcId, at }. */
const openMaps = new Map();
/** Players mid-flight -> their flight. */
const flights = new Map();
/** Arrival payloads created only by a passenger flight that completed its landing. */
const passengerArrivals = new WeakSet();
const BUSY = 12393;
const FADE_MESSAGE = (174 << 16) | 4;
const INVENTORY_TAB = 149, WORN_TAB = 387, SPELLBOOK_TAB = 218;
const FIRST_WORN_SLOT = 15;
const EXAMINE_OP = 10;
const passengers = new Map();
/** Players who talked to a balloonist -> pins the box up now, if it is still that talk's. */
const talks = new WeakMap();

// Stan t758 and the Varrock basket t7261: busy starts one tick after opening,
// spans the map swap and ends with the overlay. Never reclaim a later write.
function trackBusy(player, immediate = false) {
  const sender = player.getPacketSender();
  if (!sender.getBusyWrites) return;
  const existing = passengers.get(player);
  if (existing && (immediate || !existing.lost())) {
    if (immediate) existing.begin();
    return;
  }
  const before = sender.getBusyWrites();
  let write;
  function begin() {
    if (write !== undefined || sender.getBusyWrites() !== before || sender.getVarbit(BUSY)) return;
    sender.sendVarbit(BUSY, 1);
    write = sender.getBusyWrites();
  }
  /** Another window wrote busy over the talk: a map opened after it starts its own. */
  const lost = () => sender.getBusyWrites() !== (write ?? before);
  function close() {
    passengers.delete(player);
    if (write !== undefined && sender.getBusyWrites() === write) sender.sendVarbit(BUSY, 0);
  }
  function watch() {
    if (passengers.get(player) !== state) return;
    const asked = questions.get(player);
    if (!(state.boarding ? asked : asked?.transcript) && !pendingMaps.has(player) && !openMaps.has(player)
        && !flights.has(player) && !landings.has(player)) return close();
    begin();
    Common.later(1, watch);
  }
  /** The controls of a first flight carry the same write on, and end it themselves. */
  function handOver() {
    if (passengers.get(player) === state) passengers.delete(player);
    return write !== undefined && sender.getBusyWrites() === write ? write : undefined;
  }
  // A picked destination keeps busy through the boxes before the flight (0dfb52a5 t307-311, 952b6dc9 t7019-7023).
  const state = { begin, lost, close, handOver, boarding: false };
  passengers.set(player, state);
  if (immediate) begin();
  Common.later(1, watch);
}

function usesItemOrSpell({ type, groupId, childId, buttonNum }) {
  if (type === "inventory_action") return true;
  if (type !== "widget_action" || buttonNum === EXAMINE_OP) return false;
  return groupId === INVENTORY_TAB || groupId === SPELLBOOK_TAB || (groupId === WORN_TAB && childId >= FIRST_WORN_SLOT);
}

// An item or spell leaves the talk or the map, or comes after the landing. Its teleport menu is dropped by any later
// busy write, so the trip's is given back first. In the air the clicks are held and busy stays.
function yieldBusy({ player, packet }) {
  if (!flights.has(player) && usesItemOrSpell(packet)) passengers.get(player)?.close();
}

function flying(player) {
  return flights.has(player) || Controls.inFlight(player);
}

function isPassengerArrival(event) {
  return passengerArrivals.has(event);
}

function searchedVarbit() {
  return Common.core.CacheDefinitions.getVarbitId(SEARCHED_VARBIT);
}

function sendSearched(player) {
  const id = searchedVarbit();
  if (id != null) player.getPacketSender().sendVarbit(id, player.getAttribute?.(SEARCHED_ATTRIBUTE) ? 1 : 0);
}

function say(player, npcId, text, then = null) {
  const { DialogueChainBuilder, NpcDialogue, StatementDialogue, ActionDialogue } = Common.core;
  return question(player, (owner) => {
    const chain = new DialogueChainBuilder();
    chain.add(npcId ? new NpcDialogue(0, npcId, text) : new StatementDialogue(0, text));
    chain.add(new ActionDialogue(1, { execute() {
      const box = questions.get(player);
      if (box && box.owner !== owner) return;
      const valid = !box || box.current();
      if (box) endQuestion(player, box);
      if (valid) then?.();
    } }));
    player.getDialogueManager().startDialogues(chain, owner);
  });
}

function fill(text, values) {
  return text.replace(/\[(\w+)\]/g, (whole, key) => (values[key] !== undefined ? String(values[key]) : whole));
}

/** Wiki (Balloon transport system): each route's Firemaking level is boostable. */
function firemaking(player) {
  return player.getSkillManager().getCurrentLevel(Common.core.Skill.FIREMAKING);
}

/** Carried and worn weight in kg, one log of the fare aside. */
function weightKg(player, station, source) {
  let grams = 0;
  for (const item of [...player.getInventory().getItems(), ...player.getEquipment().getItems()]) {
    if (!item || item.getId() <= 0 || item.getAmount() <= 0) continue;
    grams += (Number(item.getDefinition().getWeight()) || 0) * (item.getDefinition().isStackable?.() ? 1 : item.getAmount());
  }
  const log = Common.core.ItemDefinition.forId(Common.ids.objs[station.log]);
  if (source !== Storage.STORAGE && player.getInventory().getAmount(Common.ids.objs[station.log]) > 0) grams -= Number(log?.getWeight?.()) || 0;
  return grams / GRAMS_PER_KG;
}

function hasPet(player) {
  return player.getAttribute?.(PET_ATTRIBUTE)?.isRegistered?.() === true;
}

function carriesEntranaContraband(player) {
  const request = { player, allowed: false, reason: null, handled: false };
  Common.api.emitCustomEvent("entrana:check-items", request);
  return !request.allowed;
}

/** The balloon map, from the station the player is at - one that is open to them. */
function openMap(player, from, npcId = null) {
  if (player.isLeavingWorld?.() || flying(player) || !Common.questComplete(player) || !from || !Common.opened(player, from)) return false;
  landings.get(player)?.();
  const sender = player.getPacketSender();
  Common.closeFade(player);
  sender.closeChatForPlayerAction?.();
  player.getMovementQueue().reset();
  sender.sendInterface(Common.ids.map);
  // rsprox.com cec4b21f t1480. Reset the flying map when choosing another journey.
  sender.sendInterfaceDisplayState(Common.ids.closeButton, false);
  sender.sendInterfaceRawModel(Common.ids.markers[Common.data.stations.indexOf(from)], Common.data.flight.balloonModel);
  const pending = { from, npcId, at: tileOf(player), window: mapWindow(player) };
  openMaps.set(player, pending);
  trackBusy(player);
  Common.later(1, () => watchMap(player, pending));
  return true;
}

/** Only the post-quest station talks. Quest scenes and crash-site variants stay with the quest. */
function talk({ player, npc, npcId }) {
  if (!Common.questComplete(player) || !Common.stationAt(npc.getLocation())) return false;
  if (player.isLeavingWorld?.()) return true;
  // A non-travel branch can continue under the same owner. Retire only the
  // answered menu before its callback presents that branch's first line.
  function beforeSelect() {
    const box = questions.get(player);
    if (!box?.transcript) return true;
    if (!box.current()) {
      endQuestion(player, box);
      return false;
    }
    questions.delete(player);
    return true;
  }
  let owner;
  // The box a choice leads to goes on under the same guard and busy. A window over it leaves it up.
  function afterSelect() {
    if (owner && player.getPacketSender().getChatboxOwner() === owner) pin(player, owner, null, true, true);
  }
  talks.set(player, afterSelect);
  const request = { player, npc, npcId: npcId ?? npc.getId(), handled: false, beforeSelect, afterSelect };
  Common.api.emitCustomEvent("npc-dialogue:start", request);
  owner = player.getPacketSender().getChatboxOwner();
  if (request.handled && owner) {
    pin(player, owner, null, true);
    trackBusy(player);
  }
  return request.handled;
}

/** "More..." turns Auguste's menu over without `afterSelect`: its next page is pinned as it is drawn. */
function pinPage(menu) {
  menu.onPresented ??= talks.get(menu.player);
}

/** Fly on Auguste or an assistant (the speaker is the NPC as the player sees it). */
function flyNpc({ player, npc, npcId }) {
  if (!Common.questComplete(player)) return false;
  return openMap(player, Common.stationAt(npc?.getLocation?.() ?? player.getLocation()), npcId ?? npc?.getId?.() ?? null);
}

/** Use on a station's basket: travel at once (the 2018 change), not the assistant's talk. */
function useBasket({ player, location }) {
  if (!Common.questComplete(player)) return false;
  const at = location ? Common.tile([location.x, location.y]) : player.getLocation();
  const station = Common.stationAt(at);
  if (!station) return false;
  return openMap(player, station);
}

/** "(open_interface Balloon transport system)" in an assistant's talk. */
function onAction(event) {
  if (event.action !== "open_interface" || event.target !== OPEN_MAP_TARGET || !talkMaySetOff(event)) return;
  event.handled = true;
  event.end = true;
  const { player, npc, npcId } = event;
  // The conversation closes its window as it ends; the map opens on the next tick.
  queueMap(player, Common.stationAt(npc?.getLocation?.() ?? player.getLocation()), npcId ?? null);
}

function chooseDestination(event) {
  if (event.groupId !== Common.ids.map) return;
  const pending = openMaps.get(event.player);
  const to = Common.ids.buttons.get(event.childId);
  if (!pending || !to) return;
  event.handled = true;
  if (event.clickedMount !== undefined && event.clickedMount !== (pending.window.mount ?? null)) return;
  const current = pending.window.current();
  cancelMap(event);
  if (!current || !Common.questComplete(event.player) || !Common.opened(event.player, pending.from)) return;
  const refused = travel(event.player, pending.from, to, pending.npcId, pending.at) === false;
  const passenger = passengers.get(event.player);
  if (!passenger || flights.has(event.player)) return;
  if (refused || !questions.has(event.player)) passenger.close();
  else passenger.boarding = true;
}

/** The checks for a trip, then the flight (opening the route first from Entrana). `at`: the tile the map was opened on. */
function travel(player, from, to, npcId = null, at = tileOf(player)) {
  if (player.isLeavingWorld?.() || flying(player) || !from) return false;
  const { messages, unlockXp } = Common.data;
  if (from.key === to.key) {
    say(player, null, messages.alreadyThere);
    return false;
  }
  const opening = !Common.opened(player, to);
  if (opening && from.key !== ENTRANA) {
    say(player, null, messages.locked);
    return false;
  }
  if (firemaking(player) < to.level) {
    say(player, npcId, fill(messages.level, { level: to.level }));
    return false;
  }
  const cost = opening ? to.unlockLogs : 1;
  if (!Storage.canPay(player, to, cost)) {
    const type = to.logName ?? "normal";
    say(player, npcId, opening ? fill(messages.unlockLogs, { count: cost, type }) : fill(messages.needLog, { type }));
    return false;
  }
  const refusal = (source) => {
    if (!Storage.canPay(player, to, cost)) return opening ? fill(messages.unlockLogs, { count: cost, type: to.logName ?? "normal" }) : fill(messages.needLog, { type: to.logName ?? "normal" });
    if (hasPet(player)) return messages.pet;
    if (weightKg(player, to, source) > Common.data.maxWeightKg) return messages.weight;
    return null;
  };
  const before = refusal();
  if (before) {
    say(player, npcId, before);
    return false;
  }
  const arrived = opening ? () => {
    Common.openRoute(player, to);
    player.getSkillManager().addExperience(Common.core.Skill.FIREMAKING, unlockXp, true);
    player.sendMessage(fill(messages.unlocked, { place: to.label }));
  } : null;
  // The logs' source may be asked for: the trip is checked again once it's chosen, and the
  // player must still be where they started from.
  // Opening a route flies the balloon controls where its screens are known.
  const controls = opening && Controls.hasRoute(to);
  const go = () => question(player, () => Storage.chooseSource(player, to, cost, (source) => {
    if (player.isLeavingWorld?.() || !maySetOff(player, { from: at }) || !Common.questComplete(player)
        || Common.opened(player, to) === opening) return;
    if (firemaking(player) < to.level) return say(player, npcId, fill(messages.level, { level: to.level }));
    if (to.key === ENTRANA && carriesEntranaContraband(player)) return say(player, npcId, messages.entranaRefused);
    const after = refusal(source);
    if (after) return say(player, npcId, after);
    if (occupiedOverlay(player)) return;
    const heldBusy = () => passengers.get(player)?.handOver();
    const started = controls ? Controls.takeOff(player, to, cost, source, { heldBusy }) : fly(player, to, cost, arrived, source);
    if (!started && !flying(player)) say(player, npcId, refusal() ?? fill(messages.needLog, { type: to.logName ?? "normal" }));
  }));
  if (controls) return say(player, null, messages.boardControls, go);
  if (to.key !== ENTRANA) return go();
  // Entrana: searched first (the assistants' transcript); the trip is checked again after it.
  const searched = () => {
    if (carriesEntranaContraband(player)) return say(player, npcId, messages.entranaRefused);
    const after = refusal();
    if (after) return say(player, npcId, after);
    go();
  };
  if (player.getAttribute?.(SEARCHED_ATTRIBUTE)) {
    player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, messages.searched);
    searched();
    return true;
  }
  say(player, npcId, messages.entranaSearch, () => say(player, null, messages.searched, () => {
    player.setAttribute(SEARCHED_ATTRIBUTE, 1);
    sendSearched(player);
    searched();
  }));
  return true;
}

function occupiedOverlay(player) {
  return Number.isInteger(player.getPacketSender().getSubInterfaceAt?.(Common.OVERLAY_ATMOSPHERE_UID)?.groupId);
}

/** The map again, flying the route: markers hidden, the balloon playing its journey (recorded). */
function showJourney(player, from, to) {
  const { flight } = Common.data;
  const { ids } = Common;
  const sender = player.getPacketSender();
  sender.sendInterface(ids.map);
  sender.sendInterfaceDisplayState(ids.closeButton, true);
  for (const marker of ids.markers) sender.sendInterfaceRawModel(marker, flight.markerModel);
  sender.sendInterfaceRawModel(ids.balloon, flight.balloonModel);
  const journey = from ? ids.journeys.get(`${from.key}>${to.key}`) : undefined;
  if (journey !== undefined) sender.sendInterfaceAnimation(ids.balloon, journey);
}

/**
 * The flight (balloon-transport.json `flight`): the logs taken from the inventory or the log
 * storage, the jingle, the fade overlay and the map flying the route at once; the teleport at
 * `teleportAt`; the map closed and the fade run at `closeAt`; the overlay gone at
 * `overlayCloseAt`. `arrived` runs as they land (a route opened).
 */
function fly(player, to, logs, arrived = null, source = Storage.INVENTORY) {
  if (player.isLeavingWorld?.() || flying(player)) return false;
  const { flight: timing, messages } = Common.data;
  const movement = player.getMovementQueue();
  const originStation = Common.stationAt(player.getLocation());
  if (!originStation) return false;
  const origin = {
    station: originStation.key,
    isPublic: typeof player.getPrivateArea === "function" && player.getPrivateArea() === null,
  };
  const sender = player.getPacketSender();
  const fadeAt = () => sender.getSubInterfaceAt?.(Common.OVERLAY_ATMOSPHERE_UID);
  // Another scene's fade must not be replaced, even for a single tick.
  if (occupiedOverlay(player) || taken(player) || player.getForceMovement?.()) return false;
  if (!Storage.pay(player, to, logs, source)) return false;
  movement.setBlockMovement(true);
  const hold = movement.getBlockMovementGeneration?.();
  movement.reset();
  trackBusy(player, true);
  Storage.tellPaid(player, to, source);
  // Area mode sends zero-fade silence first. Other modes keep their own playlist.
  sender.sendJingle(timing.jingle, timing.jingleLength, { silenceFirst: true });
  player.getSession?.()?.holdAreaMusicForWindow?.();
  sender.sendString?.("", FADE_MESSAGE);
  let overlay = Common.fade(player, timing.fadeStart);
  showJourney(player, originStation, to);
  const window = mapWindow(player, true);
  const flight = { done: false, window };
  flights.set(player, flight);
  if (to.key === ENTRANA) Common.api.emitCustomEvent("entrana:bound", { player, stillGoing: () => !flight.done });

  function release() {
    flight.done = true;
    flights.delete(player);
    if (movement.getBlockMovementGeneration?.() === hold) movement.setBlockMovement(false);
  }

  function clear() {
    landings.delete(player);
    window.close();
    passengers.get(player)?.close();
    if (overlay) sender.closeSubInterfaceMount(overlay);
  }

  function aboard(logout, leaving) {
    // Earlier logout hooks can already have removed the overlay and reset movement.
    return window.current(logout) && (fadeAt() === overlay || (leaving && !fadeAt()))
      && (leaving || movement.getBlockMovementGeneration?.() === hold)
      && !(to.key === ENTRANA && carriesEntranaContraband(player));
  }

  function abort() {
    release();
    clear();
    Storage.refund(player, to, logs, source);
  }

  // Check before the landing tick too: a death must have the fare back before belongings are distributed.
  function check() {
    if (flight.done) return;
    if (!aboard(false)) return abort();
    Common.later(1, check);
  }

  flight.land = (logout = false, leaving = false) => {
    if (flight.done) return;
    if (!aboard(logout, leaving)) return abort();
    player.moveTo(Common.tile(to.land));
    player.sendMessage(fill(messages.boarded, { place: to.place }));
    arrived?.();
    release();
    // From this point the fare and the arrival stand. Only the flight's own windows are left to retire.
    const landed = checkpoint(player);
    landings.set(player, clear);
    const event = { player, station: to.key, origin, opensRoute: false, logout };
    passengerArrivals.add(event);
    Common.api.emitCustomEvent("balloon-transport:passenger-arrival", event);
    if (logout) return clear();
    Common.later(timing.closeAt - timing.teleportAt, () => {
      if (landings.get(player) !== clear) return;
      if (!landed() || !window.visible() || fadeAt() !== overlay || movement.isMovementBlocked?.()) return clear();
      window.close();
      sender.sendString?.("", FADE_MESSAGE);
      overlay = Common.fade(player, timing.fadeEnd);
      Common.later(timing.overlayCloseAt - timing.closeAt, () => {
        if (landings.get(player) === clear) clear();
      });
    });
  };
  Common.later(timing.teleportAt, flight.land);
  Common.later(1, check);
  return true;
}

/** onLogout clears the logical map before unmounting it and notifying logout hooks. */
function mapRemoved({ player, previousId, interfaceId }) {
  if (previousId !== Common.ids.map || interfaceId !== -1 || !player.isLoggingOut?.()) return;
  flights.get(player)?.window.onLogoutClose();
}

/** Logging out mid-flight lands the player (the save is at the destination). */
function logout({ player }) {
  cancelMap({ player });
  flights.get(player)?.land(true, true);
  landings.get(player)?.();
  passengers.get(player)?.close();
}

/** A server stop saves everyone without a logout: the flights land, and the map and the fade go. */
function landEveryone() {
  pendingMaps.clear();
  for (const player of openMaps.keys()) cancelMap({ player });
  for (const flight of [...flights.values()]) flight.land(true);
  for (const clear of [...landings.values()]) clear();
  for (const state of passengers.values()) state.close();
}

function login({ player }) {
  Common.sendRoutes(player);
  sendSearched(player);
}

/** Another plugin's "Yes." to "Do you want to use the balloon?" (Taverley's Auguste after the quest): the map. */
function openMapFor({ player, npcId }) {
  queueMap(player, Common.stationAt(player.getLocation()), npcId ?? null);
}

/** Any close of the map: its pick is gone. */
function mapClosed({ player, interfaceId }) {
  if (interfaceId === Common.ids.map) openMaps.delete(player);
}

function cancelOffer({ player }) {
  pendingMaps.delete(player);
}

const held = (player) => flights.has(player);

function attach(api) {
  holdSceneClicks(api, held);
  api.onCustomEvent("interface:close", cancelOffer);
  api.onCustomEvent("player:world-input", cancelOffer);
  api.onCustomEvent("player:input", yieldBusy);
  api.persistAttribute(Common.ROUTES_ATTRIBUTE, 0);
  api.persistAttribute(SEARCHED_ATTRIBUTE, 0);
  api.onCustomEvent("balloon-transport:open-map", openMapFor);
  api.onNpcsInteraction(BALLOONISTS, { Fly: flyNpc, "Talk-to": talk });
  api.onObjectInteraction(BASKET, { Use: useBasket });
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:menu", pinPage);
  api.onInterfaceActionClick(chooseDestination);
  api.onCustomEvent("interface:closed", mapClosed);
  api.onCustomEvent("interface:changed", mapRemoved);
  api.onPlayerLogin(login);
  api.onCustomEvent("quest:stage-changed", Common.questStageChanged);
  api.onPlayerLogout(logout);
  api.onServerShutdown(landEveryone);
}

module.exports = {
  attach, openMap, flyNpc, useBasket, onAction, chooseDestination, travel, fly, logout, landEveryone, login, flying, weightKg, isPassengerArrival,
};
