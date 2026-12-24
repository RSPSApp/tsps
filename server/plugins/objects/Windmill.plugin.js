/**
 * Windmill milling (Mill Lane Mill and the other windmills), matching OSRS:
 *
 *   Hopper > Fill        put grain in the hopper
 *   Hopper controls > Operate   grind it down into the flour bin
 *   Flour bin > Empty    fill an empty pot with the flour
 *
 * The bin amount (0-30) and the hopper contents are per-player and shared
 * between windmills. The bin's empty/full appearance is the object transform on
 * the varbit the cache uses (5325): the client resolves the bin from it, so no loc is sent.
 * The amount itself belongs on the cache's own count varbits (`mill_flour` 4920
 * and `mill_cornflour` 4923, 5 bits each on varps 203/694): the client reads
 * those, not an attribute, and the Cook's Assistant Quest Helper step is a plain
 * `VarbitRequirement(MILL_FLOUR, 1)` that never advances without them.
 */
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");

let core;
const MAX_FLOUR = 30;
/** Varbit on the flour bin loc that selects its empty/full ("has flour") model. */
const FLOUR_STATE_VARBIT = 5325;
/** The bin's wheat and cornflour counts (`mill_flour`, `mill_cornflour`), 5 bits each. */
const FLOUR_COUNT_VARBIT = 4920;
const CORNFLOUR_COUNT_VARBIT = 4923;

const HOPPER_DELAY = 2;
const HOPPER_SOUND = 2576;
/** `qip_cook_hopper_grain`: the player tips the grain into the hopper. */
const HOPPER_ANIMATION = new Animation(3572);
const CONTROLS_SOUNDS = [2400, 2579, 2400];
const FLOUR_BIN_SOUND = 2584;
const HOPPER_ATTRIBUTE = "windmill:hopper";
const FLOUR_ATTRIBUTE = "windmill:flour";
const FLOUR_KIND_ATTRIBUTE = "windmill:flour-kind";
/** `qip_cook_hopper_leaver`: the player pulls the hopper controls. */
const LEVER_ANIMATION = 3571;
/**
 * The controls shown swapped to `inactivehopperlevers` when pulled. `hopperlevers1` (24964, Lumbridge mill) is the one
 * recorded swapping. `hopperlevers6` (2484, Hosidius), `hopperlevers3` (24965, Zanaris) and `hopperlevers4` (24966,
 * Ardougne) are our inference, unrecorded: they share 24964's model (1381), and 24967 (model 1382) is the cache's only
 * pulled controls. The model-25318 controls (2607 Cooks' Guild, 36592 Prifddinas, 52592 Civitas illa Fortis, 55402
 * Aldarin) have no pulled variant, and 2607 is recorded pulled with no loc change (rsprox 232/03181 ticks 4810-4813 and
 * 5342, normal world): they get the pull and sounds without a swap.
 */
const SWAPPING_LEVERS = new Set([24964, 2484, 24965, 24966]);
/** `inactivehopperlevers`: the pulled controls (no options), shown for two ticks before `hopperlevers1` is back. */
const PULLED_LEVER = 24967;
const PULLED_LEVER_TICKS = 2;
const LEVER_SOUND = 2400;

function flourAmount(player) {
  const value = Number(player.getAttribute(FLOUR_ATTRIBUTE));
  return Number.isFinite(value) ? Math.max(0, Math.min(MAX_FLOUR, value | 0)) : 0;
}

/**
 * Saves the count. Unless `sendCount` is false, the client gets it on the cache's count varbit, before the bin's
 * full/empty flag: the bin's model and the Quest Helper both key off these, and the kind is still set here in both
 * callers (emptyFlourBin clears it only after this returns).
 */
function setFlourAmount(player, amount, sendCount = true) {
  const value = Math.max(0, Math.min(MAX_FLOUR, amount | 0));
  player.setAttribute(FLOUR_ATTRIBUTE, value);
  if (sendCount) sendFlourCount(player, value);
  player.getPacketSender().sendVarbit(FLOUR_STATE_VARBIT, value > 0 ? 1 : 0);
  return value;
}

function sendFlourCount(player, value) {
  const isCornflour = player.getAttribute(FLOUR_KIND_ATTRIBUTE) === "sweetcorn";
  player.getPacketSender().sendVarbit(isCornflour ? CORNFLOUR_COUNT_VARBIT : FLOUR_COUNT_VARBIT, value);
}

/**
 * The saved bin count goes back on its varbits at login, as live sends it (capture 237/01099: mill_flour 0 -> 4):
 * otherwise the client reads 0 after a relog, the bin looks empty and Quest Helper's Cook's Assistant step regresses.
 */
