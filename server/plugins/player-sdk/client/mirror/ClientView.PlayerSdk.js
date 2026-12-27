"use strict";

// What a player's client has been told, recorded on the server for the player SDK (and the agent
// MCP, which reads the same record). Every PacketSender method is listed in SENDER_METHODS as
// mirrored into state, logged as an event, or not client output; tests/player-sdk-coverage
// fails when PacketSender gains a method that is not listed. Recording starts the first time a
// player is tracked, so players nobody drives pay nothing.

const Widgets = require("./ClientWidgets.PlayerSdk");
const Frames = require("./Frames.PlayerSdk");
const Scene = require("./Scene.PlayerSdk");

const MAX_MESSAGES = 100;
const MAX_CHAT = 500;
const MAX_EVENTS = 200;
const MAX_VISUALS = 64;
// A block animation played this soon after a hit is still that fight's block, even if its attacker has been cleared.
const BLOCK_HIT_TICKS = 6;
/** Enough for two waves over a whole arena at once (Yama's: some 500 tiles each). */
const MAX_GRAPHICS = 2048;

/**
 * Every PacketSender method, classified:
 * - "state": kept in the mirror (varbits, interfaces, prompts, ...), readable at any time;
 * - "event": appended to the event log (`sdk.client.read.getClientEvents()`), newest last;
 * - "query": reads the sender's own state, nothing goes to the client;
 * - "presentation": camera, sound, music and map loading only, which change nothing a player acts on.
 */
const SENDER_METHODS = Object.freeze({
  // State.
  sendVarbit: "state", sendConfig: "state", sendVarpLong: "state", replayVarps: "state",
  sendInterface: "state", sendSubInterface: "state", mountSubInterface: "state",
  closeSubInterface: "state", closeSubInterfaceMount: "state", sendInterfaceRemoval: "state",
  closeInterface: "state", closeInterruptibleInterfaces: "state", closeChatboxFor: "state",
  sendChatboxInterface: "state", sendRootInterface: "state", sendSidebarInterface: "state",
  sendTabInterface: "state", sendWalkableInterface: "state", sendMagicTabInterface: "state",
  sendConfiguredInterface: "state", sendInterfaceSet: "state",
  sendString: "state", clearInterfaceText: "state", sendInterfaceDisplayState: "state",
  sendInterfaceItems: "state", sendItemContainer: "state", sendItemOnInterface: "state",
  sendItemOnInterfaces: "state", clearItemOnInterface: "state", sendInventory: "state",
  sendInventorySlot: "state", sendInventoryStopTransmit: "state", sendBankSnapshot: "state",
  sendMessage: "state", sendTypedMessage: "state", sendPublicChat: "state",
  sendPrivateMessage: "state", sendRequestMessage: "state", sendSpecialMessage: "state",
  sendEnterAmountPrompt: "state", sendEnterInputPrompt: "state", abortInputPrompt: "state",
  sendCreationMenu: "state", closeCreationMenu: "state",
  sendPositionalHint: "state", sendEntityHint: "state", sendPlayerHint: "state",
  sendWorldEntityHint: "state", clearHintArrow: "state", sendEntityHintRemoval: "state",
  sendGraphic: "state", sendGlobalGraphic: "state", sendProjectile: "state",
  sendInteractionMode: "state", sendResetInteractionMode: "state",
  sendPlayerOption: "state", sendInteractionOption: "state", sendHideNpcOps: "state",
  sendHideObjOps: "state", sendMultiIcon: "state", sendRunEnergy: "state", sendRunStatus: "state",
  sendSpecialAttackState: "state", updateSpecialAttackOrb: "state", sendQuickPrayersState: "state",
  sendTab: "state", sendDestination: "state", sendChatOptions: "state",
  // Events: told to the client once, kept in order.
  alterGroundItem: "event", createGroundItem: "event", deleteGroundItem: "event", sendGroundItems: "event",
  sendObject: "event", sendObjectRemoval: "event", sendObjectAnimation: "event", sendObjectMerge: "event",
  sendNpcAnimationSpecific: "event", sendNpcHeadIconSpecific: "event", sendNpcSpotAnimationSpecific: "event",
  sendNpcHeadOnInterface: "event", sendPlayerHeadOnInterface: "event",
  sendInterfaceActions: "event", sendInterfaceAngle: "event", sendInterfaceAnimation: "event",
  sendInterfaceColour: "event", sendInterfaceComponentMoval: "event", sendInterfaceFlags: "event",
  sendInterfaceFlagsRange: "event", sendInterfaceModel: "event", sendInterfacePosition: "event",
  sendInterfaceRawModel: "event", sendInterfaceRotateSpeed: "event", sendInterfaceScript: "event",
  sendClientScript: "event", sendContentData: "event", sendGameframeTabSetup: "event",
  sendCollectionLogSnapshot: "event", sendSkillsSnapshot: "event", sendSkill: "event",
  sendTotalExp: "event", sendExpDrop: "event", sendAttackTimer: "event", sendEffectTimer: "event",
  sendFriend: "event", sendFriendStatus: "event", sendDeleteFriend: "event", sendAddIgnore: "event",
  sendDeleteIgnore: "event", sendShowClanChatOptions: "event", sendToggle: "event",
  sendWorldMapPosition: "event", toggleWorldMap: "event", closeWorldMap: "event", worldMapLocation: "event",
  sendEnableNoclip: "event", sendSystemUpdate: "event", sendLogout: "event", sendExit: "event",
  sendUrlOpen: "event", holdBusyModal: "event", setBusyModal: "event",
  // Reads of the sender's own state.
  constructor: "query", getCameraState: "query", getChatboxGroupId: "query", getChatboxOwner: "query",
  getInterruptibleInterfaceOpens: "query", getSubInterfaceAt: "query", isSubInterfaceClosed: "query", getVarbit: "query", getVarp: "query",
  getWorldMapPosition: "query", hasInputPrompt: "query", hasInterruptibleInterface: "query",
  hasModalInterface: "query", isBusyModal: "query", isChatboxInterface: "query", isChatboxPauseOff: "query",
  isChatboxHeld: "query", noteClientVarp: "query",
  isSubInterfaceOpen: "query", isWorldMapOpen: "query", getOpenSubInterfaces: "query",
  // Presentation only.
  restoreCameraState: "presentation", sendAreaSound: "presentation", sendCameraLookAt: "presentation",
  sendCameraMoveArc: "presentation", sendCameraMoveTo: "presentation", sendCameraReset: "presentation",
  sendCameraRotateBy: "presentation", sendCameraRotateToCoordinate: "presentation",
  sendCameraShake: "presentation", sendCameraSkybox: "presentation", sendCameraTarget: "presentation",
  sendCameraTranslate: "presentation", sendCameraUnlock: "presentation", sendJingle: "presentation",
  sendSong: "presentation", sendSound: "presentation", sendSoundEffect: "presentation",
  // Bookkeeping: sends nothing.
  forgetClosedSubInterfaces: "presentation",
  sendTeleportDestination: "presentation",
});

