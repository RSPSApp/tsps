/**
 * The snake charm's Play (interface 282, rc_flute): eight pages of one note each, played a tick apart (the Wiki, and
 * recording 243/930113 t3831-4083 for the buttons and sounds). Ratcatchers' own Play, from its charm on, answers first.
 */
const PAGES = 8;
const PLAY_SEQ = 2903; // ratcatcher_walk_with_flute
const COMPONENT = Object.freeze({ PAGE: 10, OCTAVE: 11, PLAY: 20, NEXT: 21, PREVIOUS: 22, PREVIOUS_LAYER: 23, NEXT_LAYER: 24 });
/** component -> [fingering, low sound, high sound]; C# and C have no high one. The buttons light on the fingering. */
const NOTES = new Map([
  [12, [63, 1836, 1824]], [13, [62, 1837, 1825]], [14, [60, 1838, 1826]], [15, [56, 1841, 1829]], [16, [48, 1831, 1819]],
  [17, [32, 1832, 1820]], [18, [1, 1821, null]], [19, [24, 1822, null]],
]);
const HIGH = 64; // the octave's bit beside the fingering
/** vc_note1-8; vc_note_current, whose bits vc_fingers_current and the rest also read; vc_note_number; ratcatch_music_len. */
const VARBIT = Object.freeze({ NOTE_1: 1395, CURRENT: 1411, PAGE: 1420, LENGTH: 1421 });
/** note -> the sound Play makes; a high C or C# is silent there (t4076-4083). */
const PLAYED = new Map([...NOTES.values()].flatMap(([fingers, low, high]) => [[fingers, low], ...(high === null ? [] : [[fingers | HIGH, high]])]));

module.exports = function createFlute(api, ids, scenes) {
  const { core } = api;
  const GROUP = ids.INTERFACE.FLUTE;
  const uid = (component) => (GROUP << 16) | component;
  /** player -> { page, current, notes } while the flute is open; a note is its fingering and the octave's bit, 0 none. */
  const tunes = new Map();
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);
  const varbit = (player, id, value) => player.getPacketSender().sendVarbit(id, value);

  function sendPage(player, tune) {
    const packets = player.getPacketSender();
    varbit(player, VARBIT.PAGE, tune.page);
    varbit(player, VARBIT.CURRENT, tune.current);
    packets.sendString(`Page ${tune.page + 1} of ${PAGES}`, uid(COMPONENT.PAGE));
    packets.sendInterfaceDisplayState(uid(COMPONENT.PREVIOUS_LAYER), tune.page === 0);
    packets.sendInterfaceDisplayState(uid(COMPONENT.NEXT_LAYER), tune.page === PAGES - 1);
  }

  function open(event) {
    if (event.itemId !== ids.ITEM.SNAKE_CHARM) return false;
    event.handled = true;
    const { player } = event;
    const tune = { page: 0, current: 0, notes: new Array(PAGES).fill(0) };
    tunes.set(player, tune);
    tune.notes.forEach((note, page) => varbit(player, VARBIT.NOTE_1 + page, note));
    sendPage(player, tune);
    player.getPacketSender().sendInterface(GROUP);
  }

  /** The page keeps its note when it is left or played (t3888, t4076). */
  function keep(player, tune) {
    tune.notes[tune.page] = tune.current;
    varbit(player, VARBIT.NOTE_1 + tune.page, tune.current);
  }

  function press({ player, buttonId }) {
    const tune = tunes.get(player);
    if (!tune) return true;
    const component = buttonId & 0xffff;
    if (component === COMPONENT.OCTAVE) {
      tune.current ^= HIGH;
      varbit(player, VARBIT.CURRENT, tune.current);
    } else if (component === COMPONENT.NEXT || component === COMPONENT.PREVIOUS) {
      const page = tune.page + (component === COMPONENT.NEXT ? 1 : -1);
      if (page < 0 || page >= PAGES) return true;
      keep(player, tune);
      tune.page = page;
      tune.current = tune.notes[page]; // the octave with it: a new page starts low (t3927)
      sendPage(player, tune);
    } else if (component === COMPONENT.PLAY) play(player, tune);
    else if (NOTES.has(component)) {
      const [fingers, low, high] = NOTES.get(component);
      const octave = tune.current & HIGH;
      tune.current = fingers | octave;
      varbit(player, VARBIT.CURRENT, tune.current);
      if (octave && high === null) player.sendMessage("I just can't hit that high note.");
      sound(player, octave && high !== null ? high : low);
    }
    return true;
  }

  /** A tick for every page up to the last one with a note, blank ones too (t4076: pages 5 and 8 at t4080 and t4083). */
  function play(player, tune) {
    keep(player, tune);
    const notes = tune.notes.slice(0, tune.notes.findLastIndex((note) => note !== 0) + 1);
    varbit(player, VARBIT.LENGTH, notes.length);
    player.getPacketSender().sendInterfaceRemoval();
    player.performAnimation(new core.Animation(PLAY_SEQ));
    notes.forEach((note, page) => {
      if (!PLAYED.has(note)) return;
      if (page === 0) sound(player, PLAYED.get(note));
      else scenes.later(player, page, () => sound(player, PLAYED.get(note)));
    });
  }

  function register() {
    api.onItemAction("Snake charm", { Play: open });
    api.onInterfaceActionButton([COMPONENT.OCTAVE, ...NOTES.keys(), COMPONENT.PLAY, COMPONENT.NEXT, COMPONENT.PREVIOUS].map(uid), press);
    api.onCustomEvent("interface:closed", ({ player, interfaceId }) => { if (interfaceId === GROUP) tunes.delete(player); });
    api.onPlayerLogout(({ player }) => tunes.delete(player));
  }
  return { register, open, press, tunes };
};