function syncFlourOnLogin({ player }) {
  setFlourAmount(player, flourAmount(player));
}

function hopperContents(player) {
  const contents = player.getAttribute(HOPPER_ATTRIBUTE);
  return contents === true ? "grain" : contents === "sweetcorn" ? "sweetcorn" : null;
}

function hopperHasGrain(player) {
  return hopperContents(player) !== null;
}

function setHopperGrain(player, contents) {
  player.setAttribute(HOPPER_ATTRIBUTE, contents === true ? true : contents || false);
}

function fillHopper(event) {
  const { player } = event;
  if (hopperHasGrain(player)) {
    player.sendMessage("There is already grain in the hopper.");
    return;
  }
  if (!player.getInventory().containsNumber(ItemIdentifiers.GRAIN)) {
    player.sendMessage("You haven't got anything to fill the hopper with.");
    return;
  }
  player.getInventory().deleteNumber(ItemIdentifiers.GRAIN, 1);
  setHopperGrain(player, true);
  // Live (rsprox 3181, 1718): the grain goes on the op tick, the message and sound 2576 two ticks later, and the
  // player's next step comes the tick after the message. The grain animation (3572) plays in between, one tick
  // after the op (3181 tick 1799; 911347 tick 619).
  const queue = player.getMovementQueue();
  queue.reset().setBlockMovement(true);
  const hold = queue.getBlockMovementGeneration();
  let ticks = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, false); }
    execute() {
      if (!player.isRegistered()) return this.stop();
      if (++ticks === 1) player.performAnimation(HOPPER_ANIMATION);
      if (ticks < HOPPER_DELAY) return;
      if (ticks > HOPPER_DELAY) return this.stop();
      player.getPacketSender().sendSound(HOPPER_SOUND, 1, 0);
      player.sendMessage(
        "You put the grain in the hopper. You should now pull the lever nearby to operate the hopper."
      );
    }
    stop() {
      super.stop();
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
    }
  })());
}

function fillSweetcornHopper(event, api) {
  const { player, objectId, itemId } = event;
  if (itemId !== ItemIdentifiers.SWEETCORN) return;
  const visible = api.core.ObjectDefinition.forPlayer(objectId, player);
  if (visible?.getName?.() !== "Hopper") return;
  if (hopperHasGrain(player)) {
    event.handled = true;
    player.sendMessage("There is already grain in the hopper.");
    return;
  }
  event.handled = true;
  player.getInventory().deleteNumber(ItemIdentifiers.SWEETCORN, 1);
  setHopperGrain(player, "sweetcorn");
  player.sendMessage("You put the sweetcorn in the hopper. You should now operate the controls nearby.");
}

function useGrainOnHopper(event) {
  // Quest items also use the name "Grain"; only ordinary wheat is milled.
  if (event.itemId !== ItemIdentifiers.GRAIN) return false;
  fillHopper(event);
}

/**
 * The pull itself (rsprox 232/03181 ticks 1961-1963, 2225-2227; 240/911347 ticks 630-632, 643-645, normal worlds):
 * seq 3571 and the controls swapped to 24967 for everyone, with `hopperlevers1` back two ticks later. The map's own
 * loc goes back, not a copy, so later scene loads send nothing for it, as live sends nothing.
 */
function pullLever(player, object) {
  player.performAnimation(new core.Animation(LEVER_ANIMATION));
  if (!object || !SWAPPING_LEVERS.has(object.getId())) return;
  const area = object.getPrivateArea?.() ?? null;
  const current = core.MapObjects.get(object.getId(), object.getLocation(), area);
  // Someone else's pull may already show the pulled controls.
  if (!current || current.getId() === PULLED_LEVER) return;
  const pulled = new core.GameObject(PULLED_LEVER, current.getLocation().clone(), current.getType(), current.getFace(), area);
  core.ObjectManager.replaceInPlace(current, pulled);
  core.TaskManager.submit(new core.CountdownTask(null, PULLED_LEVER_TICKS, () => releaseLever(current, pulled)));
}

function releaseLever(lever, pulled) {
  const at = pulled.getLocation();
  if (core.MapObjects.get(PULLED_LEVER, at, pulled.getPrivateArea?.() ?? null) !== pulled) return;
  core.ObjectManager.replaceInPlace(pulled, lever);
}