// Methods recorded in the event log as well as the state they update, so order is kept.
const ALSO_LOGGED = new Set([
  "sendInterface", "sendSubInterface", "mountSubInterface", "closeSubInterface", "sendInterfaceRemoval",
  "sendChatboxInterface", "sendEnterAmountPrompt", "sendEnterInputPrompt", "abortInputPrompt",
  "sendCreationMenu", "closeCreationMenu", "sendPositionalHint", "sendEntityHint", "sendPlayerHint",
  "sendWorldEntityHint", "clearHintArrow", "sendProjectile", "sendGraphic", "sendGlobalGraphic",
]);

const tracked = new WeakMap();

// The client scripts that open something to type into: a count (108), a name (109), text (110) and the search (750).
const COUNT_BOX_SCRIPT = 108;
const SEARCH_BOX_SCRIPT = 750;
const INPUT_BOX_SCRIPTS = new Set([COUNT_BOX_SCRIPT, 109, 110, SEARCH_BOX_SCRIPT]);

/** `varbits` of the first log is null: until one is taken, what was sent is `widgets.vars.varbits` itself (a login sends thousands). */
const emptyClientLog = () => ({ varbits: {}, varps: {}, interfaces: [], graphics: [], interactionModes: [] });

/** Who a projectile flies at, as its packet has it: a player's index below nought, an NPC's above, each one off; null for a tile. */
function lockedOn(lockon) {
  // As the packet is built: whom the server hands over goes out as no more than an index and its sign.
  if (typeof lockon?.getIndex === "function") return { index: lockon.getIndex(), player: Boolean(lockon.isPlayer?.()) };
  if (!Number.isInteger(lockon)) return null;
  return lockon === 0 ? null : { index: Math.abs(lockon) - 1, player: lockon < 0 };
}

/** A plain, size-bounded copy of one argument for the event log; never keeps game objects alive. */
/** Who a projectile flies at, as its packet has it: a player's index below nought, an NPC's above, each one off; null for a tile. */
function lockedOn(lockon) {
  // As the packet is built: whom the server hands over goes out as no more than an index and its sign.
  if (typeof lockon?.getIndex === "function") return { index: lockon.getIndex(), player: Boolean(lockon.isPlayer?.()) };
  if (!Number.isInteger(lockon)) return null;
  return lockon === 0 ? null : { index: Math.abs(lockon) - 1, player: lockon < 0 };
}

