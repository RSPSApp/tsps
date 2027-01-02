/**
 * The eagle transport system: what the units share - plugins/world/data/eagle-transport.json with
 * its gameval names resolved to cache ids, Eagles' Peak's completion, the travel (a fade, then the
 * move) and message boxes.
 */
const fs = require("fs");
const path = require("path");
const QuestRuntime = require("../../quests/QuestRuntime");

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

let api = null;
let core = null;
let data = null;
let ids = null;

function resolve(names, lookup, kind) {
  const out = {};
  for (const [key, name] of Object.entries(names)) {
    if (key.startsWith("_")) continue;
    const id = lookup(name);
    if (id === null || id === undefined) throw new Error(`[EagleTransport] unknown ${kind} ${name}`);
    out[key] = id;
  }
  return out;
}

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "eagle-transport.json"), "utf8"));
  const cache = core.CacheDefinitions;
  ids = {
    npcs: resolve(data.names.npcs, (name) => cache.getNpcId(name), "npc"),
    locs: resolve(data.names.locs, (name) => cache.getLocId(name), "loc"),
    objs: resolve(data.names.objs, (name) => cache.getObjId(name), "obj"),
    varbits: resolve(data.names.varbits, (name) => cache.getVarbitId(name), "varbit"),
    seqs: resolve(data.names.seqs, (name) => cache.getSeqId(name), "seq"),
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

const toLocation = ([x, y, z]) => new core.Location(x, y, z ?? 0);

function questComplete(player) {
  return QuestRuntime.getRegisteredQuests().find((quest) => quest.name === data.quest)?.isComplete(player) ?? false;
}

function inBox(location, [minX, maxX, minY, maxY, z]) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === (z ?? 0) && x >= minX && x <= maxX && y >= minY && y <= maxY;
}

/** The screen fading to black (`out`) or back over `cycles`, as CatacombsOfKourend.plugin.js does it. */
function fade(player, out, cycles = FADE_CYCLES) {
  const args = out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

/**
 * Takes the player to `tile`, `ticks` from now; they can't walk off until the trip ends. With a fade (the default),
 * the screen fades out `fadeOut.after` ticks in over `fadeOut.cycles`, and back `fadeIn.after` ticks after the move
 * over `fadeIn.cycles`; the trip ends, the overlay closing, `endAfter` ticks after the move. `fade: false` moves them
 * with no fade and lets go on arrival, as the caves do. False if they're already travelling.
 */
function travel(player, tile, ticks, onArrival = null, {
  fade: withFade = true,
  fadeOut = { after: 0, cycles: FADE_CYCLES },
  fadeIn = { after: 0, cycles: FADE_CYCLES },
  endAfter = 2,
} = {}) {
  const movement = player.getMovementQueue?.();
  if (player.__eagleTravelling) return false;
  const trip = {};
  player.__eagleTravelling = trip;
  const live = () => player.__eagleTravelling === trip;
  const at = (delay, action) => (delay > 0 ? later(delay, () => { if (live()) action(); }) : action());
  movement?.setBlockMovement?.(true);
  movement?.reset?.();
  if (withFade) at(fadeOut.after, () => fade(player, true, fadeOut.cycles));
  later(ticks, () => {
    if (!live()) return;
    if (!core.World.isPlayerSessionConnected(player) || player.isRegistered?.() === false || player.isDyingReturn?.() === true || player.getHitpoints?.() <= 0) {
      cancelTravel({ player });
      return;
    }
    player.moveTo(toLocation(tile));
    onArrival?.();
    if (!withFade) {
      cancelTravel({ player });
      return;
    }
    at(fadeIn.after, () => fade(player, false, fadeIn.cycles));
    at(endAfter, () => cancelTravel({ player }));
  });
  return true;
}

/** Invalidates both arrival and fade cleanup without releasing the death's movement block. */
function cancelTravel({ player }) {
  if (!player.__eagleTravelling) return;
  if (player.__eagleTravelling.cancel) return player.__eagleTravelling.cancel();
  player.__eagleTravelling = null;
  player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  if (player.isDyingReturn?.() !== true && player.getHitpoints?.() > 0) player.getMovementQueue()?.setBlockMovement?.(false);
}

function attach(api) {
  api.onPlayerBeforeDeath(cancelTravel);
  api.onPlayerDeath(cancelTravel);
  api.onPlayerLogout(cancelTravel);
  api.onPlayerDisconnect(cancelTravel);
}

/** A message box, as the transcript's {{tbox}} lines are. */
function box(player, text, owner) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
  const chain = new DialogueChainBuilder();
  chain.add(new StatementDialogue(0, text));
  chain.add(new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain, owner);
}

function message(key, values = {}) {
  return data.messages[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
}

module.exports = {
  FADE_OVERLAY, FADE_SCRIPT,
  init, attach, later, toLocation, questComplete, inBox, fade, travel, cancelTravel, box, message,
  get api() { return api; },
  get core() { return core; },
  get data() { return data; },
  get ids() { return ids; },
};
