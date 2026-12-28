/**
 * Swan Song's two cutscenes, tick for tick as recorded (RSProx 20261226T164607-dc3eca5, revision 243), in copies of the map,
 * and the queen's fight, which the second runs into:
 *
 * - Herman's tales of the Wise Old Man (ticks 2715-2828): five shots, each in a copy of its own.
 * - The final battle (4603-4798): the skeletons against the sea trolls, the Wise Old Man against their general, and the
 *   queen's wave that floors him.
 * - The Sea Troll Queen (4798-4949), in the battle's last copy with the Wise Old Man still on the ground: the player is free
 *   from 4798 and is back on the real map, on the same tile, four ticks after her death. Her attacks are Combat.SwanSong.js's.
 *
 * `data/swan-song-scenes.json` has every event by its tick from the first fade, in source coordinates. A row is an event
 * and its arguments, the same as those of `rows` below; `who` is "player" or the name an "add" gave an actor.
 *
 * Nothing in either cutscene waits for the player, who is held in it.
 *
 * Herman, Franklin and Arnold are in the battle's copy, as recorded. The client is told of them only within 15 tiles: Herman
 * from the start, Franklin until the player is put on the shore, and Arnold as he walks in and out of view, with every step
 * it saw. Ours: out of view Arnold waits on the tile his next recorded step comes from, and Franklin where he was last seen.
 */
const createHold = require("./Hold.GreatBrainRobbery");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const CameraShake = require("../../interface/CameraShake.plugin");
const RECORDED = require("./data/swan-song-scenes.json");

/** Ticks from the first fade: `opens` in the first copy, `ends` the cutscene. */
const TALES = { name: "tales", events: RECORDED.flashbacks, opens: 2, ends: 110, fadesIn: 1, talks: 3 };
const BATTLE = { name: "battle", events: RECORDED.battle, opens: 3, ends: 195, lastLine: 186 };

/** The queen's fight for a player who comes back to it: the battle's copy as its cutscene leaves it. */
const SHORE = [2345, 3692];
const QUEEN = { id: 4315, tile: [2345, 3702, 0] };
const FLOORED_MAN = { id: 4307, tile: [2347, 3692, 0], direction: 6 }; // swan_wom_coma
const HERMAN = 4291;
/**
 * The colony's people as the battle leaves them. Those with a `radius` then walk about that far round `home`, which takes in
 * the tiles they were recorded on.
 */
const PEOPLE = [
  { id: HERMAN, tile: [2354, 3683, 0], direction: 6 },
  { id: 4292, tile: [2344, 3667, 0], direction: 4, home: [2342, 3667, 0], radius: 2 }, // Franklin
  { id: 4293, tile: [2330, 3691, 0], direction: 0, home: [2329, 3689, 0], radius: 3 }, // Arnold
];
/** All of the colony, which its walls and the sea close; its gate leads out of the copy. */
const COLONY = [[2304, 2360, 3663, 3710, 0]];
/** Ticks after her death: the real map, and then the player's line. */
const LEAVES_AFTER = 4, SPEAKS_AFTER = 1;

const COPY_CHUNKS = 13;
/** The chunks a copy has on the near side of the player's own. */
const CHUNKS_BEFORE = 6;
/** How far from where they are put a scene moves the player. */
const REACH = 10;

const WISE_OLD_MAN = 2112; // wom_cutscene_2
const FLOORED = 601; // chatdrunk2
const LAST_STAND = 546;
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
const SHAKE_AXES = 5;
const HEALTH_BAR_WIDTH = 30;
/** ForceMovement reads 0 as north, so south goes as its own number for it. */
const SOUTH = 2;
/** An actor's steps are the recording's: the general wades in from water the map blocks, and they pass each other. */
const GOES_ANYWHERE = ["movement:walk-through-entities", "movement:ignore-clipping"];