function describe(value, depth = 0, maxDepth = 2) {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "function") return undefined;
  if (ArrayBuffer.isView(value)) return { bytes: value.byteLength };
  if (typeof value.getX === "function" && typeof value.getY === "function") {
    return { x: value.getX(), y: value.getY(), z: value.getZ?.() ?? 0 };
  }
  if (typeof value.getIndex === "function") {
    const at = value.getLocation?.();
    return { index: value.getIndex(), name: value.getUsername?.() ?? value.getDefinition?.()?.getName?.() ?? null,
      ...(at ? { x: at.getX(), y: at.getY(), z: at.getZ() } : {}) };
  }
  if (typeof value.getId === "function") return { id: value.getId(), ...(value.getAmount ? { amount: value.getAmount() } : {}) };
  if (depth >= maxDepth) return "[object]";
  const wide = maxDepth > 2;
  if (Array.isArray(value)) return value.slice(0, wide ? 500 : 64).map((entry) => describe(entry, depth + 1, maxDepth));
  const out = {};
  for (const [key, entry] of Object.entries(value).slice(0, wide ? 200 : 24)) {
    const described = describe(entry, depth + 1, maxDepth);
    if (described !== undefined) out[key] = described;
  }
  return out;
}

function push(list, entry, max) {
  list.push(entry);
  if (list.length > max) list.splice(0, list.length - max);
}


/** A varp or varbit the client was told: kept for good (`widgets.vars`) and logged for the agent MCP's per-call view (`client`). */
let varStamp = 0;
function setVar(state, kind, id, value) {
  state.widgets.vars[kind][id] = value;
  if (state.client[kind]) state.client[kind][id] = value;
  const stamp = (state.widgets.vars.stamp ??= { varps: {}, varbits: {} });
  if (kind === "varps") stamp.varps[id] = ++varStamp;
  else if (foldVarbit(state.widgets.vars, id, value)) delete stamp.varbits[id];
  else stamp.varbits[id] = ++varStamp;
}

/** A varbit is bits of a varp: where, from the cache. */
function varbitLayout(id, cache = core?.CacheDefinitions) {
  try { return cache?.getVarbit?.(id) ?? null; } catch { return null; }
}

/** A varbit sent to the client also changes the varp it lives in, as on the client. False when the varp does not hold it: its bits are too few for the value, or the cache does not say where they are. */
function foldVarbit(vars, id, value) {
  const layout = varbitLayout(id);
  if (!layout) return false;
  const mask = (2 ** (layout.endBit - layout.startBit + 1)) - 1;
  const base = vars.varps[layout.baseVar] ?? 0;
  vars.varps[layout.baseVar] = (base & ~(mask << layout.startBit)) | ((value & mask) << layout.startBit);
  return ((vars.varps[layout.baseVar] >> layout.startBit) & mask) === value;
}

/** A varbit as the client has it: cut out of its varp when the varp is known (the cache says where), else as it was sent. */
function varbitOf(vars, id, cache) {
  const layout = varbitLayout(id, cache);
  const sent = vars.stamp?.varbits?.[id] ?? 0;
  if (sent && sent > (vars.stamp?.varps?.[layout?.baseVar] ?? 0)) return vars.varbits[id];
  if (layout && vars.varps[layout.baseVar] !== undefined) return (vars.varps[layout.baseVar] >> layout.startBit) & ((2 ** (layout.endBit - layout.startBit + 1)) - 1);
  return vars.varbits[id] ?? 0;
}

function newState() {
  return {
    // The agent MCP's per-call views: emptied by takeMessages / takeClient.
    messages: [], client: { ...emptyClientLog(), varbits: null },
    animatedAtValue: -Infinity, consumed: null, vengeanceCastAt: -Infinity, vengeanceSpentAt: -Infinity,
    // The SDK's mirror.
    chat: [], chatSeen: 0, chatSerial: 0, senderCalls: 0, clans: {}, chatChannel: null,
    // Ground-item stacks the client was sent (Frames.PlayerSdk: GROUND_ITEMS, GROUND_ITEMS_DELTA), by stack id.
    ground: new Map(),
    // The scene the client was sent (Scene.PlayerSdk: the players, NPCs, locs and boats in view, its map and its own tile).
    scene: Scene.newScene(),
    events: [], eventSerial: 0,
    inventories: new Map(), widgetItems: new Map(), hidden: new Map(),
    prompt: null, creationMenu: null, hint: null,
    graphics: [], projectiles: [],
    playerOptions: new Map(), interactionMode: null, multi: 0, specialActive: false,
    skills: new Map(), effects: new Map(), bank: null, runEnergy: 0, running: false, weightKg: 0, specialEnergy: 0,
    quickPrayers: false, tab: null, destination: null, chatModes: null, running: null,
    rejectedOps: 0, attackTimer: null,
    widgets: Widgets.newWidgets(),
  };
}

// How often a tap that cannot decode its frames may ask for a fresh stream (one is a login's worth of frames).
const RESYNC_TICKS = 10;

/**
 * Records what the client of `player` is told from now on. Returns the record; the client still
 * receives everything. Safe to call again: a player is wrapped once.
 */
