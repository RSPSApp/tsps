/**
 * Grim Tales: drinking the shrink-me-quick by the mouse hole of the witch's house, which ends inside the hole.
 *
 * Source: the one recording found, rsprox.com fa746e61c0834004a78ca44d04ed3a17 (revision 243, normal world 512),
 * ticks 11022-11055. The ticks below count from the click.
 *
 * - 0: the potion becomes its vial, the player is held and the screen fades to black.
 * - 3: they stand in a copy of the house's ground floor, with a message box that has no "Click here to continue", and
 *   without the minimap, the experience drops and nine of the side tabs.
 * - 6: the camera; 9: the screen comes back.
 * - 12: the shrinking animation and its sound; 16: "Nnnngh!"; 19: the player turns and the camera goes down to them.
 * - 29: the screen fades to black; 31: they are in the mouse hole, with everything back, and the light comes back.
 * - 33: the player may move, the black overlay is closed, and the hole's music starts.
 * - With each of the four fades the health bar over the screen is hidden and emptied.
 *
 * Out of the hole again by a teleport, "The potion appears to have worn off." comes as they land, after the teleport's own
 * line (tick 11170).
 *
 * Not built: hidelocops, which this server has no packet for.
 *
 * Ours, as no recording shows it:
 * - drunk on another tile of the room than 2903,3466, the scene still plays there, where its camera looks;
 * - a logout, a lost connection or a server stop on the way ends in the hole;
 * - a death, or a move by anything but the scene, ends the scene and gives the potion back for its vial;
 * - a walk, a follow or a fight under way ends at the click, and hits that come in meanwhile land once the player is free;
 * - a pet that isn't a cat waits outside and is back in the hole;
 * - the hole's own ways out, and a death in it, give no line.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { settleAtShutdown } = require("../QuestShutdown");
const { taken } = require("../../world/Landing");

const DRINK_MESSAGE = "You drink the Shrink-Me-Quick potion.";
const BOX_TEXT = "You drink the potion.";
const SHOUT = "Nnnngh!";
const WORN_OFF_MESSAGE = "The potion appears to have worn off.";
/** Drunk, and not yet in the hole. */
const SHRINKING_ATTRIBUTE = "grim-tales:shrinking";
const MUSIC_HOLD_ATTRIBUTE = "music:hold"; // PlayerSession.MUSIC_HOLD_ATTRIBUTE

/** Live copies 6 x 6 chunks of the ground floor, 2888-2935 by 3456-3503. */
const COPY = { sourceChunk: [361, 432], size: 6, plane: 0 };
const BOUNDS = [[2888, 2935, 3456, 3503, 0]];
const ROOM_TILE = [2903, 3466, 0];
const FACE_WALL = [2902, 3466]; // west, at the camera
const FACE_AWAY = [2904, 3466];
const FIRST_CAMERA = [[2897, 3466, 750], [2903, 3466, 100], { rate: 30, rate2: 30 }];
const LOW_CAMERA = [[2901, 3467, 125], [2903, 3466, 50], { rate: 4, rate2: 4 }, { rate: 8, rate2: 4 }];
const SHRINK_ANIMATION = 6529; // grim_player_shrinking
const DRINK_SOUND = 3678; // grim_drink_shrinking_potion

/** fade_overlay in the atmosphere slot; script 948 takes [from colour, from alpha, to colour, to alpha, cycles]. */
const FADE = { slot: (161 << 16) | 1, overlay: 174, script: 948, out: [0, 255, 0, 0, 50], in: [0, 0, 0, 255, 50] };
const XP_DROPS = { slot: (161 << 16) | 9, group: 122 };
const MESSAGE_BOX = 229;
const BUSY_VARBIT = 12393;
/** What live sets beside cutscene_status for the scene. */
const SCENE_VARBITS = [["fov_clamp", 1], ["draw_distance_max_override", 1]];
const SCENE_VARPS = [["option_areasounds_override", 25], ["areasounds_override", 1]];
const SET_DRAW_DISTANCE_SCRIPT = 6021;
const HIGHLIGHTING_SCRIPT = { off: 5485, on: 5487 };
const SHAKE_AXES = 5;

const AT = { copy: 3, camera: 6, light: 9, shrink: 12, shout: 16, lowCamera: 19, black: 29, hole: 31, free: 33 };

/**
 * `potion` and `vial` are item ids, `hole` the tile the player ends on, and `inHole(location)` whether a tile is in the
 * mouse hole. The caller has checked that the potion may be drunk where the player stands.
 */
