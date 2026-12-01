/**
 * What Secrets of the North's units share: its stage and sub-flags, the quest's private scenes
 * (QuestScenes), dialogue boxes, and the packets its captured moments send.
 */
const { createQuestScenes, hideSideTabs, restoreSideTabs } = require("../QuestScenes");
const { startTranscript, questLink } = require("../QuestRuntime");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { STAGE, VARBIT, DUNGEON, EVIDENCE, TOLD, QUESTION, FAMILY, ATTRIBUTE } = require("./Stages.SecretsOfTheNorth");

const PAGE = "Secrets of the North";
const GENERALS_SHADOW = "the_generals_shadow";

module.exports = function createShared(api) {
  const core = api.core;
  const {
    ActionDialogue, Animation, DialogueChainBuilder, DoubleItemStatementDialogue, GameObject, Graphic,
    ItemStatementDialogue, Location, NpcDialogue, ObjectManager, PlayerDialogue, Projectile, StatementDialogue,
  } = core;

  const ctx = { api, core, PAGE, quest: null, sceneEnds: new Map() };

  const scenes = createQuestScenes(api, {
    recoveryAttribute: ATTRIBUTE.SCENE_EXIT,
    onEnd: (player, scene, logout) => ctx.sceneEnds.get(scene.name)?.(player, scene, logout),
  });
  ctx.scenes = scenes;

  // ------------------------------------------------------------------ progress

  const stage = (player) => ctx.quest.getStage(player);
  const bits = (player, key) => Math.max(0, Number(player.getAttribute(key)) || 0);
  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const freeSlots = (player) => player.getInventory().getFreeSlots();

  function isQuestComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Every sub-flag of varps 3742 and 3743 as this player has them, zeroes included. */
  function sync(player) {
    const packet = player.getPacketSender();
    const at = stage(player);
    const evidence = bits(player, ATTRIBUTE.EVIDENCE);
    const told = bits(player, ATTRIBUTE.TOLD);
    const questions = bits(player, ATTRIBUTE.QUESTIONS);
    const family = bits(player, ATTRIBUTE.FAMILY);
    const trail = bits(player, ATTRIBUTE.TRAIL);
    const dungeon = bits(player, ATTRIBUTE.DUNGEON);
    const braziers = bits(player, ATTRIBUTE.BRAZIERS);
    const send = (id, value) => packet.sendVarbit(id, Number(value) | 0);
    const started = at >= STAGE.STARTED;
    const startReady = started || isQuestComplete(player, GENERALS_SHADOW);
    // Set as The General's Shadow ends (capture tick 5798); the window is mended as the player reaches the cult.
    send(VARBIT.START_READY, startReady);
    send(VARBIT.WINDOW_BROKEN, startReady && at < STAGE.KHAZARD_SUMMONED);
    send(VARBIT.INSPECTED_WALL, Boolean(evidence & EVIDENCE.WALL));
    send(VARBIT.INSPECTED_BODY, Boolean(evidence & EVIDENCE.BODY));
    send(VARBIT.INSPECTED_WINDOW, Boolean(evidence & EVIDENCE.WINDOW));
    send(VARBIT.INSPECTED_CHEST, Boolean(evidence & EVIDENCE.CHEST));
    send(VARBIT.EXPLAINED_BODY, Boolean(told & TOLD.BODY));
    send(VARBIT.EXPLAINED_WINDOW, Boolean(told & TOLD.WINDOW));
    send(VARBIT.EXPLAINED_CHEST, Boolean(told & TOLD.CHEST));
    // The trail marks clear as Khazard is summoned (capture tick 6607).
    VARBIT.TRAIL.forEach((id, index) => send(id, Boolean(trail & (1 << index)) && at < STAGE.KHAZARD_SUMMONED));
    send(VARBIT.ENTRY_CULTIST, started && at < STAGE.CULT);
    send(VARBIT.CLIVET_VISIBLE, started);
    send(VARBIT.QUESTIONED_WIFE, Boolean(family & FAMILY.WIFE));
    send(VARBIT.QUESTIONED_SON, Boolean(family & FAMILY.SON));
    send(VARBIT.GHORROCK_QUESTION, Boolean(questions & QUESTION.KILLER));
    send(VARBIT.RITUAL_QUESTION, Boolean(questions & QUESTION.RITUAL));
    send(VARBIT.ARDOUGNE_TELEPORT, Boolean(dungeon & DUNGEON.ARDOUGNE_TELEPORT));
    send(VARBIT.LEVER, dungeon & DUNGEON.LEVER_PULLED ? 2 : dungeon & DUNGEON.LEVER_FITTED ? 1 : 0);
    // Live clears the four as the last is lit and sets the chest's bit (capture tick 7437).
    const order = [4, 1, 3, 2];
    VARBIT.BRAZIERS.forEach((id, index) => send(id, braziers > index && braziers < order.length ? order[index] : 0));
    send(VARBIT.BRAZIER_CHEST, Boolean(dungeon & DUNGEON.BRAZIERS_LIT));
    send(VARBIT.GATE_1, Boolean(dungeon & DUNGEON.DIRECTION_GATE));
    send(VARBIT.GATE_2, Boolean(dungeon & DUNGEON.WORD_GATE));
  }

  function setStage(player, value) {
    if (stage(player) === value) return;
    player.setAttribute(ATTRIBUTE.MODEL, 2);
    ctx.quest.setStage(player, value);
    sync(player);
  }

  /** Forward only: a replayed line or box never takes progress back. */
  function advance(player, value) {
    if (stage(player) < value) setStage(player, value);
  }

  function addBits(player, key, add) {
    const next = bits(player, key) | add;
    if (next === bits(player, key)) return false;
    player.setAttribute(key, next);
    sync(player);
    return true;
  }

  function give(player, itemId) {
    if (!has(player, itemId)) player.getInventory().adds(itemId, 1);
  }

  function take(player, itemId, amount = 1) {
    if (player.getInventory().getAmount(itemId) >= amount) player.getInventory().deleteNumber(itemId, amount);
  }

  // ------------------------------------------------------------------ dialogue

  function play(player, npcId, variant, select) {
    return startTranscript(api, player, npcId, PAGE, variant, select);
  }

  function chain(player, ...entries) {
    const builder = new DialogueChainBuilder();
    entries.forEach((entry, index) => builder.add(entry(index)));
    player.getDialogueManager().startDialogues(builder);
  }

  const closeEntry = (player, after) => (index) => new ActionDialogue(index, {
    execute: () => {
      player.getPacketSender().sendInterfaceRemoval();
      after?.();
    },
  });

  /** A message box, with one or two item models as live shows hand-outs. */
  function box(player, text, items = [], after) {
    const [first, second] = items;
    chain(player,
      (index) => first === undefined
        ? new StatementDialogue(index, text)
        : second === undefined
          ? new ItemStatementDialogue(index, first, text)
          : new DoubleItemStatementDialogue(index, first, second, text),
      closeEntry(player, after));
  }

  /** The empty chatbox live holds a cutscene behind. */
  function hold(player) {
    scenes.hold(player);
  }

  function playerLine(player, text, after) {
    chain(player, (index) => new PlayerDialogue(index, text), closeEntry(player, after));
  }

  function npcLine(player, npcId, text, after) {
    chain(player, (index) => new NpcDialogue(index, npcId, text), closeEntry(player, after));
  }

  /** A transcript message live shows as a box (the runtime would only print it). */
  function asBox(event, ...items) {
    event.box = items.length ? { items } : { statement: true };
  }

  // ------------------------------------------------------------------ the world

  /** The source tile a location stands for (the location itself outside the quest's instances). */
  function source(player, location) {
    if (!location) return null;
    const at = location instanceof Location
      ? location
      : new Location(location.x ?? location.getX?.(), location.y ?? location.getY?.(), location.z ?? location.getZ?.() ?? 0);
    return scenes.toSource(player, at);
  }

  const isAt = (location, [x, y, z = 0]) =>
    !!location && location.getX() === x && location.getY() === y && location.getZ() === z;

  const sceneName = (player) => scenes.get(player)?.name ?? null;

  /** Runs `callback` after `ticks` if the player is still in the same scene they were in. */
  function later(player, ticks, callback) {
    const scene = scenes.get(player);
    scenes.later(player, ticks, () => {
      if (scenes.get(player) !== scene) return;
      callback();
    });
  }

  const anim = (mobile, id, delay = 0) => mobile.performAnimation(new Animation(id, delay));

  function graphic(id, height = 0, delay = 0) {
    const gfx = new Graphic(id);
    gfx.height = height;
    gfx.delay = delay;
    return gfx;
  }

  const spot = (mobile, id, height = 0, delay = 0) => mobile.performGraphic(graphic(id, height, delay));

  function mapSpot(player, tile, id, height = 0, delay = 0) {
    player.getPacketSender().sendGraphic(graphic(id, height, delay), scenes.tileFor(player, tile));
  }

  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);

  function music(player, track) {
    api.emitCustomEvent("music:unlock-track", { player, trackId: track });
    player.getPacketSender().sendSong(track);
  }

  /** A projectile between two tiles or mobiles in the player's scene (capture MapProjAnim fields). */
  function projectile(player, from, to, { id, startHeight, endHeight, start, end, angle, progress }) {
    const tileOf = (thing) => (thing instanceof Location ? thing : Projectile.centreOf(thing));
    new Projectile(tileOf(from), tileOf(to), to instanceof Location ? null : to, id, start, end, startHeight, endHeight,
      player.getPrivateArea?.() ?? null).withAngle(angle).withProgress(progress).sendProjectile();
  }

  /** A loc the player alone sees for `ticks`, then the one it covered (or nothing) again. */
  function flashLoc(player, id, tile, type, face, ticks, restoreId) {
    const at = scenes.tileFor(player, tile);
    const object = new GameObject(id, at, type, face, player.getPrivateArea?.() ?? null);
    player.getPacketSender().sendObject(object);
    scenes.later(player, ticks, () => {
      if (restoreId === undefined) {
        player.getPacketSender().sendObjectRemoval(object);
        return;
      }
      player.getPacketSender().sendObject(new GameObject(restoreId, at.clone(), type, face, player.getPrivateArea?.() ?? null));
    });
  }

  /**
   * A loc in the player's scene, registered for real so it can be clicked. Live's adds replace the
   * map loc of their shape on the tile (a door becomes a walkable "noop" wall), so the copy's own
   * loc and its collision go first.
   */
  function sceneLoc(scene, id, [x, y, z = 0], type = 10, face = 0) {
    const covered = scene.area?.getTemplateObject?.(scenes.tileFor(scene, [x, y, z]), type);
    if (covered && covered.getId() !== id) ObjectManager.deregister(covered, true);
    return scenes.loc(scene, { id, x, y, z, type, face });
  }

  function removeLoc(scene, object) {
    if (!object) return;
    const index = scene.locs.indexOf(object);
    if (index >= 0) scene.locs.splice(index, 1);
    ObjectManager.deregister(object, true);
  }

  /** The cinematic client state of a captured cutscene: ops hidden, minimap off, side tabs closed. */
  function cinematic(player, on) {
    scenes.controls(player, on, true);
    player.getPacketSender().sendHideLocOps?.(on);
    if (on) hideSideTabs(player);
    else restoreSideTabs(player);
  }

  /** Walks the player through a cutscene step, movement otherwise held. */
  function cutsceneWalk(player, tile) {
    player.getMovementQueue().setBlockMovement(false);
    scenes.walk(player, tile);
  }

  function camera(player, move, look, rate = 232, rate2 = 100) {
    scenes.camera(player, move, look, { rate, rate2 });
  }

  /** Walks the player through an opened wall or gate to a tile of their scene, one tile a tick. */
  function forceWalk(player, tile, delay = 0) {
    const at = scenes.tileFor(player, tile);
    const steps = [...(delay > 0 ? [{ wait: delay }] : []), { walk: [[at.getX(), at.getY()]] }];
    ObstacleRunner.run({ player }, steps);
  }

  ObstacleRunner.init(api);

  Object.assign(ctx, {
    stage, setStage, advance, bits, addBits, has, give, take, freeSlots, isQuestComplete, sync, questLink,
    play, box, hold, playerLine, npcLine, asBox,
    source, isAt, sceneName, later, anim, spot, mapSpot, graphic, sound, music, projectile, flashLoc, sceneLoc,
    removeLoc, cinematic, cutsceneWalk, camera, forceWalk,
  });
  return ctx;
};