function track(player, World) {
  let state = tracked.get(player);
  if (state) return state;
  state = newState();
  tracked.set(player, state);
  const sender = player.getPacketSender();
  const tick = () => World.getProcessCycle?.() ?? 0;
  // A block animation is the hit's, not the player's, and is left out of "animating" only when a hit belongs to it:
  // played in a fight, or registered on or after its tick. A block played on its own (a failed pickpocket's stun, a
  // scripted block) counts as animating like any other animation.
  const block = { at: -Infinity, inFight: false };
  Object.defineProperty(state, "animatedAt", {
    get() {
      if (block.at === -Infinity) return state.animatedAtValue;
      const sinceAttacked = player.getCombat?.()?.ticksSinceAttacked?.() ?? Infinity;
      if (block.inFight || sinceAttacked <= tick() - block.at) return state.animatedAtValue;
      return Math.max(state.animatedAtValue, block.at);
    },
    set(value) {
      state.animatedAtValue = value;
      block.at = -Infinity;
      block.inFight = false;
    },
  });
  state.setVar = (kind, id, value) => setVar(state, kind, id, value); // the widget packets that carry varps and varbits
  Widgets.tap(player, state, tick);
  // The frames themselves: ground items are decoded from what the session sends, not read from the server's list.
  const session = player.getSession?.();
  if (typeof session?.addFrameTap === "function") {
    const tap = (frame) => {
      try {
        // A chat line sent past the sender's recorded methods (a friends chat, clan or private line content sends as a raw
        // frame) is read from the frame itself, as the client reads every line; one a recorded method sent is already kept.
        const line = state.senderCalls === 0 ? Frames.decodeChat(frame) : null;
        if (line) { state.recordChatFrame?.(line); return true; }
        if (Frames.applyGround(state, frame)) return true;
        if (Frames.applyClan(state, frame)) return true;
        if (Frames.applyChatChannel(state, frame)) return true;
        // A restarted stream is decoded into a scene of its own, and the client keeps the one it had until the new one knows
        // where it stands: a client never stands nowhere (watching a bot restarts its stream; its reads come before the flush).
        const next = state.nextScene;
        const applied = Scene.apply(next ?? state.scene, frame);
        if (next && next.players.has(next.localIndex)) { Object.assign(state.scene, next); state.nextScene = null; }
        return applied;
      } catch (error) {
        if (error instanceof Error) error.message += ` (frame opcode ${frame[0]}, ${frame.length} bytes, after ${state.scene.syncs} decoded syncs)`;
        // Lost its place in the stream: start the scene again from a fresh stream (as at login), at most once in RESYNC_TICKS.
        const current = player.getSession(); // not always the one it started on: watching a bot gives it another
        if (typeof current.restartTapStream === "function" && !(tick() - state.resyncedAt < RESYNC_TICKS)) {
          state.resyncedAt = tick();
          state.nextScene = Scene.newScene();
          current.restartTapStream();
        }
        throw error;
      }
    };
    // Someone started or stopped watching: the frames now go through another session, the windows and items it is sent too.
    tap.onRestart = (next) => { state.nextScene = Scene.newScene(); Widgets.tap(player, state, tick, next); };
    session.addFrameTap(tap);
    session.refreshGroundItemRegion?.(true); // the snapshot the client got before the mirror started
    // A bot is sent nothing until it is watched: its first frames (the scene, its own tile, who is around) are sent now, as a
    // client's are at login, so the first read has them. A connected client's tap gets its own stream from the next flush.
    if (session.hasNetworkClient?.() !== true && typeof session.flush === "function") {
      World.wakeRegions?.(); // a watched bot wakes its region, as a player does
      session.flush(tick());
    }
  }
  // The varps the client was sent before the mirror started (login sends the saved ones): the sender keeps what it sent.
  for (const [id, value] of sender.sentVarps?.() ?? []) state.widgets.vars.varps[id] = value;
  const chat = (entry) => {
    state.chatSerial += 1;
    push(state.chat, { serial: state.chatSerial, tick: tick(), ...entry }, MAX_CHAT);
  };
  state.recordChatFrame = ({ kind, chatType, text, from, channel, fromIndex }) => {
    if (kind === "game" || kind === "typed") push(state.messages, text, MAX_MESSAGES);
    if (kind === "game" && !from) chat({ type: "game", from: null, text });
    else if (kind === "game" || kind === "typed") chat({ type: "typed", chatType, from, text });
    else chat({ type: kind, chatType, from, fromIndex, ...(channel ? { channel } : {}), text });
  };
  const event = (method, args) => {
    state.eventSerial += 1;
    push(state.events, { serial: state.eventSerial, tick: tick(), method, args: args.map((arg) => describe(arg)) }, MAX_EVENTS);
  };
  const remember = (skill) => {
    const manager = player.getSkillManager?.();
    if (!manager || !skill) return;
    state.skills.set(skill.getIndex?.() ?? skill, {
      level: Number(manager.getCurrentLevel(skill)), max: Number(manager.getMaxLevel(skill)), xp: Number(manager.getExperience(skill)),
    });
  };
  const rememberRun = () => {
    state.runEnergy = Number(player.getRunEnergy?.() ?? 0);
    state.running = player.isRunningReturn?.() === true;
    state.weightKg = Number(player.getWeightKg?.() ?? 0); // the run orb packet carries the carried weight
  };
  // A script that opens a chatbox input box or the item search, its kind and question first: kept beside the action
  // it asks for.
  const inputBox = (script, question) => {
    if (!INPUT_BOX_SCRIPTS.has(script)) return;
    const kind = script === COUNT_BOX_SCRIPT ? "amount" : script === SEARCH_BOX_SCRIPT ? "search" : "text";
    const box = { kind, question: String(question ?? "") };
    state.inputBox = box;
    // Content arms the action before or after sending the box, in the same synchronous handler.
    queueMicrotask(() => {
      box.action = kind === "amount" ? player.getEnteredAmountAction?.() : player.getEnteredSyntaxAction?.();
    });
  };
  // `record` updates the mirror before the real method runs.
  const records = {
    sendMessage: (message) => {
      push(state.messages, String(message), MAX_MESSAGES);
      chat({ type: "game", from: null, text: String(message) });
    },
    // Messages on another chat channel (spam, an NPC's line) are game messages too.
    sendTypedMessage: (chatType, message, from) => {
      push(state.messages, String(message), MAX_MESSAGES);
      const text = String(message);
      if (Frames.CHAT_KINDS[chatType] === "game" && !from) chat({ type: "game", from: null, text });
      else chat({ type: "typed", chatType, from: from || null, text });
    },
    sendPublicChat: (message, from, playerId) => chat({ type: "public", from, fromIndex: playerId, text: String(message) }),
    sendPrivateMessage: (target, message, size) => {
      const text = player.getPacketSender && core.Misc
        ? core.Misc.ucFirst(core.Misc.textUnpack(Array.from(message), size).toLowerCase()) : "";
      const icons = (target?.getChatIcons?.() ?? []).map((icon) => `<img=${icon}>`).join("");
      const name = target?.getDisplayName?.() ?? target?.getUsername?.() ?? null;
      chat({ type: "private", from: name == null ? null : `${icons}${name}`, text });
    },
    sendRequestMessage: (chatType, message, from, fromIndex) => chat({ type: "request", chatType, from, fromIndex, text: String(message) }),
    sendSpecialMessage: (...args) => chat({ type: "special", from: null, text: String(args.find((arg) => typeof arg === "string") ?? "") }),
    sendVarbit: (id, value) => { setVar(state, "varbits", id, value); },
    sendConfig: (id, value) => { setVar(state, "varps", id, value); },
    sendVarpLong: (id, value) => { setVar(state, "varps", id, Number(value)); },
    sendInterface: (id) => state.client.interfaces.push(`open ${id}`),
    sendInterfaceRemoval: () => state.client.interfaces.push("close main"),
    closeSubInterface: (target) => {
      state.client.interfaces.push(`close ${target >>> 16}:${target & 0xffff}`);
      clearWidgetsOf(state, sender, target);
    },
    sendInterfaceDisplayState: (uid, hide) => {
      state.hidden.set(uid, hide === true);
      state.client.interfaces.push(`${hide ? "hide" : "show"} ${uid >>> 16}:${uid & 0xffff}`);
    },
    sendInteractionMode: (world, tileMode, entity) => {
      state.interactionMode = { world, tile: tileMode, entity };
      state.client.interactionModes.push(`set ${world} tile=${tileMode} entity=${entity}`);
    },
    sendResetInteractionMode: (world) => {
      state.interactionMode = null;
      state.client.interactionModes.push(`reset ${world}`);
    },
    // The flashing hint arrow (an Agility arena's marked pillar), and its removal.
    sendPositionalHint: (at) => {
      if (at?.getX) {
        state.client.hint = { x: at.getX(), y: at.getY() };
        state.hint = { kind: "tile", x: at.getX(), y: at.getY(), z: at.getZ?.() ?? 0 };
      }
    },
    sendEntityHint: (mobile) => { state.hint = { kind: mobile?.isPlayer?.() ? "player" : "npc", index: mobile?.getIndex?.() ?? -1 }; },
    sendPlayerHint: (other) => { state.hint = { kind: "player", index: other?.getIndex?.() ?? -1 }; },
    sendWorldEntityHint: (index) => { state.hint = { kind: "world-entity", index }; },
    clearHintArrow: () => { state.client.hint = { cleared: true }; state.hint = null; },
    sendEntityHintRemoval: () => { state.hint = null; },
    sendGraphic: (graphic, at) => {
      // PacketSender.sendGraphic reads `graphic.id`, so plain `{ id, delay, height }` objects are valid.
      const entry = { id: graphic?.getId?.() ?? graphic?.id, x: at.getX(), y: at.getY(), z: at.getZ() };
      push(state.client.graphics, entry, MAX_MESSAGES);
      push(state.graphics, { ...entry, delay: graphic?.getDelay?.() ?? graphic?.delay ?? 0, tick: tick() }, MAX_GRAPHICS);
    },
    sendGlobalGraphic: (graphic, at) => push(state.graphics, {
      id: graphic?.getId?.() ?? graphic?.id, x: at.getX(), y: at.getY(), z: at.getZ(), delay: graphic?.getDelay?.() ?? graphic?.delay ?? 0, tick: tick(),
    }, MAX_GRAPHICS),
    sendProjectile: (start, end, offset, speed, projectileId, startHeight, endHeight, lockon) => push(state.projectiles, {
      id: projectileId, from: describe(start), to: describe(end), speed, startHeight, endHeight,
      target: lockedOn(lockon), tick: tick(),
    }, MAX_VISUALS),
    sendClientScript: (script, question) => inputBox(script, question),
    sendInterfaceScript: (script, args) => inputBox(script, args?.[0]),
    sendEnterAmountPrompt: (title) => { state.prompt = { kind: "amount", title }; },
    sendEnterInputPrompt: (title) => { state.prompt = { kind: "text", title }; },
    abortInputPrompt: () => { state.prompt = null; state.inputBox = null; },
    // The packet is built from the menu's title, its first 18 item ids and their labels.
    sendCreationMenu: (menu) => {
      const items = (menu?.getItems?.() ?? []).filter((id) => Number.isInteger(id)).slice(0, 18);
      state.creationMenu = items.length ? { title: menu.getTitle?.() ?? "", items, labels: menu.getOptions?.()?.labels ?? [] } : state.creationMenu;
    },
    closeCreationMenu: () => { state.creationMenu = null; },
    sendInventory: (inventoryId, capacity, items, ownerGroupId) => {
      state.inventories.set(inventoryId, {
        inventoryId, ownerGroupId: ownerGroupId ?? null,
        items: Array.from({ length: capacity }, (_, slot) => {
          const item = items?.[slot];
          return item && item.id >= 0 && item.amount > 0 ? { slot, id: item.id, amount: item.amount } : null;
        }).filter(Boolean),
      });
    },
    sendInventoryStopTransmit: (inventoryId) => state.inventories.delete(inventoryId),
    sendItemOnInterface: (frame, item, slot, amount) => state.widgetItems.set(frame, [{ slot, id: item, amount }]),
    sendItemOnInterfaces: (widget, item, amount) => state.widgetItems.set(widget, [{ slot: 0, id: item, amount }]),
    clearItemOnInterface: (widget) => state.widgetItems.delete(widget),
    sendInterfaceItems: (widget, items) => state.widgetItems.set(widget, itemList(items)),
    sendItemContainer: (containerOrWidget, widget) => {
      if (typeof containerOrWidget === "number") return;
      const next = itemList(containerOrWidget?.getItems?.() ?? []);
      if (widget === INVENTORY_WIDGET) {
        // An item that left a slot (eaten, drunk, dropped): the client's own memory of what it just used.
        const now = new Map(next.map((entry) => [entry.slot, entry]));
        for (const old of state.widgetItems.get(widget) ?? []) {
          const entry = now.get(old.slot);
          if (!entry || entry.id !== old.id || entry.amount < old.amount) state.consumed = { tick: tick(), id: old.id };
        }
      }
      state.widgetItems.set(widget, next);
    },
    sendPlayerOption: (slot, option) => state.playerOptions.set(slot, option),
    sendMultiIcon: (value) => { state.multi = value; },
    // The timers the client draws beside the minimap (vengeance cooldown, freeze, teleblock): sprite id -> the tick they end.
    sendEffectTimer: (seconds, effect) => {
      const key = effect?.getClientSprite?.() ?? effect;
      if (key === 157 && seconds > 0) state.vengeanceCastAt = tick(); // Vengeance cast: its cooldown timer starts
      if (!(seconds > 0)) state.effects.delete(key);
      else state.effects.set(key, tick() + Math.ceil((seconds * 1000) / 600));
    },
    // The bank as it was last drawn: what a client can read while the bank is open. Every display slot is kept, the
    // placeholders (amount 0) and the gaps a tab still shows (id -1) too: a bank click names the slot the client
    // draws, so an item's slot is its place in this list, not its place among the items.
    sendBankSnapshot: () => {
      state.bank = (core?.Bank?.layout?.(player) ?? []).map(({ item }) => ({ id: item.getId(), amount: item.getAmount() }));
    },
    sendSpecialAttackState: (active) => { state.specialActive = active === true; },
    // The client shows what it was last sent: a skill's level, base level and experience, the run orb, the special bar.
    sendSkill: (skill) => remember(skill),
    sendSkillsSnapshot: () => { for (const skill of core?.Skill?.values?.() ?? []) remember(skill); },
    sendRunEnergy: () => rememberRun(),
    sendRunStatus: () => rememberRun(),
    updateSpecialAttackOrb: () => { state.specialEnergy = Number(player.getSpecialPercentage?.() ?? 0); },
    sendQuickPrayersState: (active) => { state.quickPrayers = active === true; },
    sendInteractionOption: (option, slot, top) => { state.widgets.interactionOptions.set(slot, { option, top: top === true }); },
    clearInterfaceText: (start, end) => {
      for (const uid of [...state.widgets.text.keys()]) if (uid >= start && uid <= end) state.widgets.text.delete(uid);
    },
    sendAttackTimer: (remaining) => { state.attackTimer = { tick: tick(), remaining: Number(remaining) || 0 }; },
    sendTab: (id) => { state.tab = id; },
    sendDestination: (x, y) => { state.destination = { x, y }; },
    sendChatOptions: (publicChat, privateChat, tradeChat) => { state.chatModes = { publicChat, privateChat, tradeChat }; },
  };
  // Only sendSubInterface delegates immediately to mount; sendInterface first emits player callbacks.
  const legacyMountCalls = [];
  records.sendSubInterface = () => {};
  records.mountSubInterface = (target, group, type = 1) => {
    const legacy = legacyMountCalls.at(-1);
    if (legacy?.pending) legacy.pending = false;
    else if (target === ((161 << 16) | 16) && type === 0) state.client.interfaces.push(`open ${group}`);
    state.client.interfaces.push(`open ${group} on ${target >>> 16}:${target & 0xffff}`);
  };

  for (const [method, kind] of Object.entries(SENDER_METHODS)) {
    if (kind === "query" || kind === "presentation") continue;
    const original = sender[method]?.bind(sender);
    if (typeof original !== "function") continue;
    const record = records[method];
    const logged = kind === "event" || ALSO_LOGGED.has(method);
    const legacyMount = method === "sendSubInterface";
    sender[method] = (...args) => {
      if (legacyMount) legacyMountCalls.push({ pending: true });
      state.senderCalls += 1;
      try {
        record?.(...args);
        while (state.client.interfaces.length > MAX_MESSAGES) state.client.interfaces.shift();
        if (state.client.interactionModes.length > MAX_MESSAGES) state.client.interactionModes.shift();
        if (logged) event(method, args);
        return original(...args);
      } finally {
        state.senderCalls -= 1;
        if (legacyMount) legacyMountCalls.pop();
      }
    };
  }
  // What the client holds from the start (login sent it before anything was recorded): skills, run orb, special bar.
  for (const skill of core?.Skill?.values?.() ?? []) remember(skill);
  rememberRun();
  // The prayer tab and the combat tab as login drew them: each lit prayer's varbit (or its bit of the Ruinous mask), retaliate.
  const lit = player.getPrayerActive?.() ?? [];
  let ruinous = 0;
  for (const data of core?.PrayerData?.prayerData?.values?.() ?? []) {
    if (data.ruinousBit >= 0) { if (lit[data.prayerId]) ruinous |= 1 << data.ruinousBit; } else setVar(state, "varbits", data.configId, lit[data.prayerId] ? 1 : 0);
  }
  setVar(state, "varbits", core?.PrayerHandler?.RUINOUS_ACTIVE_VARBIT ?? 14827, ruinous);
  const book = player.getSpellbook?.();
  const { ANCIENT, LUNAR, ARCEUUS } = core?.MagicSpellbook ?? {};
  setVar(state, "varbits", 4070, book ? Math.max(0, [null, ANCIENT, LUNAR, ARCEUUS].indexOf(book)) : 0);
  const cast = player.getCombat?.()?.getAutocastSpell?.() ?? null;
  setVar(state, "varbits", 275, cast ? 1 : 0);
  setVar(state, "varbits", 276, cast ? core?.Autocasting?.resolveAutocastIndex?.(cast) ?? 0 : 0);
  setVar(state, "varps", 172, player.autoRetaliateReturn?.() ? 0 : 1);
  state.specialEnergy = Number(player.getSpecialPercentage?.() ?? 0);
  state.widgetItems.set(EQUIPMENT_WIDGET, itemList(player.getEquipment?.()?.getItems?.() ?? []));
  // Its inventory as last sent (login sent it before anything was recorded).
  state.widgetItems.set(INVENTORY_WIDGET, itemList(player.getInventory?.()?.getItems?.() ?? []));
  // The overhead line a client reads when the rebound goes off.
  const shout = player.forceChat?.bind(player);
  if (shout) {
    player.forceChat = (text) => {
      if (text === "Taste vengeance!") state.vengeanceSpentAt = tick();
      return shout(text);
    };
  }
  const animate = player.performAnimation?.bind(player);
  if (animate) {
    player.performAnimation = (animation) => {
      if (animation) {
        if (animation.getId?.() === player.getBlockAnim?.()) {
          block.at = tick();
          block.inFight = (player.getCombat?.()?.ticksSinceAttacked?.() ?? Infinity) <= BLOCK_HIT_TICKS;
        } else {
          state.animatedAt = tick();
        }
      }
      return animate(animation);
    };
  }
  return state;
}

