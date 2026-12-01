/**
 * Sins of the Father, Burgh de Rott to the weapons plan: Ivan leaving for the boathouse, the first
 * sail to the Icyene Graveyard (the boats themselves are the ferries'), the greeting, Vanescula's
 * meeting cutscene, the walk to the mausoleum and the move to the meeting group once Veliaf is
 * convinced. Tick offsets and tiles are those of RSProx captures local 101499 (ticks 5797-6162 and
 * 6577-6583) and 1140; tiles are source tiles.
 */
const STAGE = require("./Stages.SinsOfTheFather");

const ICYENE_ROUTE = "morytania-icyene";
/** The first sail lands a tile north of every later one, and the player walks on to Safalaan. */
const FIRST_ARRIVAL = [3684, 3177, 0];
const GREETING_SPOT = [3684, 3181, 0];
const GREETING_TICKS = 5;

const MEETING = {
  name: "meeting",
  instance: { sourceChunk: [455, 391], size: 13 },
  bounds: [[3640, 3743, 3128, 3231, 0]],
  at: [3690, 3182, 0],
  playerTo: [3690, 3185, 0],
};
const AFTER_MEETING = [3705, 3185, 0];
const MAUSOLEUM_SPOT = [3705, 3188, 0];
const MEETING_PLACE = [3706, 3187, 0]; // beside the weapons plan group

const VANESCULA_SCENE_ID = 9575;
const MEETING_HEADS = {
  "Veliaf Hurtz": 9524,
  "Vanescula Drakan": VANESCULA_SCENE_ID,
  "Safalaan Hallow": 9539,
  "Polmafi Ferdygris": 9555,
  "Kael Forshaw": 9544,
  "Ivan Strom": 9533,
  "Vertida Sefalatis": 9548,
  "Radigad Ponfit": 9552,
};
/** The Myreque as they come in: [id, spawn, faced at spawn, tiles walked, faced at the end]. */
const MEETING_CAST = [
  [9524, [3685, 3182], [3695, 3192], [[3686, 3183], [3687, 3184], [3688, 3185]], [3689, 3188]],
  [9544, [3683, 3182], [3693, 3192], [[3684, 3183], [3685, 3184], [3686, 3185], [3687, 3186]], [3688, 3187]],
  [9539, [3688, 3183], [3688, 3193], [[3689, 3184], [3689, 3185]], [3690, 3189]],
  [9533, [3691, 3181], [3691, 3191], [[3691, 3182], [3691, 3183], [3691, 3184], [3691, 3185]], [3690, 3187]],
  [9552, [3693, 3183], [3693, 3193], [[3693, 3184], [3692, 3185], [3692, 3186]], [3690, 3188]],
  [9548, [3697, 3182], [3687, 3192], [[3696, 3183], [3695, 3184], [3694, 3185], [3693, 3186]], [3692, 3187]],
  [9555, [3697, 3187], [3687, 3187], [[3696, 3187], [3695, 3187], [3694, 3187]], [3691, 3189]],
];

const SONG_DOMAIN = 677; // Domain of the Vampyres
const SONG_LAMENT = 665; // Lament for the Hallowed
const YOUR_MOVE = "Your move.";
const VELIAF_CONVINCED = "Come. I guess we should tell that vampyre that we're in.";
const VELIAF_ID = 9489;
const VANESCULA_ID = 9574;

const GREETING_VARIANT = "a-nice-and-simple-plan-meeting-at-the-icyene-graveyard";
const MAUSOLEUM_VARIANT = "a-nice-and-simple-plan-the-secret-of-safalaan-hallow-part-1";
const WEAPONS_VARIANT = "a-nice-and-simple-plan-weapons-upgrade";

