/**
 * The mystical mirrors east of the Bandit Camp: Look-into shows where a diamond's warrior is.
 *
 * Capture (rsprox, a full Desert Treasure I run, rev 243, ticks 1291-1445), the same each time,
 * counted from the tick the click is handled (T):
 *  - T: the mirror plays loc animation 1922, a projectile 353 runs from it to the player (heights
 *    25, 45 cycles, no arc), sound 1635, and the screen fades to black (174, script 948 0,255,0,0,50);
 *  - T+2: the player is taken to the view tile and the minimap goes off (minimap_state 2, varbit
 *    6719); T+4 the camera is set over it (rates 232/0);
 *  - T+5: "You gaze into the mirror..." and the fade overlay gives way (166);
 *  - T+16: black at once (script 948 0,0,0,0,0, all six mirrors); T+17 the player returns to the
 *    mirror, camera reset, minimap back on; T+18 fade back in; T+20 the overlay closes.
 * The six views, by mirror (camera position, height 1000; looking at, height 100 unless noted):
 * the Shadow Dungeon's entrance, the Bandit Camp, the Pyramid (look height 400), the Smokey well,
 * the Morytania graveyard and the Trollheim ice cave. The player is hidden and can't be attacked
 * while away; live hides them through varp 1021, which no plugin owns. The minimap goes through
 * varbit 6719, as QuestScenes turns it off.
 */
const { died } = require("../../world/Landing");

module.exports = function createDesertTreasureIMirrors(api, { quest, stageMirrors, spent }) {
  const { Location, Animation, ObjectIdentifiers, Projectile, Sound } = api.core;
  const common = require("./Common.DesertTreasureI")(api);
  const { later, fade, closeFade } = common;
  const { lockViews } = require("../../world/ViewLock");

  const ANIMATION = 1922;
  const PROJECTILE = 353;
  const SOUND = 1635;
  const VIEW_OVERLAY = 166;
  const OVERLAY_UID = (161 << 16) | 1;
  const CAMERA_RATE = { rate: 232, rate2: 0 };
  const MINIMAP_STATE_VARBIT = 6719;
  const MINIMAP_OFF = 2;

  // view: where the player stands while looking; move/look: the camera (x, y, height).
  const VIEWS = new Map([
    [ObjectIdentifiers.MYSTICAL_MIRROR_3, { view: [2558, 3444], move: [2558, 3444, 1000], look: [2548, 3422, 100] }],
    [ObjectIdentifiers.MYSTICAL_MIRROR_2, { view: [3177, 2965], move: [3187, 2980, 1000], look: [3167, 2983, 100] }],
    [ObjectIdentifiers.MYSTICAL_MIRROR, { view: [3221, 2909], move: [3235, 2925, 1000], look: [3235, 2910, 400] }],
    [ObjectIdentifiers.MYSTICAL_MIRROR_6, { view: [3308, 2967], move: [3322, 2971, 1000], look: [3310, 2962, 100] }],
    [ObjectIdentifiers.MYSTICAL_MIRROR_5, { view: [3503, 3484], move: [3503, 3484, 1000], look: [3493, 3486, 100] }],
    [ObjectIdentifiers.MYSTICAL_MIRROR_4, { view: [2839, 3733], move: [2827, 3739, 1000], look: [2839, 3737, 100] }],
  ]);
  // Each mirror is a multiloc (varbit 392) whose root, one id below, is the cactus.
   for (const [id, view] of [...VIEWS]) VIEWS.set(id - 1, view);
   // Whether every diamond is earned, from the quest plugin: once they are, the spells have
   // faded (rsprox 3199 t8049, with all four warriors dead).

  /** Players looking into a mirror: where they stood and what to put back. */
  const looking = new Map();

  function viewFor(objectId) {
    return VIEWS.get(objectId) ?? null;
  }

  function lookIntoMirror({ player, objectId, object }) {
    const view = viewFor(objectId);
    if (!view || quest.getStage(player) < stageMirrors) return false;
    if (spent?.(player)) {
      player.sendMessage("The spell seems to have faded from this mirror.");
      return true;
    }
    if (looking.has(player)) return true;
    // A teleport or a death holds the player already, and lets go of them during the view.
    if (player.isTeleportingReturn?.() || player.getHitpoints?.() <= 0) return true;
    const sender = player.getPacketSender();
    const home = player.getLocation().clone();
    const mirror = object?.getLocation?.()?.clone?.() ?? home;
    const state = {
      home,
      hidden: player.isAppearanceHidden?.() === true,
      tasks: [],
      away: false,
    };
    looking.set(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    if (object) sender.sendObjectAnimation(object, new Animation(ANIMATION));
    new Projectile(mirror, home, null, PROJECTILE, 0, 45, Math.round(25 / 4), Math.round(25 / 4), null)
      .withAngle(0)
      .sendProjectile();
    sender.sendSound(SOUND, 1, 0);
    fade(player, true);
    const at = (ticks, action) => state.tasks.push(later(player, ticks, () => {
      if (looking.get(player) === state) action();
    }));
    at(2, () => {
      if (died(player)) return abandonView({ player });
      state.away = true;
      player.setAppearanceHidden?.(true);
      player.setUntargetable?.(true);
      sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF);
      player.moveTo(new Location(view.view[0], view.view[1], 0));
    });
    at(4, () => {
      sender.sendCameraMoveTo(...view.move, CAMERA_RATE);
      sender.sendCameraLookAt(...view.look, CAMERA_RATE);
    });
    at(5, () => {
      player.sendMessage("You gaze into the mirror...");
      sender.sendSubInterface(OVERLAY_UID, VIEW_OVERLAY, 1);
    });
    at(16, () => fade(player, true, true));
    at(17, () => comeBack(player));
    at(18, () => fade(player, false));
    at(20, () => {
      closeFade(player);
      looking.delete(player);
    });
    return true;
  }

  /** Back at the mirror, as the player was before looking. */
  function comeBack(player) {
    const state = looking.get(player);
    if (!state || !state.away) return;
    state.away = false;
    player.moveTo(state.home.clone());
    player.setAppearanceHidden?.(state.hidden);
    player.setUntargetable?.(false);
    player.getMovementQueue().setBlockMovement(false);
    player.getPacketSender().sendCameraReset();
    player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0);
  }

  /**
   * The view ends early: logging out (the player is put back first, so the save holds the mirror's
   * tile) or dying (put back to die beside the mirror, as they stood, with the fade and camera
   * restored). Its remaining steps are stopped, and each checks it is still this view before acting,
   * so none reaches the player's next life.
   */
  function abandonView({ player }) {
    const state = looking.get(player);
    if (!state) return;
    state.tasks.forEach((task) => task.stop());
    if (state.away) comeBack(player);
    else player.getMovementQueue().setBlockMovement(false);
    looking.delete(player);
    closeFade(player);
  }

  lockViews(api, (player) => looking.has(player));

  return { VIEWS, lookIntoMirror, abandonView, looking };
};