const INVENTORY_WIDGET = 3214; // Inventory.INTERFACE_ID: the container the client's inventory tab shows
const INVENTORY_SLOTS = 28;
const EQUIPMENT_WIDGET = 1688; // Equipment.INVENTORY_INTERFACE_ID: the container the worn-equipment tab shows
const EQUIPMENT_SLOTS = 14;

/** What the client shows as worn, slot by slot: `{ id, amount }` or null. */
function clientEquipment(player, World) {
  const sent = track(player, World).widgetItems.get(EQUIPMENT_WIDGET) ?? [];
  const slots = Array.from({ length: EQUIPMENT_SLOTS }, () => null);
  for (const item of sent) if (item.slot >= 0 && item.slot < EQUIPMENT_SLOTS) slots[item.slot] = { id: item.id, amount: item.amount };
  return slots;
}

/** The inventory the client was last sent, slot by slot: `{ id, amount }` or null (what the player sees, not the server's container). */
function clientInventory(player, World) {
  const sent = track(player, World).widgetItems.get(INVENTORY_WIDGET) ?? [];
  const slots = Array.from({ length: INVENTORY_SLOTS }, () => null);
  for (const item of sent) if (item.slot >= 0 && item.slot < INVENTORY_SLOTS) slots[item.slot] = { id: item.id, amount: item.amount };
  return slots;
}

