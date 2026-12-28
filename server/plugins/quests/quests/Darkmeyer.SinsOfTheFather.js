/**
 * Sins of the Father, Darkmeyer: the cracked wall into the city and the cutscene in Lord Jovkai's
 * prison (RSProx captures local 101499 and 1140 ticks 21048-21052 and 21343-21422). Tiles are
 * source tiles; ticks count from the Continue before them.
 *
 * The prison's two cell doors never open: Open talks to whoever is behind the bars, as their own Talk-to
 * does. The prisoner's is rsprox 3052 (rev 231, a normal world, the quest done) ticks 7087-7095; Maria's is
 * 1140 (rev 237, Leagues, during the quest) ticks 21325-21327, her talk's opening line. Ours: with
 * nobody behind it a door stays shut too, with the ordinary "Nothing interesting happens."
 *
 * Ours (not captured): the way back out of the city squeezes through the same way; a mesbox refuses
 * the wall before Vanescula's briefing, and during the quest without the scented disguise worn
 * (Quick guide: equip it first); the prison talk shut early or a logout leaves the player at the
 * bars, where Maria starts it again.
 */
const STAGE = require("./Stages.SinsOfTheFather");
const { died } = require("../../world/Landing");

const PAGE = "Sins of the Father";

const CRACK_SOUTH = [3627, 3328, 0];
const CRACK_NORTH = [3627, 3332, 0];
const SEQ_CRACK = 2594; // agility_shortcut_crack_enter
const SOUND_CRACK = 2489;
const CRACK_FADE_CYCLES = 15;
const TOO_NARROW = "The crack is too narrow to squeeze through.";
const UNDISGUISED = "You should wear your vyre noble disguise before entering Darkmeyer.";

const SCENE_NAME = "prison";
const COPY = { instance: { sourceChunk: [446, 416], size: 13 }, bounds: [[3600, 3640, 3366, 3396, 0]] };
const BARS = [3618, 3378, 0];
const SONG_PRISON = 671; // Darkmeyer

const MARIA_ID = 9594;
const MARIA_WORLD_ID = 8293; // myq5_maria, the world multinpc: MARIA_ID while she is held, else nobody
const PRISONER_ID = 9592;
/** The world prisoner, and who the cache shows for him until The Blood Moon Rises (varbit 15464) takes him away. */
const PRISONER_IDS = new Set([PRISONER_ID, 15837]);
const GUARD_ID = 9590;
const SCENE_IDS = {
  prisoner: 9593, ron: 9597, maria: 9595, guard: 9591, jovkai: 9578, vanstrom: 9566, sarius: 9598,
};
const SCENE_SPEAKERS = {
  Prisoner: SCENE_IDS.prisoner,
  Vyrewatch: SCENE_IDS.guard,
  "Maria Gadderanks": SCENE_IDS.maria,
  "Lord Alexei Jovkai": SCENE_IDS.jovkai,
  "Vanstrom Klause": SCENE_IDS.vanstrom,
  "Sarius Guile": SCENE_IDS.sarius,
};
/** The heads of the talk through the bars, before the cutscene. */
const BARS_SPEAKERS = { Prisoner: PRISONER_ID, Vyrewatch: GUARD_ID };

/** The cell doors, by the world spawn that answers at each. */
const CELL_DOORS = new Map([
  [38012, PRISONER_ID], // myq5_prisoner_door
  [38013, MARIA_WORLD_ID], // myq5_prisoner_door_2
]);
/** An occupant is looked for this far from their door; the spawns pace the cells behind it. */
const CELL_REACH_TILES = 5;
/** The heads of the prisoner's talk (rsprox 3052 ticks 7088-7094). */
const PRISONER_TALK_HEADS = {
  "Hello there!": 567,
  "How are you doing in there?": 554,
  "Oh I'm great. Lord Jovkai takes good care of us.": 567,
  "So you don't want to escape?": 554,
  "Why would I want to do that? I'm very happy as I am.": 576,
  "If you say so.": 588,
};

/** The copy's shut doors, and what live puts there (all wall locs). */
const SHUT_DOORS = [[3618, 3378, 0], [3620, 3379, 0], [3619, 3381, 0], [3620, 3385, 0]];
const SCENE_LOCS = [
  { id: 38014, x: 3620, y: 3379, face: 0 },
  { id: 38014, x: 3618, y: 3378, face: 3 },
  { id: 39409, x: 3619, y: 3382, face: 2 },
  { id: 32545, x: 3619, y: 3381, face: 1 },
  { id: 39407, x: 3620, y: 3385, face: 3 },
];
const PACE = [[3620, 3378], [3620, 3379], [3620, 3378], [3620, 3377]];
const PACE_TICKS = 4;

