/**
 * The snake charmer's tune: his sheet music, the eight-note flute and the rats of Port Sarim walking into the sea.
 *
 * Sources: the user's revision 243 recordings (local 1003249 ticks 5744-6580, 1003250 ticks 7309-7660). A note is its six
 * fingers as bits, the sixth being "Raise an Octave"; a page stores its note as the player turns it, and opening the flute
 * clears them all. Playing the wrong tune closes the flute, blows once and says nothing; the right one starts the scene.
 *
 * Wiki (Ratcatchers): without the scroll from the snake charmer the player's fingers "are not dexterous enough". The
 * exact line is not known, so ours is worded after that sentence.
 *
 * The sounds of the high f#, g, a and b were not played. Every other high note lies 12 below its low one in the synth
 * list (d 1824 and 1836, e 1825 and 1837), so theirs are taken the same way.
 */
const { STAGE } = require("./State.Ratcatchers");

const FLUTE = 282, MUSIC = 283;
const uid = (group, child) => (group << 16) | child;
const BUTTON = { octave: 11, play: 20, next: 21, previous: 22, page: 10, previousLayer: 23, nextLayer: 24, closeMusic: 18 };
const NOTES = new Map([[12, 63], [13, 62], [14, 60], [15, 56], [16, 48], [17, 32], [18, 1]]); // d e f# g a b c#
const LOW_SOUND = new Map([[63, 1836], [62, 1837], [60, 1838], [56, 1841], [48, 1831], [32, 1832]]);
const C_SHARP = 1, C_SHARP_SOUND = 1821, OCTAVE_SOUNDS = 12;
const OCTAVE = 64;
const TUNE = [63, 56, 62, 60, 127, 32, 1, 48];
const VARBIT = {
  notes: [1395, 1396, 1397, 1398, 1399, 1400, 1401, 1402], current: 1411, fingers: 1412, high: 1413,
  finger: [1414, 1415, 1416, 1417, 1418, 1419], page: 1420, length: 1421,
};
const PLAY_SEQ = 2903; // ratcatcher_walk_with_flute

const DOCKS = { minX: 3015, maxX: 3055, minY: 3190, maxY: 3250 };
const JINGLE = 147; // pied piper
const RAT = 4594;
const PIER = [3040, 3203, 0];
const RATS = 8;
const HERALD = 2854, HERALDS = 3;
const EDGE = [3048, 3202, 0];
const BOUNDS = [[3018, 3062, 3190, 3220, 0]];
const SOURCE_CHUNK = [374, 395];
const SPLASH_SOUND = 712;
const NOT_DEXTEROUS = "Your fingers are not dexterous enough to play this.";
const CHARM = "back-to-port-sarim-charming-the-rats";

/** The sound of a note, or nothing for the bare octave. */
function soundOf(note) {
  const fingers = note & (OCTAVE - 1);
  if (fingers === C_SHARP) return C_SHARP_SOUND;
  const low = LOW_SOUND.get(fingers);
  return low === undefined ? null : low - (note & OCTAVE ? OCTAVE_SOUNDS : 0);
}
const isTune = (notes) => TUNE.every((note, index) => notes[index] === note);

