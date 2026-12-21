/**
 * The snake charm's Play (interface 282, rc_flute): eight pages of one note each, played a tick apart (the Wiki, and
 * recording 1003247 t3831-4083 for the buttons and sounds). Ratcatchers' own Play, from its charm on, answers first.
 */
const PAGES = 8;
const PLAY_SEQ = 2903; // ratcatcher_walk_with_flute
const COMPONENT = Object.freeze({ PAGE: 10, OCTAVE: 11, PLAY: 20, NEXT: 21, PREVIOUS: 22, PREVIOUS_LAYER: 23, NEXT_LAYER: 24 });
/** component -> [low sound, high sound]; C and C# have no high one. */
const NOTES = new Map([
  [12, [1836, 1824]], [13, [1837, 1825]], [14, [1838, 1826]], [15, [1841, 1829]], [16, [1831, 1819]], [17, [1832, 1820]],
  [18, [1821, null]], [19, [1822, null]],
]);

module.exports = function createFlute(api, ids, scenes) {
  const { core } = api;
  const GROUP = ids.INTERFACE.FLUTE;
  const uid = (component) => (GROUP << 16) | component;
  /** player -> { page, high, notes } while the flute is open. */
  const tunes = new Map();
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);

  function sendPage(player, tune) {
    const packets = player.getPacketSender();
    packets.sendString(uid(COMPONENT.PAGE), `Page ${tune.page + 1} of ${PAGES}`);
    packets.sendInterfaceDisplayState(uid(COMPONENT.PREVIOUS_LAYER), tune.page === 0);
    packets.sendInterfaceDisplayState(uid(COMPONENT.NEXT_LAYER), tune.page === PAGES - 1);
  }

  function open(event) {
    if (event.itemId !== ids.ITEM.SNAKE_CHARM) return false;
    event.handled = true;
    const tune = { page: 0, high: false, notes: new Array(PAGES).fill(null) };
    tunes.set(event.player, tune);
    sendPage(event.player, tune);
    event.player.getPacketSender().sendInterface(GROUP);
  }

  function press({ player, buttonId }) {
    const tune = tunes.get(player);
    if (!tune) return true;
    const component = buttonId & 0xffff;
    if (component === COMPONENT.OCTAVE) tune.high = !tune.high;
    else if (component === COMPONENT.NEXT || component === COMPONENT.PREVIOUS) {
      tune.page = Math.max(0, Math.min(PAGES - 1, tune.page + (component === COMPONENT.NEXT ? 1 : -1)));
      sendPage(player, tune);
    } else if (component === COMPONENT.PLAY) play(player, tune);
    else if (NOTES.has(component)) {
      const [low, high] = NOTES.get(component);
      if (tune.high && high === null) player.sendMessage("I just can't hit that high note.");
      const note = tune.high && high !== null ? high : low;
      tune.notes[tune.page] = note;
      sound(player, note);
    }
    return true;
  }

  function play(player, tune) {
    const notes = tune.notes.filter((note) => note !== null);
    player.getPacketSender().sendInterfaceRemoval();
    player.performAnimation(new core.Animation(PLAY_SEQ));
    notes.forEach((note, index) => (index === 0 ? sound(player, note) : scenes.later(player, index, () => sound(player, note))));
  }

  function register() {
    api.onItemAction("Snake charm", { Play: open });
    api.onInterfaceActionButton([COMPONENT.OCTAVE, ...NOTES.keys(), COMPONENT.PLAY, COMPONENT.NEXT, COMPONENT.PREVIOUS].map(uid), press);
    api.onCustomEvent("interface:closed", ({ player, interfaceId }) => { if (interfaceId === GROUP) tunes.delete(player); });
    api.onPlayerLogout(({ player }) => tunes.delete(player));
  }
  return { register, open, press, tunes };
};
