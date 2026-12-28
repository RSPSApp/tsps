/**
 * The silver feather's room, as the capture plays it (RSProx, rev 243, t1211-1326), in a copy of the map per visit.
 * eaglepeak_puzzle2_tracking (3099) is the trail; the room's footprints are the map's own multilocs on it, so the
 * client draws each stretch as the value reaches it.
 * - the tunnel (19903, 1986,4972,3): "You enter the tunnel.", 3112 set, the copy at 1947,4868,2; out by 19900
 *   (1947,4867) to 1987,4972,3;
 * - the pedestal (19473, 1947,4873): Inspect, 3099 0 -> 1 with the footprints' box (t1217); again, the "no
 *   further clues" box; under 27 Hunter (the Wiki), its low-level box and nothing set;
 * - the rocks: hunting_searching_bushes, then two ticks on the box and hunting_search; the first (19458,
 *   1961,4875) at 1 sets 2, the second (19461, 1967,4879) at 2 sets 3 (t1225-1245); the rest are rock;
 * - the opening (19456, 1971,4886) at 3: the camera over the tunnel, the search a tick on, the peer line, then
 *   3099 = 4 with a shake and a rumble, and the kebbit (1494) jumping out to 1971,4881 (its projanim 965 and
 *   spotanim 966) as the player stumbles back saying "Er..." (t1253-1261). The player lands on 1971,4880, beside
 *   the kebbit, though the stumble's exactmove only draws the first two tiles (t1257); the kebbit appears with the
 *   camera's reset four ticks on (t1261);
 * - the kebbit: Attack is a real fight (Wiki: level 13, 50 hitpoints, max hit 1; it drops bones and the
 *   feather); Threaten is "Hey, give me that!" said and shown, the stare's box and the menu: Taunt plays the two
 *   lines and it scurries back into the tunnel a tile a tick, dropping the silver feather (owner only) at
 *   1971,4885 with 3099 = 5 (t1273-1299); "Try something else." ends the talk, and any fight with it. It wanders
 *   about its tile until the stare's box, then stands facing the player (public recordings in docs/quests/eagles-peak/README.md);
 * - the opening after: the tunnel is too thin, or, without the feather, it is found again (Transcript).
 */
const CameraShake = require("../../interface/CameraShake.plugin");

