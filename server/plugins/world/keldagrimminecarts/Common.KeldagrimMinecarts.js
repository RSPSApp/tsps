/**
 * The Keldagrim minecarts: what the units share - the plugin api, plugins/world/data/
 * keldagrim-minecarts.json with its gameval names resolved to cache ids, tick timing, the fade,
 * message boxes and the quest checks.
 */
const fs = require("fs");
const QuestRuntime = require("../../quests/QuestRuntime");
const path = require("path");

const { OVERLAY_ATMOSPHERE_UID, sceneLayers } = require("../AtmosphereOverlay");
const BUSY = 12393, MINIMAP_STATE = 6719, MINIMAP_OFF = 2;
const BOSS_BAR = 12401, HEALTH_MAXIMUM = 6100, EXTRA_BAR = 5991;
const FADE_OVERLAY = 174;
const FADE_MESSAGE = (FADE_OVERLAY << 16) | 4;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

let api = null;
let core = null;
let data = null;
let ids = null;

function resolve(names, lookup, kind) {
  const out = {};
  for (const [key, name] of Object.entries(names)) {
    const id = lookup(name);
    if (id === null || id === undefined || id < 0) throw new Error(`[KeldagrimMinecarts] unknown ${kind} ${name}`);
    out[key] = id;
  }
  return out;
}

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "keldagrim-minecarts.json"), "utf8"));
  const cache = core.CacheDefinitions;
  ids = {
    npcs: resolve(data.names.npcs, (name) => cache.getNpcId(name), "npc"),
    locs: resolve(data.names.locs, (name) => cache.getLocId(name), "loc"),
    objs: resolve(data.names.objs, (name) => cache.getObjId(name), "obj"),
    seqs: resolve({ ridingStance: data.ridingStance }, (name) => cache.getSeqId(name), "seq"),
  };
}

/** Runs `action` once, `ticks` game ticks from now. */
function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** A later busy write owns the flag. A movement-only obstacle just postpones release. */
function holdBusy(player) {
  const sender = player.getPacketSender();
  if (sender.getVarbit(BUSY)) return;
  sender.sendVarbit(BUSY, 1);
  const write = sender.getBusyWrites();
  function release() {
    if (sender.getBusyWrites() !== write) return;
    if (player.isTeleportingReturn() || player.getMovementQueue().isMovementBlocked()) {
      if (player.isRegistered()) later(1, release);
      return;
    }
    if (!sender.isBusyModal() && player.getInterfaceId() !== core.Bank.MAIN_INTERFACE_ID) sender.sendVarbit(BUSY, 0);
  }
  return release;
}

/** The ride owns only its own layers, HUD reset and minimap write. */
function display(player, release = holdBusy(player)) {
  const sender = player.getPacketSender(), layers = sceneLayers(player), scope = {};
  let minimapWrite = null;
  function fade(out) {
    const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
    sender.sendString("", FADE_MESSAGE);
    const mount = sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
    if (!sender.getVarbit(BOSS_BAR) && !sender.getVarbit(HEALTH_MAXIMUM) && sender.getVarp(EXTRA_BAR) !== 1) {
      api.emitCustomEvent("boss-hud:reset", { player, scope });
    }
    return mount;
  }
  function restoreMap() {
    if (minimapWrite !== null && minimapWrite === sender.getMinimapStateWrites()
        && sender.getVarbit(MINIMAP_STATE) === MINIMAP_OFF) sender.sendVarbit(MINIMAP_STATE, 0);
    minimapWrite = null;
  }
  return {
    darken() { layers.darken(() => fade(true)); },
    tunnel() {
      if (sender.getVarbit(MINIMAP_STATE)) return;
      sender.sendVarbit(MINIMAP_STATE, MINIMAP_OFF);
      minimapWrite = sender.getMinimapStateWrites();
    },
    lift() { restoreMap(); layers.lift(() => fade(false), false); },
    close() { restoreMap(); release?.(); layers.close(); },
  };
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

// QuestRuntime coerces saved stages to signed integers. A malformed value
// must not unlock a journey. Leave the save itself to the owning quest.
function validStage(player, key) {
  const raw = player.getAttribute?.(QuestRuntime.stageAttribute(key));
  if (raw === undefined) return true;
  const quest = QuestRuntime.getRegisteredQuests().find(entry => entry.key === key);
  return Number.isInteger(raw) && raw >= 0 && raw <= quest?.completionValue;
}

function questStarted(player, key) {
  if (!validStage(player, key)) return false;
  const request = { player, key, started: false };
  api.emitCustomEvent("quest:is-started", request);
  return request.started === true;
}

function questComplete(player, key) {
  if (!validStage(player, key)) return false;
  const request = { player, key, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function routeAvailable(player, ticket) {
  if (ticket === "keldaWolf" || ticket === "wolfKelda") {
    return questComplete(player, "fishing_contest") && questComplete(player, "giant_dwarf");
  }
  return questStarted(player, "giant_dwarf");
}

function wearingCharos(player) {
  return player.getEquipment?.()?.getItems?.()[core.Equipment.RING_SLOT]?.getId?.() === ids.objs.ringOfCharosA;
}

// Remember individual draws even after the conversation has been cancelled.
const cartChats = new WeakSet();
const CHAT = (162 << 16) | 568;

function rememberChat(mount) {
  if (mount) cartChats.add(mount);
}

function retiredReply({ player, clickedMount }) {
  return cartChats.has(clickedMount) && player.getPacketSender().getSubInterfaceAt(CHAT) !== clickedMount;
}

module.exports = {
  rememberChat, retiredReply,
  init, later, holdBusy, display, statement, questStarted, questComplete, routeAvailable, wearingCharos,
  get api() { return api; },
  get core() { return core; },
  get data() { return data; },
  get ids() { return ids; },
};