module.exports = function attachFlute(api, { state, talk, Scenes, show }) {
  const { Animation, CacheDefinitions, ItemIdentifiers, Location, NpcIdentifiers, RegionManager } = api.core;
  const ALI = NpcIdentifiers.ALI_THE_SNAKE_CHARMER;
  const flutes = new WeakMap();
  const varbit = state.varbit;
  const seq = (name) => new Animation(CacheDefinitions.getSeqId(name));
  const sound = (player, id) => { if (id !== null) player.getPacketSender().sendSoundEffect(id, 1, 0); };

  function readMusic(event) {
    event.handled = true;
    event.player.getPacketSender().sendInterface(MUSIC);
  }

  // ---- the flute ----

  function showNote(player, note) {
    varbit(player, VARBIT.current, note);
    varbit(player, VARBIT.fingers, note & (OCTAVE - 1));
    varbit(player, VARBIT.high, note & OCTAVE ? 1 : 0);
    VARBIT.finger.forEach((id, index) => varbit(player, id, (fingerBits(note) >> index) & 1));
  }
  /** The covered holes: bits 1 to 5 of a note, then the octave's; bit 0, all there is of a c#, covers none. */
  const fingerBits = (note) => ((note >> 1) & 31) | (note & OCTAVE ? 32 : 0);

  function showPage(player, page) {
    const sender = player.getPacketSender();
    varbit(player, VARBIT.page, page);
    sender.sendString(`Page ${page + 1} of ${TUNE.length}`, uid(FLUTE, BUTTON.page));
    sender.sendInterfaceDisplayState(uid(FLUTE, BUTTON.previousLayer), page === 0);
    sender.sendInterfaceDisplayState(uid(FLUTE, BUTTON.nextLayer), page === TUNE.length - 1);
  }

  function openFlute(event) {
    const { player } = event;
    if (!player || state.stage(player) < STAGE.STORY_HEARD) return false; // The Feud's own Play
    event.handled = true;
    if (show.on(player)) return;
    if (state.stage(player) < STAGE.HAS_CHARM) return player.sendMessage(NOT_DEXTEROUS);
    const flute = { notes: TUNE.map(() => 0), page: 0, note: 0 };
    flutes.set(player, flute);
    VARBIT.notes.forEach((id) => varbit(player, id, 0));
    showNote(player, 0);
    player.getPacketSender().sendInterface(FLUTE);
    showPage(player, 0);
  }

  function store(player, flute) {
    flute.notes[flute.page] = flute.note;
    varbit(player, VARBIT.notes[flute.page], flute.note);
  }

  function turn(player, flute, by) {
    const page = flute.page + by;
    if (page < 0 || page >= TUNE.length) return;
    store(player, flute);
    flute.page = page;
    flute.note = flute.notes[page];
    showNote(player, flute.note);
    showPage(player, page);
  }

  function press(event) {
    const { player, buttonId } = event;
    const flute = player && flutes.get(player);
    if (!flute) return false; // The Feud's own flute
    event.handled = true;
    if (player.getInterfaceId() !== FLUTE) return;
    const child = buttonId & 0xffff;
    if (child === BUTTON.next) return turn(player, flute, 1);
    if (child === BUTTON.previous) return turn(player, flute, -1);
    if (child === BUTTON.play) return play(player, flute);
    if (child === BUTTON.octave) flute.note ^= OCTAVE;
    else {
      flute.note = (flute.note & OCTAVE) | NOTES.get(child);
      sound(player, soundOf(flute.note));
    }
    showNote(player, flute.note);
  }

  function play(player, flute) {
    store(player, flute);
    flutes.delete(player);
    player.getPacketSender().sendInterfaceRemoval();
    const right = isTune(flute.notes);
    if (right && state.stage(player) >= STAGE.RATS_CHARMED) {
      return talk.talk(player, ALI, "back-to-port-sarim-playing-the-correct-song-again-after-charming-the-rats");
    }
    if (right && !onDocks(player)) {
      return talk.talk(player, ALI, "back-to-port-sarim-attempting-to-charm-the-rats-at-the-wrong-location");
    }
    player.performAnimation(new Animation(PLAY_SEQ));
    if (right) return charm(player);
    varbit(player, VARBIT.length, 1);
    sound(player, soundOf(flute.notes[0]));
  }

  const onDocks = (player) => {
    const at = player.getLocation();
    return !player.getPrivateArea() && at.getZ() === 0 && at.getX() >= DOCKS.minX && at.getX() <= DOCKS.maxX && at.getY() >= DOCKS.minY && at.getY() <= DOCKS.maxY;
  };

  // ---- the rats ----

  /** A rat out of nowhere: 2 to 4 tiles from the player in both recordings (1003249 ticks 6518-6520, 1003250 ticks 7584-7586). */
  function herald(player) {
    const at = player.getLocation(), tiles = [];
    for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) {
      const tile = new Location(at.getX() + x, at.getY() + y, at.getZ());
      if (Math.max(Math.abs(x), Math.abs(y)) >= 2 && !RegionManager.blocked(tile, null)) tiles.push(tile);
    }
    const tile = tiles[Math.floor(Math.random() * tiles.length)];
    if (!tile) return null;
    const rat = api.spawnNpc({ id: HERALD, x: tile.getX(), y: tile.getY(), z: tile.getZ(), owner: player, ownerOnly: true, wanderRadius: 1 });
    if (rat) rat.__skipDefaultRespawn = true;
    return rat;
  }

  function charm(player) {
    const heralds = [];
    if (!show.begin(player, () => { for (const rat of heralds.splice(0)) if (rat?.isRegistered?.()) api.removeNpc(rat); })) return;
    const from = player.getLocation();
    const back = [from.getX(), from.getY(), from.getZ()];
    state.advance(player, STAGE.HAS_CHARM, STAGE.RATS_CHARMED);
    Scenes.controls(player, true);
    const say = (start) => player.sendMessage(talk.pick(CHARM, start).text);
    for (let tick = 4; tick < 4 + HERALDS; tick++) Scenes.later(player, tick, () => heralds.push(herald(player)));
    Scenes.later(player, 7, () => {
      say("Rats appear");
      Scenes.fade(player, true);
    });
    Scenes.later(player, 10, () => {
      const scene = Scenes.open(player, "charm", BOUNDS, show.rules,
        { instance: { sourceChunk: SOURCE_CHUNK }, at: PIER, exit: back });
      Scenes.controls(player, true, true);
      show.closeTabs(player);
      for (const rat of heralds.splice(0)) if (rat?.isRegistered?.()) api.removeNpc(rat);
      player.getPacketSender().sendJingle(JINGLE, 35249);
      const rats = Array.from({ length: RATS }, (_, index) => {
        const rat = Scenes.actor(scene, RAT, [PIER[0] - 1 - index, PIER[1], 0], [PIER[0], PIER[1]]);
        rat?.setScriptedMovement(true);
        return rat;
      });
      parade(player, scene, rats, back, () => say("Each rat"));
    });
  }

  function parade(player, scene, rats, back, drowned) {
    const at = (ticks, run) => Scenes.later(scene, ticks, run);
    const camera = (move, look, moves, looks) => Scenes.camera(player, move, look, moves, looks);
    at(1, () => {
      camera([3047, 3203, 500], [3040, 3203, 450], { rate: 100, rate2: 100 });
      Scenes.fade(player, false);
    });
    at(5, () => {
      player.performAnimation(new Animation(PLAY_SEQ));
      camera([3044, 3209, 1900], [3044, 3203, 500], { rate: 3, rate2: 3 });
    });
    at(14, () => camera([3055, 3208, 1125], [3049, 3203, 250], { rate: 1, rate2: 1 }));
    rats.forEach((rat, index) => {
      const step = 16 + 4 * index;
      at(step, () => rat?.telejump(Scenes.tileFor(player, EDGE)));
      at(step + 1, () => {
        if (rat) Scenes.walk(rat, index === 0 ? [3047, 3203, 0] : [3048, 3203, 0]);
        rat?.performAnimation(seq("rat_pier_death"));
        sound(player, SPLASH_SOUND);
        for (const next of rats.slice(index + 1)) {
          const tile = next && Scenes.toSource(next);
          if (tile) Scenes.walk(next, [tile.getX() + 1, tile.getY(), 0]);
        }
      });
      at(step + 2, () => Scenes.removeActor(scene, rat));
    });
    at(46, () => {
      drowned();
      Scenes.fade(player, true);
    });
    at(50, () => {
      Scenes.end(player, false);
      Scenes.place(player, back);
      player.performAnimation(new Animation(-1));
      Scenes.fade(player, false);
    });
  }

  api.onItemAction("Music scroll", { Read: readMusic });
  api.onItemAction("Snake charm", { Play: openFlute });
  api.onInterfaceActionButton([BUTTON.octave, ...NOTES.keys(), BUTTON.play, BUTTON.next, BUTTON.previous].map((child) => uid(FLUTE, child)), press);
  api.onInterfaceActionButton(uid(MUSIC, BUTTON.closeMusic), (event) => {
    event.handled = true;
    event.player.getPacketSender().sendInterfaceRemoval();
  });
};
Object.assign(module.exports, { TUNE, NOTES, soundOf, isTune, FLUTE, BUTTON, VARBIT });