module.exports = function attachShrinking(api, { potion, vial, hole, inHole }) {
  const { Animation, CacheDefinitions, Item, Location, Mobile, StatementDialogue, Task, TaskManager, TradeState } = api.core;
  const Scenes = createQuestScenes(api);
  /** player -> { tick, slot, at, scene, landed, moving, overlay }; the state is its task's key. */
  const drinks = new WeakMap();
  /** Players whose teleport out of the hole landed this tick. */
  const outOfHole = new WeakSet();
  const holeTile = () => new Location(...hole);

  function fade(player, state, args) {
    state.overlay = player.getPacketSender().mountSubInterface(FADE.slot, FADE.overlay, 1, { postScripts: [{ scriptId: FADE.script, args }] });
    api.emitCustomEvent("boss-hud:reset", { player });
  }

  /** The scene's own moves are no way out of it (see `moved`). */
  function ownMove(state, move) {
    state.moving = true;
    try {
      move();
    } finally {
      state.moving = false;
    }
  }

  function start(player, slot) {
    if (drinks.has(player) || taken(player)) return;
    const inventory = player.getInventory();
    if (inventory.get(slot)?.getId() !== potion) return;
    const state = { tick: 0, slot, at: player.getLocation().clone(), scene: null, landed: false, moving: false, overlay: null };
    drinks.set(player, state);
    player.setAttribute(SHRINKING_ATTRIBUTE, true);
    player.sendMessage(DRINK_MESSAGE);
    inventory.setItem(slot, new Item(vial)).refreshItems();
    player.getCombat().reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    player.delayFor(AT.free);
    player.getCombat().getHitQueue().holdIncomingFor(AT.free, { ownDamage: true });
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    fade(player, state, FADE.out);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, state, false); }
      execute() { play(player, state); }
    })());
  }

  /** The camera moves only in the copy: if none could be opened, nothing would give it back. */
  const steps = {
    [AT.copy]: enterCopy,
    [AT.camera]: (player, state) => { if (state.scene) Scenes.camera(player, ...FIRST_CAMERA); },
    [AT.light]: (player, state) => { fade(player, state, FADE.in); },
    [AT.shrink]: shrink,
    [AT.shout]: (player) => { player.forceChat(SHOUT); },
    [AT.lowCamera]: lowCamera,
    [AT.black]: (player, state) => { fade(player, state, FADE.out); },
    [AT.hole]: land,
    [AT.free]: release,
  };

  function play(player, state) {
    // A death that began, a teleport under way, and a move that wasn't a `moveTo` (see `moved`). It is before the death takes any item.
    if (taken(player) || !player.getLocation().equals(state.at)) {
      breakOff(player);
      return;
    }
    state.tick++;
    steps[state.tick]?.(player, state);
  }

  /** The scene's view on or off, beside what `Scenes.controls` does: the experience drops, the field of view and the area sounds. */
  function setView(player, on) {
    const sender = player.getPacketSender();
    for (const [name, value] of SCENE_VARBITS) sender.sendVarbit(CacheDefinitions.getVarbitId(name), on ? value : 0);
    for (const [name, value] of SCENE_VARPS) sender.sendConfig(CacheDefinitions.getVarpId(name), on ? value : 0);
    if (on) sender.closeSubInterface(XP_DROPS.slot);
    else if (player.getAttribute(api.core.XPDROPS_ENABLED_ATTRIBUTE) === true) sender.sendSubInterface(XP_DROPS.slot, XP_DROPS.group, 1);
    sender.sendInterfaceScript(SET_DRAW_DISTANCE_SCRIPT);
    sender.sendInterfaceScript(on ? HIGHLIGHTING_SCRIPT.off : HIGHLIGHTING_SCRIPT.on);
  }

  function closeWindows(player) {
    if (player.getTrading().getState() >= TradeState.TRADE_SCREEN) player.getTrading().closeTrade();
    player.getPacketSender().sendInterfaceRemoval();
  }

  function enterCopy(player, state) {
    const sender = player.getPacketSender();
    // A window that another player opened on them since the click, such as a trade, does not come along.
    closeWindows(player);
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, true);
    ownMove(state, () => {
      state.scene = Scenes.open(player, "shrink-me-quick", BOUNDS, { barsFollowers: true, allowSummonPet: false },
        { instance: COPY, at: ROOM_TILE, exit: hole });
    });
    state.at = player.getLocation().clone();
    Scenes.controls(player, true, true);
    setView(player, true);
    for (let axis = 0; axis < SHAKE_AXES; axis++) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
    Scenes.face(player, FACE_WALL);
    StatementDialogue.send(player, BOX_TEXT, false);
  }

  function shrink(player) {
    Scenes.face(player, FACE_WALL);
    player.performAnimation(new Animation(SHRINK_ANIMATION));
    player.getPacketSender().sendSound(DRINK_SOUND, 1, 0);
  }

  function lowCamera(player, state) {
    Scenes.face(player, FACE_AWAY);
    if (state.scene) Scenes.camera(player, ...LOW_CAMERA);
  }

  /** Out of the copy, on the real tile it stands for, with the tabs, the minimap, the camera and the view back and the box closed. */
  function leaveCopy(player, state) {
    if (!state.scene) return;
    state.scene = null;
    ownMove(state, () => Scenes.end(player, false));
    setView(player, false);
    player.getPacketSender().closeInterface(MESSAGE_BOX);
  }

  function land(player, state) {
    state.landed = true;
    player.setAttribute(SHRINKING_ATTRIBUTE, false);
    leaveCopy(player, state);
    ownMove(state, () => player.moveTo(holeTile()));
    state.at = player.getLocation().clone();
    player.setPositionToFace(null);
    player.getMovementQueue().setBlockMovement(true);
    fade(player, state, FADE.in);
  }

  /** Lets go of the player and the screen. */
  function release(player, state) {
    drinks.delete(player);
    TaskManager.cancelTasks(state);
    player.setAttribute(SHRINKING_ATTRIBUTE, false);
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, null);
    player.getMovementQueue().setBlockMovement(false);
    player.endDelay();
    player.getCombat().getHitQueue().releaseIncomingHold();
    const sender = player.getPacketSender();
    sender.sendVarbit(BUSY_VARBIT, 0);
    if (state.overlay) sender.closeSubInterfaceMount(state.overlay);
  }

  /** Something else has the player: a death, or a move that isn't the scene's. Before the hole, the potion was not used. */
  function breakOff(player, target = player.getLocation()) {
    const state = drinks.get(player);
    if (!state) return;
    const giveBack = !state.landed && !inHole(target);
    leaveCopy(player, state);
    release(player, state);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    if (giveBack) {
      closeWindows(player);
      handBack(player, state.slot);
    }
    if (!taken(player)) return;
    // A death or a teleport under way holds the player itself, and lets go when it is over.
    player.getMovementQueue().setBlockMovement(true);
    player.setUntargetable(true);
  }

  /** The potion again, in place of its vial. */
  function handBack(player, slot = -1) {
    const inventory = player.getInventory();
    const at = inventory.get(slot)?.getId() === vial ? slot : inventory.getSlotForItemId(vial);
    if (at >= 0) inventory.setItem(at, new Item(potion)).refreshItems();
    else inventory.forceAdd(player, new Item(potion));
  }

  /** Before any move but a walk. */
  function moved(mobile, target) {
    const state = drinks.get(mobile);
    if (state && !state.moving) breakOff(mobile, target);
  }

  /** A server stop saves the player without a logout, and may be called off: the drink ends in the hole at once. */
  function settle(player) {
    const state = drinks.get(player);
    if (!state) return;
    if (taken(player)) {
      breakOff(player);
      return;
    }
    if (!state.landed) land(player, state);
    release(player, state);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }

  function logout(player) {
    const state = drinks.get(player);
    if (!state) return;
    drinks.delete(player);
    TaskManager.cancelTasks(state);
    player.setAttribute(SHRINKING_ATTRIBUTE, false);
    if (state.landed) return;
    if (state.scene) Scenes.end(player, true);
    player.setLocation(holeTile());
  }

  /** A save made on the way, with the vial, by a server that went down after it: the login ends in the hole. */
  function login(player) {
    const shrinking = player.getAttribute(SHRINKING_ATTRIBUTE);
    if (shrinking) player.setAttribute(SHRINKING_ATTRIBUTE, false);
    if (shrinking === true) player.moveTo(holeTile());
    // Moved elsewhere while offline, so they never got there.
    else if (api.displacedAttribute(player, SHRINKING_ATTRIBUTE) === true) handBack(player);
  }

  function teleported({ player, from }) {
    if (from && inHole(from) && !inHole(player.getLocation())) outOfHole.add(player);
  }

  /** In the player's own turn, so after what the teleport says itself as it lands, such as a necklace's uses left. */
  function sayWornOff({ player }) {
    if (outOfHole.delete(player)) player.sendMessage(WORN_OFF_MESSAGE);
  }

  api.persistAttribute(SHRINKING_ATTRIBUTE, false, { boundToPlace: true });
  holdSceneClicks(api, (player) => drinks.has(player));
  Mobile.onBeforeTeleport(moved);
  api.onCustomEvent("teleport:landed", teleported);
  api.onPlayerProcess(sayWornOff);
  settleAtShutdown(api, settle);

  return { start, login, logout };
};