const GUARD_COMPLAINS = /^It's this vyre, my lord\./;
const JOVKAI_DISMISSES = /^Ah, so he's a nobody\./;

module.exports = function createSinsDarkmeyer(api, { cutscenes, stageOf, advance, wearsDisguise }) {
  const { Animation, DialogueChainBuilder, Location, ObjectManager, StatementDialogue, World } = api.core;
  const Scenes = cutscenes.Scenes;
  const squeezing = new WeakSet();

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const level = (tiles) => tiles.map(([x, y]) => [x, y, 0]);

  function mesbox(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }

  // ---------------------------------------------------------------------------
  // The cracked wall
  // ---------------------------------------------------------------------------

  function enterCrack(event) {
    const { player } = event;
    const at = player.getLocation();
    if (Math.max(Math.abs(at.getX() - CRACK_SOUTH[0]), Math.abs(at.getY() - 3330)) > 4) return false;
    event.handled = true;
    if (squeezing.has(player)) return true;
    const out = at.getY() >= 3331;
    const stage = stageOf(player);
    if (!out && stage < STAGE.DARKMEYER) mesbox(player, TOO_NARROW);
    else if (!out && stage < STAGE.COMPLETE && !wearsDisguise(player)) mesbox(player, UNDISGUISED);
    else squeeze(player, out ? CRACK_SOUTH : CRACK_NORTH, !out);
    return true;
  }

  /** The squeeze and a quick fade, through a tick later (92 on the way in), then the fade back. */
  function squeeze(player, to, entering) {
    squeezing.add(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    player.performAnimation(new Animation(SEQ_CRACK));
    player.getPacketSender().sendSound(SOUND_CRACK, 255, 0);
    Scenes.fade(player, true, CRACK_FADE_CYCLES);
    Scenes.later(player, 1, () => {
      if (died(player)) return;
      if (entering && stageOf(player) >= STAGE.DARKMEYER) advance(player, STAGE.DARKMEYER_ENTERED);
      player.moveTo(new Location(...to));
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    });
    Scenes.later(player, 2, () => {
      squeezing.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      Scenes.fade(player, false);
    });
  }

  // ---------------------------------------------------------------------------
  // The prison
  // ---------------------------------------------------------------------------

  /** Whoever `player` sees in the cell behind this door, or null for an empty one. */
  function occupantOf(player, npcId, door) {
    for (const npc of World.getNpcs()) {
      if (npc?.getId?.() !== npcId || npc.canBeObservedBy?.(player) === false) continue;
      if (!npc.getCurrentDefinition(player) || !npc.getLocation().isWithinDistance(door, CELL_REACH_TILES)) continue;
      return npc;
    }
    return null;
  }

  /** Open on a cell door: the talk with its occupant. */
  function talkThroughDoor(request) {
    const { player, objectId, object } = request;
    if (request.handled || !player || !CELL_DOORS.has(objectId)) return;
    request.handled = true;
    const npc = occupantOf(player, CELL_DOORS.get(objectId), object.getLocation());
    if (!npc) {
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    const definition = npc.getCurrentDefinition(player);
    const clickType = definition.getActions().indexOf("Talk-to") + 1;
    api.emitNpcInteraction({ player, npc, definition, npcId: npc.getContentId(player), npcIndex: npc.getIndex(),
      clickType, location: request.location, handled: false });
    // They turn to the player, as an NPC spoken to does (NPCOptionPacketListener).
    if (!player.getDialogueManager().isActive()) return;
    npc.setMobileInteraction(player);
    npc.setPositionToFace(player.getLocation());
  }

  /** "Lord Alexei Jovkai enters the prison.": the talk moves into a copy. */
  function jovkaiEnters(event) {
    const { player } = event;
    event.handled = true;
    const cut = cutscenes.start(player, { name: SCENE_NAME, exit: BARS, speakers: SCENE_SPEAKERS });
    cut.beat(event, 10, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      cut.blackout({ box: false });
      cut.later(2, () => cut.state(true, { song: SONG_PRISON }));
      cut.later(3, () => openPrison(cut));
      cut.later(4, () => cut.camera([3622, 3379, 600], [3617, 3379, 10]));
      cut.later(5, () => {
        const { prisoner, ron, jovkai } = cut.data;
        cut.fadeIn();
        walk(cut, prisoner, [[3620, 3378], [3620, 3377]]);
        walk(cut, ron, [[3621, 3376]]);
        walk(cut, jovkai, [[3619, 3383], [3619, 3382], [3619, 3381], [3619, 3380]]);
        cut.later(PACE_TICKS * 3, () => pace(cut, 0));
      });
      cut.watch(() => cut.leave({ to: BARS }));
    });
  }

  function walk(cut, npc, tiles) {
    if (npc) cut.walk(npc, ...level(tiles));
  }

  function openPrison(cut) {
    cut.open({ instance: COPY.instance, bounds: COPY.bounds, at: BARS });
    for (const tile of SHUT_DOORS) {
      const door = cut.scene.area?.getTemplateObject?.(cut.tile(tile), 0);
      if (door) ObjectManager.deregister(door, true);
    }
    for (const loc of SCENE_LOCS) cut.loc({ ...loc, z: 0, type: 0 });
    const actor = (key, [x, y], faceTile) => {
      cut.data[key] = cut.actor(SCENE_IDS[key], [x, y, 0], faceTile);
    };
    actor("prisoner", [3620, 3379], [3620, 3370]);
    actor("ron", [3620, 3376], [3620, 3370]);
    actor("maria", [3618, 3377], [3618, 3390]);
    actor("guard", [3617, 3380], [3620, 3377]);
    actor("jovkai", [3619, 3384], [3619, 3370]);
  }

  /** The prisoner paces his cell for as long as the scene lasts. */
  function pace(cut, step) {
    walk(cut, cut.data.prisoner, [PACE[step % PACE.length]]);
    cut.later(PACE_TICKS, () => pace(cut, step + 1));
  }

  /** "Vanstrom Klause enters the prison." */
  function vanstromEnters(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    event.handled = true;
    cut.beat(event, 5, () => {
      cut.data.vanstrom = cut.actor(SCENE_IDS.vanstrom, [3619, 3383, 0], [3619, 3370]);
      cut.later(1, () => {
        walk(cut, cut.data.vanstrom, [[3619, 3382], [3619, 3381], [3619, 3380]]);
        cut.camera([3617, 3375, 600], [3618, 3380, 0]);
      });
    });
  }

  /** "Sarius Guile enters the prison." */
  function sariusEnters(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    event.handled = true;
    cut.beat(event, 4, () => {
      cut.data.sarius = cut.actor(SCENE_IDS.sarius, [3621, 3383, 0], [3600, 3383]);
      cut.later(1, () => walk(cut, cut.data.sarius, [[3620, 3383], [3619, 3383], [3619, 3382], [3619, 3381]]));
    });
  }

  /** "Sarius, Vanstrom, and Lord Jovkai leave the prison.": they walk out, then the fade back. */
  function theyLeave(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    event.handled = true;
    cut.hold();
    walk(cut, cut.data.sarius, [[3619, 3382], [3619, 3383], [3618, 3383], [3617, 3383], [3616, 3383],
      [3615, 3383], [3614, 3383]]);
    cut.later(3, () => walk(cut, cut.data.vanstrom, [[3619, 3381], [3619, 3382], [3618, 3383], [3617, 3383],
      [3616, 3383], [3615, 3383]]));
    cut.later(5, () => walk(cut, cut.data.jovkai, [[3619, 3380], [3619, 3381], [3619, 3382], [3619, 3383]]));
    cut.later(7, () => cut.leave({ to: BARS }));
  }

  /** Runs `then` after any handler the line already has. */
  function chain(event, key, then) {
    const previous = event[key];
    event[key] = () => {
      previous?.();
      then();
    };
  }

  function prisonLine(event) {
    const { player, step, npcId, pages } = event;
    if (PRISONER_IDS.has(npcId)) event.expression ??= PRISONER_TALK_HEADS[step?.npc ?? step?.player];
    if (!player || !step?.speaker) return;
    const cut = sceneOf(player);
    if (!cut) {
      const ours = !pages || pages.some((entry) => String(entry?.page ?? "").endsWith(PAGE));
      if (ours && npcId === MARIA_ID && BARS_SPEAKERS[step.speaker]) event.speakerId = BARS_SPEAKERS[step.speaker];
      return;
    }
    const text = String(event.text ?? "");
    if (GUARD_COMPLAINS.test(text)) {
      // Jovkai steps up to the bars behind an empty box before he speaks.
      event.pauseTicks = 2;
      chain(event, "after", () => {
        walk(cut, cut.data.jovkai, [[3618, 3379]]);
        cut.later(1, () => cut.box());
      });
    } else if (JOVKAI_DISMISSES.test(text)) {
      chain(event, "after", () => walk(cut, cut.data.ron, [[3619, 3376], [3619, 3377]]));
    }
  }

  const ACTIONS = {
    JJ9BfJ: jovkaiEnters,
    A2NELK: vanstromEnters,
    mkRM1I: sariusEnters,
    PXcTHg: theyLeave,
  };

  function handleAction(event) {
    if (event.player) ACTIONS[event.stepId]?.(event);
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", prisonLine);

  return { enterCrack, talkThroughDoor };
};
