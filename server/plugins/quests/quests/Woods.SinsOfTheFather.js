/**
 * Sins of the Father, the Haunted Woods: the meeting cutscene in a private copy (the werewolves,
 * Damien's catch and Vanescula) and Ivan and Veliaf's departure. All offsets are ticks after the
 * Continue before each transcript action (RSProx captures 102, 1637, local 100913, 101499 and 1140,
 * ticks 18570-18703 of 1140); the opening lines and the talk after play on the real map.
 */
const STAGE = require("./Stages.SinsOfTheFather");

const SCENE_NAME = "woods";
const COPY = { instance: { sourceChunk: [437, 433], size: 13 }, bounds: [[3496, 3599, 3464, 3567, 0]] };
const PLAYER_TILE = [3549, 3517, 0];
const EXIT = [3548, 3517, 0];

const IVAN_ID = 9533;
const VELIAF_ID = 9524;
const DAMIEN_ID = 9561;
const JUVINATE_IDS = [9586, 9587];
const PRISONER_IDS = [9583, 9584, 9585];
const WEREWOLF_IDS = [9580, 9581, 9582];
const VANESCULA_ID = 9576;
const VANESCULA_HUMAN_ID = 9575;

const SONG_MYSTERY = 676; // Morytanian Mystery
const SONG_VANESCULA = 562;
const SONG_WOODS = 288;
const SOUND_HEARS = 4383;
const SOUND_LAUNCH = 3004;
const SOUND_THROWN = 3201;
const SOUND_SNARE_CAST = 151;
const SOUND_SNARED = 153;
const SOUND_TRANSFORM = 4389;
const SEQ_CAST = 8704;
const SEQ_THROWN = 1157;
const SEQ_TRANSFORM = 8744;
const SEQ_TRANSFORMED = 8745;
const GFX_LAUNCH = 173;
const GFX_THROWN = 245;
const GFX_SNARE_CAST = 177;
const GFX_SNARED = 179;
const GFX_TRANSFORM = 785;

