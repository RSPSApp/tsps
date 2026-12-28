"use strict";

/**
 * Elias reads the plans of Zemouregal's Base (The Curse of Arrav, coa 38 to 42).
 *
 * Recorded (a rev 243 recording, ticks 10719-10756): after "However, reaching it is going to pose some significant
 * problems..." the screen fades out and the talk goes on over five views of the base and its sewer, in a copy that holds both
 * squares one above the other. coa goes to 40 at the last view, the player is back at the oasis, and at "Elias departs." the
 * screen fades out once more: he goes with coa 42.
 *
 * Whoever leaves before the end talks it through again from the start, as before.
 */

const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const PAGE = "The Curse of Arrav";
const VARIANT = "heart-heist-talking-to-elias";
const SCENE = "curse-of-arrav-plan";
const RECOVERY_ATTRIBUTE = "curse-of-arrav:plan-exit";
const ELIAS_HEAD = 12611; // elias_white_cutscene
const GENERATOR = 14134; // coa_electricty_generator
const MUSIC = 815; // Heavy Security
const MINIMAP_VARBIT = 6719;
const MINIMAP_OFF = 2;

const STAGE_PLAN_SEEN = 40;
const STAGE_ELIAS_DEPARTS = 42;

/** The copy, 8 x 16 chunks: the base's map square (chunk 448,568) below the sewer's (464,568). Tiles count from its corner. */
const BASE_CHUNK = [448, 568];
const SEWER_CHUNK = [464, 568];
const SQUARE = 8;
const PLANES = 4;
const BOUNDS = [[0, 63, 0, 127, 0]];
const base = (x, y, ...height) => [x - BASE_CHUNK[0] * 8, y - BASE_CHUNK[1] * 8, ...height];
const sewer = (x, y, ...height) => [x - SEWER_CHUNK[0] * 8, y - SEWER_CHUNK[1] * 8 + SQUARE * 8, ...height];

function chunks() {
  const placed = [];
  for (const [[sourceX, sourceY], up] of [[BASE_CHUNK, 0], [SEWER_CHUNK, SQUARE]]) {
    for (let z = 0; z < PLANES; z++) for (let x = 0; x < SQUARE; x++) for (let y = 0; y < SQUARE; y++) {
      placed.push([x, y + up, z, sourceX + x, sourceY + y, z]);
    }
  }
  return placed;
}

const GENERATORS = [[3753, 4574], [3754, 4571], [3752, 4572], [3753, 4570], [3754, 4579], [3755, 4576]];
const ARRIVAL = base(3616, 4607, 0);
const EASING = "ease_out_sine";
/** Recorded as 0 cycles, which our protocol refuses: the turn that keeps the angle still while the camera glides. */
const AT_ONCE = 1;

/** What is seen from which line on. `at`: the player's tile; `glide`, `arc`, `turn`: the camera's motion, in client cycles. */
const OPENING = { at: base(3605, 4598, 0), move: base(3600, 4605, 500), look: base(3603, 4589, 400) };
const LAST_LINE_BEFORE = "However, reaching it is going to pose some significant problems...";
const LAST_VIEW_LINE = "Finally, at the back of the vault";
const VIEWS = [
  ["It seems that the inner section", null],
  ["Now, there is a sewage system", { turn: [base(3615, 4600, 400), 210] }],
  ["These sewers could be used", { at: sewer(3752, 4575, 0), move: sewer(3753, 4583, 400), look: sewer(3753, 4572, 399),
    glide: [sewer(3753, 4573, 400), 1200], turn: [sewer(3753, 4572, 399), AT_ONCE] }],
  ["On the other side of the spells", { at: base(3608, 4580, 0), move: base(3607, 4589, 500), look: base(3614, 4580, 400),
    arc: [base(3608, 4585), base(3608, 4583, 380), 540], turn: [base(3620, 4588, 10), 540] }],
  ["If the alarm is sounded", null],
  ["The vault door is made of", { at: base(3615, 4583, 0) }],
  ["Inside the vault there is", { move: base(3613, 4583, 300), look: base(3629, 4583, 299),
    glide: [base(3617, 4583, 300), 1000], turn: [base(3629, 4583, 299), AT_ONCE] }],
  [LAST_VIEW_LINE, { at: base(3635, 4583, 0), move: base(3632, 4583, 470), look: base(3646, 4582, 469) }],
];

/** Ticks after the line before the scene: the copy, the first view, the fade in, the next line. */
const TO_THE_BASE = { copy: 2, view: 3, fadeIn: 4, line: 6 };
/** Ticks after the last view's line: back at the oasis, the fade in, the next line. */
const BACK = { oasis: 2, fadeIn: 4, line: 6 };
/** Ticks after "Elias departs.": he is gone, then the fade in and the box's continue. */
const DEPARTS = { gone: 3, fadeIn: 4 };