/** `queenDies(player)` runs as she falls, and `queenBeaten(player)` once the player is out of the copy. */
module.exports = function createScenes(api, { recoveryAttribute, queenDies, queenBeaten }) {
  const { Animation, CacheDefinitions, ForceMovement, Graphic, Item, ItemOnGroundManager, Location, NpcDialogue, ObjectManager, StatementDialogue } = api.core;

  const Scenes = createQuestScenes(api, {
    recoveryAttribute,
    ownHold: true,
    onEnd: (player, scene, logout) => {
      player.setNpcTransformationId(-1);
      if (!logout) view(player, false);
      if (scene.left || logout) Hold.cancel(player);
      scene.over?.(player, logout);
    },
  });
  const Hold = createHold(api, Scenes);
  holdSceneClicks(api, inScene);

  /** Held in one of the cutscenes; the queen's fight is not one. */
  function inScene(player) {
    const scene = Scenes.get(player);
    return Hold.has(player) || (scene !== null && !scene.queen);
  }

  /** What live sets for a cutscene besides the scene's own controls: the view, and area sounds at the player's volume. */
  function view(player, on) {
    const sender = player.getPacketSender();
    for (const name of ["fov_clamp", "draw_distance_max_override"]) sender.sendVarbit(CacheDefinitions.getVarbitId(name), on ? 1 : 0);
    sender.sendConfig(CacheDefinitions.getVarpId("option_areasounds_override"), on ? Number(sender.getVarp(AREA_SOUND_VOLUME_VARP)) || 0 : 0);
    sender.sendConfig(CacheDefinitions.getVarpId("areasounds_override"), on ? 1 : 0);
    for (let axis = 0; axis < SHAKE_AXES; axis++) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
  }

  const copyAt = ([x, y]) => ({ sourceChunk: [Math.floor(x / 8) - CHUNKS_BEFORE, Math.floor(y / 8) - CHUNKS_BEFORE], size: COPY_CHUNKS });
  const boundsAt = ([x, y]) => [[x - REACH, x + REACH, y - REACH, y + REACH, 0]];

  /** What each row of the data does; the arguments are the row's. */
  function rows(player, scene) {
    const sender = player.getPacketSender();
    const { cast } = scene;
    const mobile = (who) => (who === "player" ? player : cast.get(who));
    const tile = (x, y) => Scenes.tileFor(scene, [x, y, 0]);
    return {
      /** A new copy of the map, with the player at x, y; what was in the last one is gone. */
      copy(x, y) {
        cast.clear();
        Scenes.swap(scene, copyAt([x, y]), [x, y, 0], boundsAt([x, y]));
      },
      add(who, id, x, y, direction) {
        const npc = Scenes.actor(scene, id, [x, y, 0], null, { direction });
        for (const flag of GOES_ANYWHERE) npc?.setFlag(flag);
        cast.set(who, npc);
      },
      del(who) {
        Scenes.removeActor(scene, cast.get(who));
        cast.delete(who);
      },
      form: (who, id) => mobile(who)?.setNpcTransformationId(id),
      walk: (who, x, y) => Scenes.walk(cast.get(who), [x, y, 0]),
      move: (x, y) => Scenes.place(player, [x, y, 0]),
      /** The player's glide from one tile to another, over the client cycles `start` to `end`. */
      push(fromX, fromY, toX, toY, start, end, angle) {
        const glide = new ForceMovement(tile(fromX, fromY), new Location(toX - fromX, toY - fromY), start, end, angle === 0 ? SOUTH : angle, -1);
        player.setForceMovement(glide);
        Scenes.later(scene, 1, () => { if (player.getForceMovement() === glide) player.setForceMovement(null); });
      },
      face(who, x, y) {
        mobile(who)?.setMobileInteraction(null);
        if (mobile(who)) Scenes.face(mobile(who), [x, y]);
      },
      turn(who, angle) {
        const at = mobile(who).getLocation(), turned = (angle * Math.PI) / 1024;
        Scenes.face(mobile(who), new Location(at.getX() - Math.round(Math.sin(turned)), at.getY() - Math.round(Math.cos(turned)), at.getZ()));
      },
      /** Turned to another of them from now on, or to nobody. */
      watch: (who, whom) => mobile(who)?.setMobileInteraction(whom ? mobile(whom) ?? null : null),
      say: (who, text) => mobile(who)?.forceChat(text),
      anim: (who, id, delay) => mobile(who)?.performAnimation(new Animation(id, delay)),
      gfx: (who, id, height, delay) => mobile(who)?.performGraphic(Graphic.atHeight(id, height, delay)),
      /** `left`: of the health bar's width. */
      hit: (who, amount, splat, left) => mobile(who)?.showHitsplat(amount, { mine: splat, others: splat }, { current: left, max: HEALTH_BAR_WIDTH }),
      shot(id, from, to, target, start, end, angle, progress, startHeight, endHeight) {
        // The sender counts heights in fours.
        sender.sendProjectile(tile(...from), tile(...to), 0, end, id, startHeight / 4, endHeight / 4, mobile(target) ?? null, start, angle, progress, null);
      },
      map: (id, x, y, height, delay) => sender.sendGraphic(Graphic.atHeight(id, height, delay), tile(x, y)),
      loc: (id, x, y, type, rotation) => { scene.prop = Scenes.loc(scene, { id, x, y, type, face: rotation }); },
      unloc: () => ObjectManager.deregister(scene.prop, true),
      item: (id, x, y) => Scenes.prop(ItemOnGroundManager.registerLocation(player, new Item(id, 1), tile(x, y), scene.area, { goesGlobal: false })),
      sound: (id, delay, loops) => sender.sendSoundEffect(id, loops, delay, 255),
      near: (id, x, y, range, delay, loops) => sender.sendAreaSound(id, tile(x, y).getX(), tile(x, y).getY(), 0, loops, delay, range),
      song(id) {
        Scenes.song(player, id);
        if (id === LAST_STAND) api.emitCustomEvent("music:unlock-track", { player, trackId: id });
      },
      jingle: (id) => sender.sendJingle(id),
      camera: (x, y, height, rate, rate2) => sender.sendCameraMoveTo(tile(x, y).getX(), tile(x, y).getY(), height, { rate, rate2 }),
      look: (x, y, height, rate, rate2) => sender.sendCameraLookAt(tile(x, y).getX(), tile(x, y).getY(), height, { rate, rate2 }),
      shake: (amount) => CameraShake.send(sender, "atmospheric", 0, amount, 0, 0),
      fade(way, cycles) {
        if (way === "out") Hold.fadeOut(player, cycles);
        else Hold.fadeIn(player);
      },
    };
  }

  /**
   * Fades out with `words` in the chatbox and plays `script` in its copies; `then(scene)` runs on the tick it `ends`.
   * `over(player, logout)` runs whichever way the scene went, also behind the first fade.
   */
  function play(player, script, words, over, then) {
    Hold.start(player, () => over?.(player, !player.isRegistered()));
    Hold.fadeOut(player);
    if (words) StatementDialogue.send(player, words, false);
    const from = player.getLocation();
    const exit = [from.getX(), from.getY(), from.getZ()];
    Hold.later(player, script.opens, () => {
      Hold.drop(player);
      Scenes.adopt(player);
      const [[, ...first], ...opening] = script.events[script.opens];
      const scene = Scenes.open(player, script.name, boundsAt(first), {}, { instance: copyAt(first), at: [...first, 0], exit });
      Object.assign(scene, { cast: new Map(), over });
      Scenes.controls(player, true, true);
      view(player, true);
      if (!words) StatementDialogue.send(player, "", false);
      const doing = rows(player, scene);
      const run = (events) => { for (const [kind, ...args] of events) doing[kind](...args); };
      run(opening);
      for (const [tick, events] of Object.entries(script.events)) {
        if (tick > script.opens) Scenes.later(scene, tick - script.opens, () => run(events));
      }
      if (then.lastLine) Scenes.later(scene, script.lastLine - script.opens, then.lastLine);
      Scenes.later(scene, script.ends - script.opens, () => then.end(exit));
    });
  }

  /** The talk goes on (`resume`), but not for a player who is dying: it would be open at their respawn. */
  function talk(player, resume) {
    if (player.getHitpoints() > 0) resume();
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId();
    if (open >= 0) sender.closeInterface(open);
  }

  /** Herman's tales, and then the player where they stood. */
  function tales(player, resume) {
    if (inScene(player)) return;
    play(player, TALES, "Herman talks about the Wise Old Man's adventures...", null, {
      end(back) {
        Scenes.end(player, false);
        Hold.start(player);
        Hold.move(player, back);
        Hold.later(player, TALES.fadesIn, () => Hold.fadeIn(player));
        Hold.later(player, TALES.talks, () => {
          Hold.finish(player);
          talk(player, resume);
        });
      },
    });
  }

  /** The final battle, and then the queen; `lastLine()` runs as the Wise Old Man says it on the floor. */
  function battle(player, { line, lastLine, over, resume }) {
    if (inScene(player)) return;
    closeChat(player);
    play(player, BATTLE, null, over, {
      lastLine() {
        lastLine();
        new NpcDialogue(0, WISE_OLD_MAN, line, undefined, FLOORED).sendHeld(player);
      },
      end() {
        closeChat(player);
        const scene = Scenes.get(player);
        Scenes.controls(player, false);
        player.getPacketSender().sendCameraReset();
        view(player, false);
        scene.area.bounds = COLONY;
        fight(player, scene, scene.cast.get("queen"));
        talk(player, resume);
      },
    });
  }

  /** The queen again, without the battle, from `at` (ours: no recording comes back to her). */
  function queen(player, at) {
    if (inScene(player)) return;
    const from = player.getLocation();
    const scene = Scenes.open(player, "queen", COLONY, { musicTrack: LAST_STAND },
      { instance: copyAt(SHORE), at, exit: [from.getX(), from.getY(), from.getZ()] });
    Scenes.actor(scene, FLOORED_MAN.id, FLOORED_MAN.tile, null, { direction: FLOORED_MAN.direction });
    for (const { id, tile, direction } of PEOPLE) Scenes.actor(scene, id, tile, null, { direction });
    fight(player, scene, Scenes.actor(scene, QUEEN.id, QUEEN.tile));
  }

  /**
   * From here the copy is an ordinary place to fight in, and leave. She attacks a tick later and stays where she is while
   * she can reach the player (recorded within nine tiles). Wiki (Sea Troll Queen): "it is possible to get her to move by
   * running far away from her", which drags her out of the water. Ours: from past her reach, until she can cast again.
   */
  function fight(player, scene, npc) {
    scene.queen = npc;
    Object.assign(scene.rules, { canTeleport: () => null, npcAggression: () => null });
    npc.removeFlag("movement:walk-through-entities");
    npc.setFlag("movement:ignore-clipping");
    npc.getMovementQueue().reset();
    comesAshore(scene, npc, npc.getLocation().getY() - npc.getSize());
    npc.getCombat().setAttackDelay(1);
    npc.getCombat().attack(player);
    for (const { id, home, radius } of PEOPLE) {
      if (radius) walkAbout(scene.actors.find((actor) => actor.getId() === id), Scenes.tileFor(scene, home), radius);
    }
  }

  /** The water's edge under her blocks a step: it stops doing so until all of her is on the beach, south of `edge`. */
  function comesAshore(scene, npc, edge) {
    if (npc.getLocation().getY() <= edge) npc.removeFlag("movement:ignore-clipping");
    else Scenes.later(scene, 1, () => comesAshore(scene, npc, edge));
  }

  /** From the recording's steps to an ordinary NPC's own, which walls stop. */
  function walkAbout(npc, home, radius) {
    for (const flag of GOES_ANYWHERE) npc.removeFlag(flag);
    npc.setSpawnPosition(home).getMovementCoordinator().setRadius(radius);
  }

  /** Ours: Herman doesn't answer in the queen's fight. What he offers then, the battle again or the queen, starts from the real map. */
  function hermanWaits(event) {
    if (event.npcId === HERMAN && Scenes.get(event.player)?.queen) event.handled = true;
  }

  /** The player `npc` is the queen of, in a fight that is still going on. */
  function fighterOf(npc) {
    const player = npc?.__questSceneOwner;
    return player && Scenes.get(player)?.queen === npc ? player : null;
  }

  /** Recorded: she falls on the tick of the last hit, and the player does nothing more until their line has been read. */
  function falls({ npc }) {
    const player = fighterOf(npc);
    if (!player) return;
    queenDies(player);
    if (player.getHitpoints() > 0) Hold.start(player);
    Scenes.later(Scenes.get(player), LEAVES_AFTER, () => {
      Hold.finish(player);
      Scenes.end(player, false);
      if (player.getHitpoints() <= 0) return;
      Hold.start(player);
      Hold.later(player, SPEAKS_AFTER, () => {
        Hold.finish(player);
        queenBeaten(player);
      });
    });
  }

  api.onNpcBeforeDeath((event) => { if (fighterOf(event.npc)) event.animateNow = true; });
  api.onNpcDeathAnimation(falls);
  api.onBeforeNpcInteraction(hermanWaits);
  api.onPlayerLogout(({ player }) => Hold.cancel(player));

  return { Scenes, inScene, tales, battle, queen };
};