/** A skill as the client last showed it: `{ level, max, xp }` (current level, base level, experience). */
function clientSkill(player, World, skill) {
  return track(player, World).skills.get(skill.getIndex?.() ?? skill) ?? { level: 0, max: 0, xp: 0 };
}

/** Whether a prayer (by id) is lit: the client's varbits say so (one per prayer, or the Ruinous bit set). */
function prayerLit(state, core, prayerId) {
  const data = core.PrayerData.prayerData.get(prayerId);
  if (!data) return false;
  const bits = state.widgets.vars.varbits;
  if (data.ruinousBit >= 0) return (((bits[core.PrayerHandler.RUINOUS_ACTIVE_VARBIT] ?? 0) >> data.ruinousBit) & 1) === 1;
  return (bits[data.configId] ?? 0) === 1;
}

/** Whether this player's client is being recorded (a player nobody drives is not). */
function isTracked(player) {
  return tracked.has(player);
}

// The core API, for the private-message text decode; set by PlayerSdk.plugin.js at register.
let core = null;
function setCore(value) { core = value; }

function itemList(items) {
  return Array.from(items ?? []).map((item, slot) => {
    const id = typeof item?.getId === "function" ? item.getId() : item?.id;
    const amount = typeof item?.getAmount === "function" ? item.getAmount() : item?.amount;
    return id >= 0 && amount > 0 ? { slot, id, amount } : null;
  }).filter(Boolean);
}