/** `quest` as in Tunnels.CurseOfArrav.js. Answers the quest file's handler for "Elias departs." */
module.exports = function registerPlan(api, quest) {
  const { Location } = api.core;
  const Scenes = createQuestScenes(api, { recoveryAttribute: RECOVERY_ATTRIBUTE });
  /** Players in one of the fades, or between them. */
  const held = new WeakSet();

  function hold(player) {
    held.add(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
  }

  function release(player) {
    held.delete(player);
    player.getMovementQueue().setBlockMovement(false);
    player.getPacketSender().sendVarbit(MINIMAP_VARBIT, 0);
  }

  function show(player, { at, move, look, glide, arc, turn }) {
    const sender = player.getPacketSender();
    if (at) Scenes.place(player, at);
    if (move) Scenes.camera(player, move, look);
    if (glide) {
      const [[x, y, height], cycles] = glide;
      const tile = Scenes.tileFor(player, [x, y, 0]);
      sender.sendCameraMoveTo(tile.getX(), tile.getY(), height, { cycles, easing: EASING, ignoreTerrain: true });
    }
    if (arc) {
      const [centre, [x, y, height], cycles] = arc;
      const from = Scenes.tileFor(player, [...centre, 0]), to = Scenes.tileFor(player, [x, y, 0]);
      sender.sendCameraMoveArc(from.getX(), from.getY(), to.getX(), to.getY(), height, cycles, EASING, true);
    }
    if (turn) {
      const [[x, y, height], cycles] = turn;
      const tile = Scenes.tileFor(player, [x, y, 0]);
      sender.sendCameraRotateToCoordinate(tile.getX(), tile.getY(), height, cycles, EASING);
    }
  }

  function toTheBase(player) {
    hold(player);
    Scenes.later(player, TO_THE_BASE.copy, () => {
      if (!Scenes.chatOpen(player)) return; // the talk is over: they were taken elsewhere
      const from = player.getLocation();
      const scene = Scenes.open(player, SCENE, BOUNDS, { musicTrack: MUSIC }, {
        instance: { layout: { size: [SQUARE, SQUARE * 2], filler: [...BASE_CHUNK, 0], chunks: chunks() } },
        at: ARRIVAL, exit: [from.getX(), from.getY(), from.getZ()],
      });
      Scenes.controls(player, true, true);
      for (const [x, y] of GENERATORS) Scenes.actor(scene, GENERATOR, sewer(x, y, 0));
      api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC });
    });
    Scenes.later(player, TO_THE_BASE.view, () => { if (Scenes.get(player)) show(player, OPENING); });
    Scenes.later(player, TO_THE_BASE.fadeIn, () => {
      if (Scenes.get(player)) {
        held.delete(player);
        Scenes.fade(player, false);
        return;
      }
      release(player);
      Scenes.closeFade(player);
    });
  }

  /** Ends the scene; a layout's tiles stand for no real one, so the player is put back here. */
  function leaveBase(player) {
    const scene = Scenes.get(player);
    if (!scene) return;
    Scenes.end(player, false);
    player.moveTo(new Location(...scene.exit));
  }

  function backToTheOasis(player) {
    hold(player);
    Scenes.later(player, BACK.oasis, () => leaveBase(player));
    Scenes.later(player, BACK.fadeIn, () => Scenes.fade(player, false));
    Scenes.later(player, BACK.line, () => release(player));
  }

  function onLine(request) {
    const { player, playing, text } = request;
    if (playing?.page !== PAGE || playing.variant !== VARIANT) return;
    if (text === LAST_LINE_BEFORE) {
      request.after = () => toTheBase(player);
      request.pauseTicks = TO_THE_BASE.line;
      return;
    }
    const [line, view] = VIEWS.find(([start]) => String(text).startsWith(start)) ?? [];
    if (!line) return;
    request.speakerId = ELIAS_HEAD;
    if (view) request.before = () => { if (Scenes.get(player)) show(player, view); };
    if (line !== LAST_VIEW_LINE) return;
    request.after = () => {
      quest.advance(player, STAGE_PLAN_SEEN);
      backToTheOasis(player);
    };
    request.pauseTicks = BACK.line;
  }

  function depart(event) {
    const { player } = event;
    event.box = { statement: true, holdTicks: DEPARTS.fadeIn };
    hold(player);
    Scenes.later(player, 1, () => player.getPacketSender().sendVarbit(MINIMAP_VARBIT, MINIMAP_OFF));
    Scenes.later(player, DEPARTS.gone, () => quest.advance(player, STAGE_ELIAS_DEPARTS));
    Scenes.later(player, DEPARTS.fadeIn, () => {
      release(player);
      Scenes.fade(player, false);
    });
  }

  function died(player) {
    held.delete(player);
    Scenes.end(player, false);
  }

  api.onCustomEvent("npc-dialogue:line", onLine);
  holdSceneClicks(api, (player) => held.has(player) || Scenes.get(player) !== null, died);

  return { depart };
};