module.exports = function attachEaglesPeakSilver(api, ep) {
  const { state, TEXT, Scenes } = ep;
  const { STAGE, VARBIT, TRACK, ITEM, NPC } = state;
  const { Item, Location, Graphic, DialogueChainBuilder, PlayerDialogue, StatementDialogue, ActionDialogue, ForceMovement,
    CacheDefinitions, Skill } = api.core;

  const SCENE = "eagles-peak-silver";
  const ROOM = Object.freeze({
    instance: { sourceChunk: [1920 >> 3, 4864 >> 3], size: 13 },
    bounds: [[1920, 1985, 4864, 4890, 2]],
    at: [1947, 4868, 2],
    exit: [1987, 4972, 3],
  });
  const LOC = Object.freeze({ ENTRANCE: 19903, EXIT: 19900, PEDESTAL: 19473, ROCK_1: 19458, ROCK_2: 19461, OPENING: 19456 });
  const WRONG_ROCKS = new Set([19464, 19467, 19470]);
  const HUNTER_REQUIREMENT = 27;
  const SEQ = Object.freeze({ SEARCH: 5216, STUMBLE: 5293, BECKON: 864 });
  const SOUND = Object.freeze({ SEARCH: 2643, RUMBLING: 1678, KEBBIT_APPEAR: 1501, FALL_LAND: 2455 });
  const SPOT = Object.freeze({ PROJECTILE: 965, LANDING: 966 });
  const KEBBIT_TILE = Object.freeze([1971, 4881, 2]);
  /**
   * Where the stumble leaves the player (t1257), and its exactmove: two tiles back over cycles 90-120, facing north.
   * The slide is held for a tick past its 120 cycles (Ours), so the landing tile reaches the client after it.
   */
  const STUMBLE = Object.freeze({ landing: [1971, 4880, 2], back: -2, startCycle: 90, endCycle: 120, ticks: 5 });
  const DROP_TILE = Object.freeze([1971, 4885, 2]);
  /** Threaten is its third option, answered from up to five tiles away: the furthest recorded. */
  const THREATEN = Object.freeze({ option: 3, range: 5 });
  const OPENING_TILE = Object.freeze([1971, 4886, 2]);
  const CAMERA = Object.freeze({ move: [1964, 4886, 600], look: [1970, 4883, 100] });
  /** The kebbit's escape (t1293-1299): a tile a tick from where it stands to the tunnel's mouth. */
  const ESCAPE_TICKS_PER_TILE = 1;
  /**
   * How far it wanders from KEBBIT_TILE: the furthest recorded, three tiles east, north and south (rsprox.com d9ad5cd6
   * t6779-6797). Live's own radius is not recorded.
   */
  const WANDER_RADIUS = 3;

  const inRoom = (player) => Scenes.get(player)?.name === SCENE;
  const tracking = (player) => state.get(player, VARBIT.TRACKING);
  const seq = (name) => CacheDefinitions.getSeqId(name);

  function enter(event) {
    if (event.objectId !== LOC.ENTRANCE) return false;
    const { player } = event;
    if (state.stage(player) < STAGE.CAVE_OPEN) return false;
    player.sendMessage(TEXT.TUNNEL);
    if (!state.get(player, VARBIT.ENTERED_SILVER)) state.set(player, VARBIT.ENTERED_SILVER, 1);
    Scenes.open(player, SCENE, ROOM.bounds, { canTeleport: () => null, npcAggression: () => null },
      { instance: ROOM.instance, at: ROOM.at, exit: ROOM.exit });
    return true;
  }

  function leave(event) {
    if (event.objectId !== LOC.EXIT || !inRoom(event.player)) return false;
    const { player } = event;
    player.sendMessage(TEXT.TUNNEL);
    Scenes.end(player, false);
    player.moveTo(new Location(...ROOM.exit));
    return true;
  }

  function inspectPedestal(event) {
    if (event.objectId !== LOC.PEDESTAL || !inRoom(event.player)) return false;
    const { player } = event;
    if (tracking(player) >= TRACK.PEDESTAL) {
      ep.mesbox(player, TEXT.PEDESTAL_AGAIN);
      return true;
    }
    if ((Number(player.getSkillManager().getCurrentLevel(Skill.HUNTER)) || 0) < HUNTER_REQUIREMENT) {
      ep.mesbox(player, TEXT.PEDESTAL_LOW_HUNTER);
      return true;
    }
    state.set(player, VARBIT.TRACKING, TRACK.PEDESTAL);
    ep.mesbox(player, TEXT.PEDESTAL_TRACKS);
    return true;
  }

  /** The search, then two ticks on its answer (t1232-1234). */
  function search(player, answer) {
    ep.animate(player, SEQ.SEARCH);
    ep.later(player, 2, () => {
      if (!inRoom(player)) return;
      ep.sound(player, SOUND.SEARCH);
      answer();
    });
  }

  function inspectRock(event) {
    const id = event.objectId;
    if ((id !== LOC.ROCK_1 && id !== LOC.ROCK_2 && !WRONG_ROCKS.has(id)) || !inRoom(event.player)) return false;
    const { player } = event;
    const before = id === LOC.ROCK_1 ? TRACK.PEDESTAL : id === LOC.ROCK_2 ? TRACK.ROCK_1 : null;
    ep.afterArrival(player, () => search(player, () => {
      const now = tracking(player);
      if (before === null || now < before) {
        player.sendMessage(TEXT.WRONG_ROCK);
        return;
      }
      if (now > before) {
        player.sendMessage(TEXT.ROCK_AGAIN);
        return;
      }
      state.set(player, VARBIT.TRACKING, before + 1);
      ep.mesbox(player, id === LOC.ROCK_1 ? TEXT.FIRST_ROCK : TEXT.SECOND_ROCK);
    }));
    return true;
  }

  /**
   * Its searches wait for the arrival as the rocks' do: recorded for the one that brings the kebbit out (kebbitAppears),
   * inferred for the other three.
   */
  function inspectOpening(event) {
    if (event.objectId !== LOC.OPENING || !inRoom(event.player)) return false;
    const { player } = event;
    const scene = Scenes.get(player);
    const now = tracking(player);
    if (now < TRACK.ROCK_2) {
      ep.afterArrival(player, () => search(player, () => player.sendMessage(TEXT.PEER_DOWN)));
      return true;
    }
    if (now === TRACK.ROCK_2 || (now === TRACK.KEBBIT_OUT && !presentKebbit(scene))) {
      kebbitAppears(player, scene);
      return true;
    }
    if (now === TRACK.KEBBIT_OUT) return true;
    if (state.has(player, ITEM.SILVER_FEATHER)) {
      ep.afterArrival(player, () => search(player, () => player.sendMessage(TEXT.TUNNEL_TOO_THIN)));
      return true;
    }
    ep.afterArrival(player, () => {
      // One at a time: a second search before the answer cannot see a feather that lands on the ground (a full inventory).
      if (scene.reclaiming) return;
      scene.reclaiming = true;
      search(player, () => {
        scene.reclaiming = false;
        if (state.has(player, ITEM.SILVER_FEATHER)) return;
        player.getInventory().forceAdd(player, new Item(ITEM.SILVER_FEATHER, 1));
        ep.mesbox(player, TEXT.SILVER_RECLAIMED);
      });
    });
    return true;
  }

  /**
   * The stumble (t1257): the player is on the landing tile at once, while the exactmove draws two tiles back from
   * where they stood. The slide is cleared once it has played, and the client then takes the landing tile.
   */
  function stumbleBack(player, scene) {
    const from = player.getLocation().clone();
    const to = Scenes.tileFor(scene, STUMBLE.landing);
    const slide = new ForceMovement(from, new Location(0, STUMBLE.back), STUMBLE.startCycle, STUMBLE.endCycle, 0, -1);
    player.getMovementQueue().reset();
    player.moveTo(to);
    player.setForceMovement(slide);
    ep.later(player, STUMBLE.ticks, () => {
      if (player.getForceMovement() === slide) player.setForceMovement(null);
    });
  }

  /** The kebbit in the room, one that is dying included. */
  const presentKebbit = (scene) => (scene?.kebbit?.isRegistered() ? scene.kebbit : null);
  const liveKebbit = (scene) => (presentKebbit(scene)?.isDyingFunction() ? null : presentKebbit(scene));

  /**
   * The kebbit jumps out (t1253-1261). Ours on a second visit at 4: the same scene again, as it is not there.
   * The camera moves at once; the search and all after it wait a tick more for a player who has just walked up
   * (rsprox.com d9ad5cd6 t6764-6769) than for one already there (c0a13f5c t17735-17738).
   */
  function kebbitAppears(player, scene) {
    if (scene.appearing) return;
    scene.appearing = true;
    Scenes.camera(player, CAMERA.move, CAMERA.look, { rate: 0, rate2: 100 });
    const lookIn = () => {
      ep.animate(player, SEQ.SEARCH);
      ep.sound(player, SOUND.SEARCH);
    };
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    const wait = walkedUp ? 1 : 0;
    if (walkedUp) Scenes.later(scene, wait, lookIn);
    else lookIn();
    Scenes.later(scene, wait + 1, () => player.sendMessage(TEXT.PEER_DOWN));
    Scenes.later(scene, wait + 2, () => {
      state.set(player, VARBIT.TRACKING, TRACK.KEBBIT_OUT);
      CameraShake.send(player.getPacketSender(), "atmospheric", 3, 1, 0, 0);
      ep.sound(player, SOUND.RUMBLING);
    });
    Scenes.later(scene, wait + 3, () => {
      const sender = player.getPacketSender();
      sender.sendProjectile(Scenes.tileFor(scene, OPENING_TILE), Scenes.tileFor(scene, KEBBIT_TILE), 0, 110, SPOT.PROJECTILE, 0, 0, null, 70, 0, 0);
      const landing = new Graphic(SPOT.LANDING);
      landing.delay = 110;
      sender.sendGraphic(landing, Scenes.tileFor(scene, KEBBIT_TILE));
      player.forceChat(TEXT.STARTLED);
      player.performAnimation(new api.core.Animation(SEQ.STUMBLE));
      stumbleBack(player, scene);
      ep.sound(player, SOUND.KEBBIT_APPEAR);
      ep.sound(player, SOUND.FALL_LAND);
    });
    Scenes.later(scene, wait + 6, () => {
      CameraShake.send(player.getPacketSender(), "atmospheric", 3, 0, 0, 0);
      ep.sound(player, SOUND.RUMBLING);
    });
    Scenes.later(scene, wait + 7, () => {
      scene.kebbit = Scenes.actor(scene, NPC.KEBBIT, KEBBIT_TILE, [KEBBIT_TILE[0], KEBBIT_TILE[1] - 1],
        { wanderRadius: WANDER_RADIUS });
      // Only the player turns on "Hey, give me that!"; the kebbit does with the stare's box (rsprox.com d9ad5cd6 t6794, t6798).
      scene.kebbit?.setFlag(api.core.NPC.IGNORES_CONVERSATION_FLAG);
      player.getPacketSender().sendCameraReset();
      scene.appearing = false;
    });
  }

  function ownKebbit(event) {
    const scene = Scenes.get(event.player);
    return inRoom(event.player) && event.npc && liveKebbit(scene) === event.npc ? scene : null;
  }

  /** Live answers Threaten from the opening's tile, without walking up to it (rsprox 243/921668 t17746-17747). */
  function reachKebbit(event) {
    if (event.npcId === NPC.KEBBIT && event.clickType === THREATEN.option) event.range = THREATEN.range;
  }

  /** "Hey, give me that!" overhead and in the chatbox, the stare's box and the menu (t1273-1286). */
  function threaten(event) {
    const scene = ownKebbit(event);
    if (!scene) return false;
    const { player } = event;
    player.getCombat?.()?.reset?.();
    player.setPositionToFace(event.npc.getLocation());
    say(player, TEXT.THREAT, "chatang1", () => {
      stare(player, scene);
      ep.mesbox(player, TEXT.KEBBIT_STARES, () => {
        api.sendMultiChatboxPrompt(player, "Select an option",
          TEXT.TAUNT_MENU[0], () => taunt(player, scene),
          TEXT.TAUNT_MENU[1], () => player.getPacketSender().sendInterfaceRemoval());
      });
    }, SEQ.BECKON);
    return true;
  }

  /**
   * It stops and faces the player as the stare's box opens, and stands there through the taunt (rsprox.com d9ad5cd6
   * t6798-6814, c0a13f5c t17750-17763, 2a5cc979 t1662-1671). Until then it wanders on: d9ad5cd6 t6794-6797 finishes a
   * walk; that it would also start a new one is inferred.
   */
  function stare(player, scene) {
    const kebbit = liveKebbit(scene);
    if (!kebbit) return;
    kebbit.getMovementQueue().reset();
    kebbit.setScriptedMovement(true);
    kebbit.setPositionToFace(player.getLocation());
    if (scene.staring) return;
    scene.staring = true;
    kebbit.setFlag("combat:no-retaliate");
    releaseAfterTalk(player, scene, kebbit);
  }

  /**
   * The tick after the talk ends without a taunt, it turns away and wanders, and a fight from before the stare does not
   * go on (rsprox 243/930060 t1280-1285, "Try something else." in a fight, as read by the reviewer of #9396). Ours: the
   * same after Escape or walking away. An Attack clicked during the stare closes it on that tick and lands after this
   * runs, so it starts a new fight; a shot or spell from before the stare that lands by the tick it closes does not.
   */
  function releaseAfterTalk(player, scene, kebbit) {
    Scenes.later(scene, 1, () => {
      if (!scene.fleeing && Scenes.chatOpen(player)) {
        releaseAfterTalk(player, scene, kebbit);
        return;
      }
      scene.staring = false;
      kebbit.removeFlag("combat:no-retaliate");
      if (scene.fleeing || liveKebbit(scene) !== kebbit) return;
      kebbit.setScriptedMovement(false);
      // An NPC with a target or an attacker, or still turned to a player, does not wander.
      kebbit.getCombat().reset();
      kebbit.getCombat().setUnderAttack(null);
    });
  }

  /** A line said aloud: overhead with its chatbox line, as live shows both (t1273, t1288, t1290). */
  function say(player, text, expression, after, animation) {
    player.forceChat(text);
    if (animation) ep.animate(player, animation);
    const chain = new DialogueChainBuilder().add(new PlayerDialogue(0, text, seq(expression) ?? undefined));
    chain.add(new ActionDialogue(1, { execute: () => after(player) }));
    player.getDialogueManager().startDialogues(chain);
  }

  function taunt(player, scene) {
    say(player, TEXT.TAUNT_1, "chatang1", () => {
      say(player, TEXT.TAUNT_2, "chatang2", () => {
        player.getPacketSender().sendInterfaceRemoval();
        flee(player, scene);
      });
    });
  }

  /**
   * It scurries back to the tunnel's mouth a tile a tick, the first with its line, and the feather drops the tick after
   * the last (rsprox.com d9ad5cd6 t6815-6822, c0a13f5c t17764-17770, 2a5cc979 t1672-1676). Each tile is an in-view
   * move: the client walks it there over the tick, where a plain moveTo takes it out of view and back. Killed on the
   * way, it stops and its own death drops the feather (handleDeath).
   */
  function flee(player, scene) {
    const kebbit = liveKebbit(scene);
    if (!kebbit || scene.fleeing) return;
    scene.fleeing = true;
    player.sendMessage(TEXT.KEBBIT_SCURRIES);
    kebbit.getCombat?.()?.reset?.();
    kebbit.getMovementQueue().reset();
    kebbit.setScriptedMovement(true);
    const mouth = Scenes.tileFor(scene, DROP_TILE);
    const steps = [];
    let at = kebbit.getLocation();
    while (at.getX() !== mouth.getX() || at.getY() !== mouth.getY()) {
      at = new Location(at.getX() + Math.sign(mouth.getX() - at.getX()), at.getY() + Math.sign(mouth.getY() - at.getY()), at.getZ());
      steps.push(at);
    }
    const move = (step) => { if (liveKebbit(scene) === kebbit) kebbit.teleportInView(step); };
    if (steps.length) move(steps[0]);
    steps.slice(1).forEach((step, index) => Scenes.later(scene, (index + 1) * ESCAPE_TICKS_PER_TILE, () => move(step)));
    Scenes.later(scene, Math.max(1, steps.length * ESCAPE_TICKS_PER_TILE), () => {
      scene.fleeing = false;
      if (liveKebbit(scene) !== kebbit) return;
      Scenes.removeActor(scene, kebbit);
      dropFeather(player, scene, mouth);
    });
  }

  function dropFeather(player, scene, location) {
    state.set(player, VARBIT.TRACKING, TRACK.FEATHER_DROPPED);
    api.getItemOnGroundManager().registerLocation(player, new Item(ITEM.SILVER_FEATHER, 1), location, scene.area);
    player.sendMessage(TEXT.FEATHER_DROPS);
  }

  /**
   * Killed: its own drop table (npc-drops kebbit_eagles_peak: bones and the silver feather, Wiki) drops the feather;
   * here only the trail moves on, as after a taunt.
   */
  function handleDeath(event) {
    const npc = event.npc;
    const player = npc?.__questSceneOwner;
    if (!player || npc.getId?.() !== NPC.KEBBIT) return;
    const scene = Scenes.get(player);
    if (!scene || scene.name !== SCENE || scene.kebbit !== npc) return;
    scene.kebbit = null;
    if (tracking(player) === TRACK.KEBBIT_OUT) state.set(player, VARBIT.TRACKING, TRACK.FEATHER_DROPPED);
  }

  api.onObjectInteraction("Tunnel", { Enter: enter });
  api.onObjectInteraction("Tunnel", { Enter: leave });
  api.onObjectInteraction("Stone pedestal", { Inspect: inspectPedestal });
  api.onObjectInteraction("Rocks", { Inspect: inspectRock });
  api.onObjectInteraction("Opening", { Inspect: inspectOpening });
  api.onNpcRoute(reachKebbit);
  api.onNpcInteraction("Kebbit", { Threaten: threaten });
  api.onNpcDeath(handleDeath);

  return { SCENE, ROOM, LOC };
};