/** From beside the controls the pull comes on the click tick; after a step this tick or the last, a tick later. */
function afterStep(player, run) {
  const walked = (player.getMovementQueue?.()?.getLastMoveCycle?.() ?? -2) >= core.World.getProcessCycle() - 1;
  if (!walked) return run();
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, false); }
    execute() {
      this.stop();
      if (player.isRegistered()) run();
    }
  })());
}

function operateHopperControls(event) {
  const { player, object } = event;
  const contents = hopperContents(player);
  if (!contents) {
    // Live: the line on the op tick, the pull and one sound 2400 with it (3181 t1389) or a tick later (t1385-1386).
    player.sendMessage("You operate the empty hopper. Nothing interesting happens.");
    afterStep(player, () => {
      pullLever(player, object);
      player.getPacketSender().sendSound(LEVER_SOUND, 1, 0);
    });
    return;
  }
  if (flourAmount(player) >= MAX_FLOUR) {
    player.sendMessage("The flour bin downstairs is full, I should empty it first.");
    return;
  }
  const flourKind = player.getAttribute(FLOUR_KIND_ATTRIBUTE);
  if (flourAmount(player) > 0 && flourKind && flourKind !== contents) {
    player.sendMessage("The flour bin contains a different type of flour; empty it first.");
    return;
  }
  setHopperGrain(player, false);
  player.setAttribute(FLOUR_KIND_ATTRIBUTE, contents);
  // Live (rsprox 3181 ticks 1961, 5342; 1718 t29-30, Leagues V, corroboration only): the bin's full bit goes on the op tick. The pull, the count,
  // sounds 2400/2579/2400 and the spam line come with it when clicked from beside the controls, a tick later after a walk.
  const amount = setFlourAmount(player, flourAmount(player) + 1, false);
  afterStep(player, () => {
    pullLever(player, object);
    sendFlourCount(player, amount);
    const sender = player.getPacketSender();
    for (const sound of CONTROLS_SOUNDS) sender.sendSound(sound, 1, 0);
    sender.sendTypedMessage(core.ChatType.SPAM, "You operate the hopper. The grain slides down the chute.");
    if (amount >= MAX_FLOUR) player.sendMessage("The flour bin downstairs is now full.");
  });
}

function emptyFlourBin(api, event) {
  const { player } = event;
  if (flourAmount(player) <= 0) {
    player.sendMessage(
      "The flour bin is already empty. You need to place wheat in the hopper upstairs first."
    );
    return;
  }
  if (!player.getInventory().containsNumber(ItemIdentifiers.POT)) {
    player.sendMessage("You need an empty pot to hold the flour in.");
    return;
  }
  player.getInventory().deleteNumber(ItemIdentifiers.POT, 1);
  const isCornflour = player.getAttribute(FLOUR_KIND_ATTRIBUTE) === "sweetcorn";
  player.getInventory().adds(isCornflour ? ItemIdentifiers.POT_OF_CORNFLOUR : ItemIdentifiers.POT_OF_FLOUR, 1);
  const amount = setFlourAmount(player, flourAmount(player) - 1);
  if (amount <= 0) player.setAttribute(FLOUR_KIND_ATTRIBUTE, null);
  // Live (rsprox 3181 ticks 3351, 3419): sound 2584 and a spam line. No loc: the client shows the bin from 5325.
  player.getPacketSender().sendSound(FLOUR_BIN_SOUND, 1, 0);
  player.getPacketSender().sendTypedMessage(
    core.ChatType.SPAM,
    amount <= 0
      ? "You fill a pot with the last of the flour in the bin."
      : "You fill a pot with flour from the bin."
  );
  if (!isCornflour) api.emitCustomEvent("windmill:flour-collected", { player });
}

module.exports = {
  name: "Windmill",
  description: "Windmill milling: fill the hopper with grain, operate the controls and empty the flour bin into a pot, as in Cook's Assistant.",
  register(api) {
    core = api.core;
    api.persistAttribute(HOPPER_ATTRIBUTE);
    api.persistAttribute(FLOUR_ATTRIBUTE);
    api.persistAttribute(FLOUR_KIND_ATTRIBUTE);
    api.onPlayerLogin(syncFlourOnLogin);
    api.onObjectInteraction("Hopper", { Fill: fillHopper });
    api.onObjectInteraction("Hopper controls", { Operate: operateHopperControls });
    api.onObjectInteraction("Flour bin", { Empty: emptyFlourBin.bind(null, api) });
    api.onItemOnObject("Grain", "Hopper", useGrainOnHopper, { noted: false });
    api.onItemOnObject((event) => fillSweetcornHopper(event, api), { noted: false });
  },
};
