/**
 * The way down into the Chasm of Tears with a light creature, from the tick after it has carried the player over the
 * drop (3224,9524; TearsOfGuthix.Quest.js) to the chasm floor.
 *
 * rsprox: 226/1696 t424-452 and t1237-1265, 227/552 t14225-14253, 227/1754 t19422-19450, 227/910259 t5023-5051,
 * 227/910330 t18663-18691, 227/910655 t2883-2911, 234/3308 t457-485; the quest's first descent 226/1698 t6873-6905. All
 * agree tick for tick. From the tick after the last step: the screen fades to black; a tick later the minimap goes; a
 * tick later the player is on 4095,4607,3 facing 1601 with the music off; a tick later the fall (animation, light in
 * spotanim slot 5, fov_clamp 3 and the camera); a tick later the screen comes back. 17 ticks into the fall it fades to
 * black, and three ticks after that the player is on 4075,4601,0 facing west, with synth 1792 and the camera back. The
 * screen, the minimap and the music come back two ticks later, and the player can move two ticks after that.
 * `busy`, on since the creature was attracted, goes off with the screen (227/552 t14251, 227/1754 t19448), and here on
 * every way out before that.
 *
 * On the first descent (stage 710) Movario turns to the player a tick after the last step, casts his light spell at them
 * a tick later, and the screen goes black two ticks after the cast. The stage moves on as they land, and their line
 * ("Interesting... Some of the light creatures followed me!") comes with the screen. Later descents have neither.
 *
 * Ours (no recording): the player cannot teleport during the fall; a logout before the floor saves them on the ledge
 * tile they left (the ledge by Movario if the server stopped); one who dies over the drop does not fall, and a death on
 * the way down leaves its grave on that ledge tile.
 */
const DROP_TILE = [4095, 4607, 3];
const DROP_FACE = [4100, 4606]; // angle 1601: a little south of east
const FLOOR_TILE = [4075, 4601, 0];
const CAMERA = { from: [4095, 4599, 490], look: [4095, 4607, 465] };
const FALL_ANIMATION = 11292; // luc2_chasm_cutscene_player
const FALL_LIGHT = 2872; // luc2_chasm_cutscene_player_light_spot
const FALL_LIGHT_SLOT = 5;
const LAND_SOUND = 1792; // light_creature_down
const FOV_CLAMP = 4606, FOV_FALL = 3;
const MINIMAP_STATE = 6719, MINIMAP_OFF = 2;
const SILENCE = 147;
const SILENCE_FADES = { fadeOutDelay: 0, fadeOutSpeed: 50, fadeInDelay: 0, fadeInSpeed: 0 };
const MUSIC_HOLD = "music:hold";
/** Movario's light spell: human_caststrike, movario_light_casting, movario_light_travel and its synth. */
const SPELL = { animation: 711, graphic: 2874, height: 92, projectile: 2875, start: 51, end: 90, startHeight: 43, endHeight: 31, sound: 128 };
/** Ticks from the fade to black at the top. */
const AT = { minimap: 1, drop: 2, fall: 3, show: 4, black: 20, land: 23, back: 25, free: 27 };
/** On the first descent the fade waits three ticks more, for the spell. */
const SPELL_TICKS = { cast: 1, fade: 3 };