/** The werewolves share a name: which one says each line. */
const WEREWOLF_LINES = [
  [/^Well look who it is/, 9580], [/^Scared of getting mud/, 9581], [/^Your threats mean nothing/, 9580],
  [/^Not that Drakan protection/, 9582], [/^Ha! You think this one/, 9581], [/^A nice family of three/, 9580],
  [/^Shut up!/, 9582], [/^Well if you want more/, 9581], [/^You assume there's going to be/, 9580],
  [/^A week\?/, 9582], [/^Yes, we are\./, 9580], [/^Or not\./, 9581],
];
const WOLVES_LEAVING = /^Yes, we are\. See you around Damien\./;
const HEARS_SOMETHING = /^Hang on\.\.\. Do you two hear something\?/;

module.exports = function createSinsWoods(api, { cutscenes, stageOf, advance }) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Graphic, StatementDialogue, TaskManager, CountdownTask } = api.core;
  const Scenes = cutscenes.Scenes;

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const song = (player, id) => player.getPacketSender().sendSong(id);
  const animate = (mobile, id, delay = 0) => mobile?.performAnimation(new Animation(id, delay));
  const graphic = (mobile, id, height, delay = 0) => mobile?.performGraphic(Graphic.atHeight(id, height, delay));
  const walk = (cut, npc, tiles) => {
    if (npc) cut.walk(npc, ...tiles);
  };
  /** The tiles east or west of `x` on a row, one a tick. */
  const row = (fromX, toX, y) => {
    const step = Math.sign(toX - fromX);
    return Array.from({ length: Math.abs(toX - fromX) }, (_, i) => [fromX + step * (i + 1), y, 0]);
  };

  function speakers(cut) {
    return (speaker, text) => {
      if (speaker === "Werewolf") return WEREWOLF_LINES.find(([line]) => line.test(text))?.[1] ?? WEREWOLF_IDS[0];
      if (speaker === "Vanescula Drakan") return cut.data.vanesculaId;
      return { "Ivan Strom": IVAN_ID, "Veliaf Hurtz": VELIAF_ID, "Damien Leucurte": DAMIEN_ID, Prisoner: PRISONER_IDS[1] }[speaker];
    };
  }

  /** "Veliaf arrives at the meeting spot." */
  function arrival(event) {
    const { player } = event;
    const cut = cutscenes.start(player, { name: SCENE_NAME, exit: EXIT });
    cut.data.vanesculaId = VANESCULA_ID;
    cut.speakers = speakers(cut);
    cut.beat(event, 10, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      cut.blackout();
      cut.later(2, () => cut.state(true, { song: SONG_MYSTERY }));
      cut.later(3, () => {
        cut.open({ instance: COPY.instance, bounds: COPY.bounds, at: PLAYER_TILE });
        cut.data.ivan = cut.actor(IVAN_ID, [3548, 3516, 0], [3549, 3517]);
        cut.data.veliaf = cut.actor(VELIAF_ID, [3549, 3523, 0], [3549, 3522]);
        cut.actor(DAMIEN_ID, [3536, 3496, 0], [3535, 3496]);
        cut.actor(JUVINATE_IDS[0], [3537, 3498, 0], [3536, 3498]);
        cut.actor(JUVINATE_IDS[1], [3537, 3494, 0], [3536, 3494]);
      });
      cut.later(4, () => cut.camera([3541, 3514, 710], [3550, 3518, 160]));
      cut.later(5, () => cut.fadeIn());
      cut.later(6, () => walk(cut, cut.data.veliaf,
        [[3549, 3522, 0], [3549, 3521, 0], [3549, 3520, 0], [3549, 3519, 0], [3548, 3518, 0]]));
      cut.later(10, () => { if (cut.data.veliaf) cut.face(cut.data.veliaf, [3548, 3517]); });
      // A talk shut early gives the player back; Ivan or Veliaf starts the meeting again.
      cut.watch(() => cut.leave({ to: EXIT }));
    });
  }

  /** "Three werewolves arrive at the meeting spot with a family of prisoners..." */
  function werewolves(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    cut.beat(event, 11, () => {
      const prisoners = [3496, 3497, 3495].map((y, i) => ({ y, npc: cut.actor(PRISONER_IDS[i], [3526, y, 0], [3527, y]) }));
      cut.camera([3525, 3500, 610], [3538, 3494, 110]);
      cut.later(1, () => {
        cut.data.wolves = [3496, 3498, 3494].map((y, i) => ({ y, npc: cut.actor(WEREWOLF_IDS[i], [3524, y, 0], [3524, y - 1]) }));
        for (const { y, npc } of prisoners) walk(cut, npc, row(3526, 3533, y));
      });
      cut.later(2, () => { for (const { y, npc } of cut.data.wolves ?? []) walk(cut, npc, row(3524, 3532, y)); });
    });
  }

  function stepBack(cut) {
    for (const { y, npc } of cut.data.wolves ?? []) walk(cut, npc, [[3531, y, 0]]);
  }

  /** "The werewolves leave the meeting." */
  function werewolvesLeave(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    cut.beat(event, 6, () => {
      for (const { y, npc } of cut.data.wolves ?? []) walk(cut, npc, row(3531, 3524, y));
      cut.later(5, () => cut.camera([3541, 3514, 710], [3550, 3518, 160]));
    });
  }

  /** "Vanescula Drakan appears; Veliaf attempts to attack her, but is knocked back..." */
  function vanesculaAppears(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    const { player } = event;
    cut.beat(event, 20, () => {
      song(player, SONG_VANESCULA);
      cut.later(2, () => {
        cut.data.vanescula = cut.actor(VANESCULA_ID, [3547, 3529, 0], [3547, 3528]);
        cut.camera([3544, 3508, 710], [3548, 3521, 160], { rate: 3, rate2: 0 });
      });
      cut.later(3, () => walk(cut, cut.data.vanescula, [3528, 3527, 3526, 3525, 3524].map((y) => [3547, y, 0])));
      cut.later(6, () => walk(cut, cut.data.veliaf, [[3547, 3519, 0]]));
      cut.later(7, () => {
        animate(cut.data.vanescula, SEQ_CAST);
        graphic(cut.data.vanescula, GFX_LAUNCH, 92);
        sound(player, SOUND_LAUNCH);
      });
      cut.later(10, () => {
        const { veliaf, vanescula } = cut.data;
        animate(veliaf, SEQ_THROWN);
        graphic(veliaf, GFX_THROWN, 124);
        veliaf?.exactMove(cut.tile([3547, 3516, 0]), { endCycles: 60, angle: 1024 });
        sound(player, SOUND_THROWN);
        walk(cut, vanescula, [3523, 3522, 3521, 3520].map((y) => [3547, y, 0]));
      });
      cut.later(14, () => {
        animate(cut.data.vanescula, SEQ_CAST);
        graphic(cut.data.vanescula, GFX_SNARE_CAST, 92);
        sound(player, SOUND_SNARE_CAST);
      });
      cut.later(17, () => {
        for (const mobile of [player, cut.data.ivan, cut.data.veliaf]) graphic(mobile, GFX_SNARED, 100);
        sound(player, SOUND_SNARED);
      });
    });
  }

  /** "Vanescula transforms into her human form." */
  function transform(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    const { player } = event;
    cut.beat(event, 6, () => {
      animate(cut.data.vanescula, SEQ_TRANSFORM, 12);
      graphic(cut.data.vanescula, GFX_TRANSFORM, 0, 85);
      sound(player, SOUND_TRANSFORM, 12);
      cut.later(3, () => {
        cut.data.vanesculaId = VANESCULA_HUMAN_ID;
        cut.data.vanescula?.setNpcTransformationId(VANESCULA_HUMAN_ID);
        animate(cut.data.vanescula, SEQ_TRANSFORMED);
        song(player, SONG_MYSTERY);
      });
    });
  }

  /** "Vanescula leaves.": back on the real map, where the world's Ivan and Veliaf stand. */
  function vanesculaLeaves(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    const { player } = event;
    cut.beat(event, 8, () => {
      walk(cut, cut.data.vanescula, [3521, 3522, 3523].map((y) => [3547, y, 0]));
      cut.later(1, () => cut.leave({ to: EXIT, backAt: 2, fadeInAfter: 3 }));
      Scenes.later(player, 7, () => song(player, SONG_WOODS));
    });
  }

  /** "Ivan and Veliaf depart": they go over a fade, and the box stays up after it (1140 ticks 18700-18707). */
  function depart(event) {
    const { player } = event;
    const text = String(event.text ?? "");
    event.handled = true;
    const say = (dialogue) => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue));
    player.getMovementQueue().reset().setBlockMovement(true);
    say(new ActionDialogue(0, { execute: () => StatementDialogue.send(player, text, false) }, true));
    Scenes.fade(player, true);
    const after = (ticks, fn) => TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() !== false) fn();
    }));
    after(1, () => Scenes.controls(player, true));
    after(3, () => {
      if (stageOf(player) < STAGE.MEETING_DONE) advance(player, STAGE.MEETING_DONE);
    });
    after(4, () => {
      Scenes.controls(player, false);
      Scenes.fade(player, false);
      say(new StatementDialogue(0, text));
    });
  }

  const ACTIONS = {
    LANPk4: arrival,
    uNsKTL: werewolves,
    "2q1MMO": werewolvesLeave,
    NHo9jB: vanesculaAppears,
    z7twRj: transform,
    jB4J4E: vanesculaLeaves,
    uRyt8i: depart,
  };

  function handleAction(event) {
    if (event.player) ACTIONS[event.stepId]?.(event);
  }

  function handleLine(event) {
    const cut = event.player && sceneOf(event.player);
    if (!cut) return;
    const text = String(event.text ?? "");
    if (WOLVES_LEAVING.test(text)) event.after = () => stepBack(cut);
    else if (HEARS_SOMETHING.test(text)) event.before = () => sound(event.player, SOUND_HEARS);
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
};