// A closed group's item widgets and hidden flags no longer describe anything on screen.
function clearWidgetsOf(state, sender, target) {
  const group = sender.getSubInterfaceAt?.(target)?.groupId;
  if (group === undefined) return;
  for (const map of [state.widgetItems, state.hidden]) {
    for (const uid of map.keys()) if (uid >>> 16 === group) map.delete(uid);
  }
}

/** Game messages since the last call, each returned once (the agent MCP's per-call view). */
function takeMessages(player, World) {
  return track(player, World).messages.splice(0);
}

/** What the client was told since the last call, leaving out empty parts (the agent MCP's per-call view). */
function takeClient(player, World) {
  const state = track(player, World);
  const log = { ...state.client, varbits: state.client.varbits ?? { ...state.widgets.vars.varbits } };
  state.client = emptyClientLog();
  return Object.fromEntries(Object.entries(log).filter(([, value]) => Object.keys(value).length > 0));
}

/**
 * `state` methods with no record of their own: what they change reaches the client as widget packets, and ClientWidgets taps
 * the session so the mirror sees those packets (mounts, text, hidden, items, flags, scripts, varps...). Whichever sender
 * method or plugin writes them, the model is the same. tests/player-sdk-mirror-coverage.test.cjs checks every `state` method
 * has a record or is listed here.
 */
const WIRE_TAPPED = Object.freeze(new Set([
  "replayVarps", "sendSubInterface", "mountSubInterface", "closeSubInterfaceMount", "closeInterface", "closeInterruptibleInterfaces",
  "closeChatboxFor", "sendChatboxInterface", "sendRootInterface", "sendSidebarInterface", "sendTabInterface", "sendWalkableInterface",
  "sendMagicTabInterface", "sendConfiguredInterface", "sendInterfaceSet", "sendString", "sendInventorySlot", "sendHideNpcOps",
  "sendHideObjOps",
]));

/** The ground-item stacks the client of `player` was sent and still holds. */
function groundItemsSeen(player, World) {
  return Array.from(track(player, World).ground.values());
}

module.exports = {
  SENDER_METHODS, WIRE_TAPPED, MAX_CHAT, MAX_EVENTS,
  track, isTracked, varbitOf, prayerLit, clientInventory, clientEquipment, clientSkill, takeMessages, takeClient, emptyClientLog, describe, setCore, groundItemsSeen,
};