module.exports = function registerDescent({ api, isFirst, enter, inChasm, landed, movario }) {
  const { Animation, Graphic, Location, Projectile, Task, TaskManager } = api.core;
  const { createQuestScenes } = require("../QuestScenes");
  const Scenes = createQuestScenes(api);
  /** Player -> { key, exit, release, fallen }: `exit` is the ledge tile they left, `fallen` once they are off the ledge. */
  const descents = new WeakMap();
  const tile = ([x, y, z]) => new Location(x, y, z);
  const active = (player) => descents.has(player);
  const endBusy = (player) => player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId("busy"), 0);

  function free(player) {
    const descent = descents.get(player);
    if (!descent) return null;
    descents.delete(player);
    TaskManager.cancelTasks(descent.key);
    descent.release();
    player.setAttribute(MUSIC_HOLD, null);
    player.getMovementQueue().setBlockMovement(false);
    return descent;
  }

  /** Taken out of it (a death's respawn, an administrator's teleport): the client gets its screen, minimap and camera back. */
  function stop(player) {
    if (!free(player)) return;
    endBusy(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(FOV_CLAMP, 0);
    sender.sendVarbit(MINIMAP_STATE, 0);
    sender.sendCameraReset();
    Scenes.closeFade(player);
  }

  /** A logout on the way down puts them back on the ledge; false when there was nothing to put back. */
  function logout(player) {
    const descent = free(player);
    if (descent) endBusy(player);
    if (!descent || descent.landed) return false;
    player.setLocation(descent.exit.clone());
    return true;
  }

  /** One who dies on the way down (poison) leaves their grave on the ledge, not in the air. */
  function graveOnLedge(request) {
    const descent = descents.get(request.player);
    if (descent && !descent.landed) request.tile = { x: descent.exit.getX(), y: descent.exit.getY(), z: descent.exit.getZ() };
  }

  function castSpell(player) {
    const caster = movario(player);
    if (!caster) return;
    caster.performAnimation(new Animation(SPELL.animation));
    caster.performGraphic(Graphic.atHeight(SPELL.graphic, SPELL.height));
    Projectile.createProjectile(caster, player, SPELL.projectile, SPELL.start, SPELL.end, SPELL.startHeight, SPELL.endHeight)
      .sendProjectile();
    player.getPacketSender().sendSound(SPELL.sound, 1, 0);
  }

  function drop({ player, exit, release }) {
    if (player.getHitpoints() <= 0) {
      release();
      player.moveTo(exit.clone());
      player.getMovementQueue().setBlockMovement(false);
      endBusy(player);
      return;
    }
    const first = isFirst(player);
    const sender = player.getPacketSender();
    const key = {};
    const descent = { key, exit, release, landed: false };
    let expected = player.getLocation().clone();
    descents.set(player, descent);
    const steps = {
      0() { Scenes.fade(player, true); },
      [AT.minimap]() { sender.sendVarbit(MINIMAP_STATE, MINIMAP_OFF); },
      [AT.drop]() {
        player.setAttribute(MUSIC_HOLD, true);
        expected = tile(DROP_TILE);
        enter(player, expected.clone());
        player.setPositionToFace(tile([...DROP_FACE, DROP_TILE[2]]));
        player.getMovementQueue().setBlockMovement(true);
        sender.sendSong(SILENCE, SILENCE_FADES);
        descent.release();
        descent.release = () => {};
      },
      [AT.fall]() {
        sender.sendVarbit(FOV_CLAMP, FOV_FALL);
        player.performAnimation(new Animation(FALL_ANIMATION));
        player.performGraphicInSlot(FALL_LIGHT_SLOT, new Graphic(FALL_LIGHT));
        Scenes.camera(player, CAMERA.from, CAMERA.look);
      },
      [AT.show]() { Scenes.fade(player, false); },
      [AT.black]() { Scenes.fade(player, true); },
      [AT.land]() {
        descent.landed = true;
        sender.sendVarbit(FOV_CLAMP, 0);
        expected = tile(FLOOR_TILE);
        player.moveTo(expected.clone());
        player.setPositionToFace(tile([FLOOR_TILE[0] - 1, FLOOR_TILE[1], FLOOR_TILE[2]]));
        player.performAnimation(new Animation(-1));
        sender.sendCameraReset();
        sender.sendSound(LAND_SOUND, 1, 0);
        landed(player);
      },
      [AT.back]() {
        sender.sendVarbit(MINIMAP_STATE, 0);
        descent.shown = true;
        endBusy(player);
        player.setAttribute(MUSIC_HOLD, null);
        Scenes.fade(player, false);
        landed.back(player);
        if (first) landed.speak(player);
      },
      [AT.free]() {
        Scenes.closeFade(player);
        free(player);
      },
    };
    let tick = first ? -SPELL_TICKS.fade : 0;
    const run = () => {
      if (first && tick === -SPELL_TICKS.fade) movario(player)?.setPositionToFace(player.getLocation().clone());
      if (first && tick === SPELL_TICKS.cast - SPELL_TICKS.fade) castSpell(player);
      steps[tick]?.();
    };
    run();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, key, false); }
      execute() {
        if (player.isRegistered?.() === false || !player.getLocation().equals(expected) || (tick >= AT.drop && !inChasm(player))) {
          this.stop();
          stop(player);
          return;
        }
        tick++;
        run();
        if (tick >= AT.free) this.stop();
      }
    })());
  }

  api.onCustomEvent("tears-of-guthix:chasm-drop", drop);
  api.onCustomEvent("gravestones:grave-location", graveOnLedge);
  return { active, logout, shown: (player) => descents.get(player)?.shown === true };
};