module.exports = function createSinsGraveyard(api, { cutscenes, stageOf, advance, play }) {
  const { Location } = api.core;
  const Scenes = cutscenes.Scenes;
  /** Players on their first sail, until they land. */
  const firstSail = new WeakSet();

  const tileOf = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

  function walkTo(player, [x, y, z]) {
    player.getMovementQueue().reset().setBlockMovement(false).requestWalk(new Location(x, y, z), false);
  }

  /** A talk that opens by itself is dropped if the player has gone elsewhere (a teleport) meanwhile. */
  const stillNear = (player, [x, y, z]) => {
    const here = player.getLocation();
    return here.getZ() === z && Math.max(Math.abs(here.getX() - x), Math.abs(here.getY() - y)) <= 8;
  };

  /** Plays `variant` by itself, unless the player has moved on or is already talking. */
  function openBySelf(player, stage, spot, npcId, variant) {
    if (stageOf(player) === stage && stillNear(player, spot) && !Scenes.chatOpen(player)) play(player, npcId, variant);
  }

  /** "Ivan departs towards the boathouse.": the box holds over a fade while he goes (101499 t5797-5801). */
  function ivanDeparts(event) {
    const { player } = event;
    event.handled = true;
    event.box = { statement: true, holdTicks: 4 };
    if (stageOf(player) < STAGE.ESCORT_DONE) advance(player, STAGE.ESCORT_DONE);
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => Scenes.controls(player, true));
    // A logout first leaves him to say it again.
    Scenes.later(player, 3, () => { if (stageOf(player) < STAGE.BOATHOUSE) advance(player, STAGE.BOATHOUSE); });
    Scenes.later(player, 4, () => {
      Scenes.controls(player, false);
      Scenes.fade(player, false);
    });
  }

  /** The first sail: Veliaf and Ivan leave the boathouse three ticks in (101499 t5868-5871). */
  function sailed({ player, route }) {
    if (route !== ICYENE_ROUTE || stageOf(player) !== STAGE.BOAT_READY) return;
    firstSail.add(player);
    Scenes.later(player, 3, () => { if (stageOf(player) < STAGE.GRAVEYARD) advance(player, STAGE.GRAVEYARD); });
  }

  /** Off the boat: north to Safalaan and the greeting starts by itself (101499 t5878-5883). */
  function landed({ player, route }) {
    if (route !== ICYENE_ROUTE || !firstSail.delete(player)) return;
    // A logout mid-trip lands them here too: never leave them at the graveyard before it exists.
    if (stageOf(player) < STAGE.GRAVEYARD) advance(player, STAGE.GRAVEYARD);
    player.moveTo(new Location(...FIRST_ARRIVAL));
    Scenes.later(player, 2, () => { if (stillNear(player, GREETING_SPOT)) walkTo(player, GREETING_SPOT); });
    Scenes.later(player, GREETING_TICKS,
      () => openBySelf(player, STAGE.GRAVEYARD, GREETING_SPOT, VELIAF_ID, GREETING_VARIANT));
  }

  /** "Vanescula arrives at the Icyene Graveyard." (101499 t5903-5920). */
  function meetingArrives(event) {
    const { player } = event;
    event.handled = true;
    const cut = cutscenes.start(player, { name: MEETING.name, exit: tileOf(player), speakers: MEETING_HEADS });
    cut.beat(event, 17, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      cut.blackout({ box: false });
      cut.later(2, () => cut.state(true, { song: SONG_DOMAIN }));
      cut.later(3, () => {
        cut.open({ instance: MEETING.instance, bounds: MEETING.bounds, at: MEETING.at });
        cut.face(player, [3690, 3183]);
      });
      cut.later(4, () => {
        cut.data.vanescula = cut.actor(VANESCULA_SCENE_ID, [3690, 3196, 0], [3690, 3195]);
        cut.camera([3690, 3185, 550], [3690, 3196, 50]);
        cut.camera([3690, 3179, 550], [3690, 3196, 50], { rate: 2, rate2: 0 });
      });
      cut.later(5, () => {
        cut.fadeIn();
        const { vanescula } = cut.data;
        if (vanescula) cut.walk(vanescula, ...[3195, 3194, 3193, 3192, 3191, 3190, 3189].map((y) => [3690, y, 0]));
      });
      cut.later(8, () => cut.walkPlayer(MEETING.playerTo, 4));
      cut.later(10, () => {
        cut.data.cast = MEETING_CAST.map(([id, at, facing]) => cut.actor(id, [...at, 0], facing));
      });
      cut.later(11, () => MEETING_CAST.forEach(([, , , path, facing], index) => {
        const npc = cut.data.cast?.[index];
        if (!npc) return;
        cut.walk(npc, ...path.map((tile) => [...tile, 0]));
        cut.later(path.length, () => cut.face(npc, facing));
      }));
      // A talk shut early gives the player back; Veliaf or Safalaan starts the meeting again.
      cut.watch(() => cut.leave());
    });
  }

  /** "The meeting ends.": back on the real map by the mausoleum (101499 t6155-6162). */
  function meetingEnds(event) {
    const { player } = event;
    event.handled = true;
    if (stageOf(player) < STAGE.MEETING_OVER) advance(player, STAGE.MEETING_OVER);
    cutscenes.get(player, MEETING.name)?.leave({
      to: AFTER_MEETING, face: [3705, 3186], backAt: 2, fadeInAfter: 3, onBack: () => toMausoleum(player),
    });
  }

  /** The walk up to the mausoleum, where Vanescula starts talking by herself. */
  function toMausoleum(player) {
    Scenes.later(player, 1, () => { if (stillNear(player, MAUSOLEUM_SPOT)) walkTo(player, MAUSOLEUM_SPOT); });
    Scenes.later(player, 3, () => player.getPacketSender().sendSong(SONG_LAMENT));
    Scenes.later(player, 5,
      () => openBySelf(player, STAGE.MEETING_OVER, MAUSOLEUM_SPOT, VANESCULA_ID, MAUSOLEUM_VARIANT));
  }

  /** Veliaf comes round: over to the others, and the weapons plan starts (101499 t6577-6583). */
  function veliafConvinced(player) {
    const cut = cutscenes.start(player, { name: "weapons", exit: tileOf(player) });
    Scenes.controls(player, true);
    cut.leave({
      to: MEETING_PLACE, face: [3707, 3187], backAt: 3, fadeInAfter: 1,
      onBack: () => {
        if (stageOf(player) < STAGE.CONVINCED) advance(player, STAGE.CONVINCED);
        Scenes.later(player, 3,
          () => openBySelf(player, STAGE.CONVINCED, MEETING_PLACE, VELIAF_ID, WEAPONS_VARIANT));
      },
    });
  }

  const ACTIONS = { uD7Qcw: ivanDeparts, I3LRrn: meetingArrives, jjjVC7: meetingEnds };

  function handleAction(event) {
    if (event.player) ACTIONS[event.stepId]?.(event);
  }

  function handleLine(event) {
    const { player } = event;
    if (!player) return;
    const text = String(event.text ?? "");
    if (text === VELIAF_CONVINCED && stageOf(player) === STAGE.CONVINCING) {
      event.after = () => veliafConvinced(player);
    } else if (text === YOUR_MOVE) {
      const cut = cutscenes.get(player, MEETING.name);
      if (cut) event.after = () => cut.camera([3699, 3187, 500], [3686, 3187, 200]);
    }
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("ferries:departed", sailed);
  api.onCustomEvent("ferries:arrived", landed);
};
