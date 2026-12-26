/**
 * Forgettable Tale...: the cart tunnel's junction puzzle. The dwarven machinery opens forget_puzzle1/2/3 (one per
 * chasm), where square stones turn the junctions; the cart then follows them to a platform, the chasm's way out, a
 * dead end or a junction left unturned.
 *
 * Sources: rsprox.com 327b24a2 (rev 243, every ride of the three chasms) and 3038ef54, f0da29f3 (the same Oks); the
 * cache (forget_puzzle1-3, forget_set_switches, the junction locs); the Wiki's Room 1/3/5 steps.
 *  - Control (rsprox 327b24a2 tick 607): forget_num_left (861) = green stones carried, forget_num_right (862) = yellow
 *    ones, each forget_ifN (842-860) back to 0, then the modal. A click turns a junction 0 -> 1 (green, the upper
 *    branch) -> 2 (yellow, the lower) -> 0, counting the stone out of and back into its colour (ticks 611-617), with
 *    forget_placestone (1116); with no green left it goes 0 -> 2 (3038ef54 switch_l, 179baf67 switch_d). The stones
 *    stay in the inventory: placing one does not use it.
 *  - Which switch is which junction: the Ok's junction locs (tick 618: switch_a turns 1872,4957, switch_c 1881,4948)
 *    and every recorded ride, laid on the track locs; the interface's lit-track models (forget_set_switches) for the
 *    branches no recording rode.
 *  - Platforms: the return cart appears where the ride ends and the player steps off it (ticks 644, 10659, 15068,
 *    16049, 20609, 21695); the chasm's platform boxes are runtime locs, not on the map. Room 1's two platforms are
 *    one place shown two ways, each with its own box: on the first the player steps from 1897,4986 through the second
 *    platform's box tile (ticks 644-658), on the second only the box at 1897,4986 is there (ticks 715-728).
 * Ours:
 *  - A branch whose end no recording or Wiki names (a buffer, or a track that stops) is a dead end.
 *  - Room 3's top box (empty, the Wiki) is taken to be junction i's lower branch: the only unrecorded branch the
 *    chasm's stones can reach whose interface track runs to the top right. Its line plays at the start, without the
 *    ride there: the box stands at 1918,4990,3, but no recording rides to it, so its landing and cart back are unknown.
 *  - With no yellow left, a green junction's click takes it back to unset.
 */

const BUSY_VARBIT = 12393;
const FIRST_SWITCH_VARBIT = 842; // forget_if1; forget_if19 is 860
const GREEN_LEFT_VARBIT = 861; // forget_num_left
const YELLOW_LEFT_VARBIT = 862; // forget_num_right
const PLACE_STONE_SOUND = 1116; // forget_placestone
const SWITCHES_ATTRIBUTE = "quest.forgettable_tale.junctions";

const GREEN = 1;
const YELLOW = 2;

/** A route's end that is not a platform. */
const BLOCKED = "blocked";
const DEAD_END = "end";
const EXIT = "exit";
const TOP_BOX = "top";

/**
 * Each chasm: its interface, its switch letters in varbit order, each junction's [green, yellow] branch (a letter,
 * "p<n>" for platform n, or an end), its platforms (return cart and the tile stepped onto) and boxes (a box with a
 * `platform` stands on that platform only).
 */
const CHASMS = Object.freeze({
  1: {
    group: "forget_puzzle1",
    switches: "abcdefgh",
    junctions: {
      a: ["b", "c"], b: ["d", "e"], c: ["p0", "f"],
      // d's upper branch runs to the top box, which three greens would reach: the chasm has two (Wiki: "cannot be reached").
      d: [DEAD_END, "p1"], e: ["p1", DEAD_END], f: ["g", DEAD_END], g: [EXIT, "h"], h: [DEAD_END, DEAD_END],
    },
    platforms: [{ cart: [1897, 4987, 3], landing: [1897, 4986, 3] }, { cart: [1897, 4984, 3], landing: [1897, 4985, 3] }],
    boxes: [
      { at: [1898, 4985, 3], face: 2, green: 1, yellow: 0, platform: 0, variant: "exploring-the-closed-tunnel-room-1-searching-the-second-box" },
      { at: [1897, 4986, 3], face: 0, green: 0, yellow: 1, platform: 1, variant: "exploring-the-closed-tunnel-room-1-searching-the-third-box" },
    ],
    start: { green: 1, yellow: 1, variant: "exploring-the-closed-tunnel-room-1-searching-the-first-box" },
  },
  3: {
    group: "forget_puzzle2",
    switches: "abcdefghijkl",
    junctions: {
      a: ["b", "c"], b: ["d", "e"], c: [DEAD_END, "f"], d: ["g", "j"], e: [DEAD_END, "p0"], f: ["k", "h"],
      g: [DEAD_END, "i"], h: ["k", DEAD_END], i: [DEAD_END, TOP_BOX], j: ["l", DEAD_END], k: ["p1", DEAD_END], l: [DEAD_END, EXIT],
    },
    platforms: [{ cart: [1898, 4987, 3], landing: [1898, 4986, 3] }, { cart: [1906, 4987, 3], landing: [1906, 4986, 3] }],
    boxes: [
      { at: [1898, 4985, 3], face: 2, green: 1, yellow: 0, variant: "exploring-the-closed-tunnel-room-3-searching-the-second-box" },
      { at: [1906, 4985, 3], face: 2, green: 1, yellow: 0, variant: "exploring-the-closed-tunnel-room-3-searching-the-third-box" },
    ],
    start: { green: 1, yellow: 2, variant: "exploring-the-closed-tunnel-room-3-searching-the-first-box" },
    topBox: "exploring-the-closed-tunnel-room-3-searching-the-fourth-box",
  },
  5: {
    group: "forget_puzzle3",
    switches: "abcdefghijklmnopqrs",
    junctions: {
      a: ["b", "c"], b: ["d", DEAD_END], c: [DEAD_END, "e"], d: [DEAD_END, "f"], e: [DEAD_END, "g"], f: ["h", "p0"],
      g: ["i", "j"], h: [DEAD_END, "k"], i: ["l", DEAD_END], j: ["m", DEAD_END], k: ["n", "o"], l: ["p1", "r"],
      m: [DEAD_END, "p"], n: [DEAD_END, "q"], o: [DEAD_END, DEAD_END], p: ["s", DEAD_END], q: [DEAD_END, EXIT],
      r: [DEAD_END, DEAD_END], s: [DEAD_END, DEAD_END],
    },
    platforms: [{ cart: [1906, 4984, 3], landing: [1906, 4985, 3] }, { cart: [1897, 4984, 3], landing: [1897, 4985, 3] }],
    boxes: [
      { at: [1906, 4987, 3], face: 0, green: 1, yellow: 1, variant: "exploring-the-closed-tunnel-room-5-searching-the-second-box" },
      { at: [1898, 4986, 3], face: 1, green: 1, yellow: 1, variant: "exploring-the-closed-tunnel-room-5-searching-the-third-box" },
    ],
    start: { green: 2, yellow: 2, variant: "exploring-the-closed-tunnel-room-5-searching-the-first-box" },
  },
});

let api;
let ids;
/** Players with the machinery open -> { chasm, settings, green, yellow }. */
const open = new WeakMap();
/** Players on a platform -> the return cart and boxes shown to them. */
const shown = new WeakMap();

function resolveIds() {
  if (ids) return ids;
  const { CacheDefinitions } = api.core;
  const component = (name) => {
    const id = CacheDefinitions.getComponentId(name);
    if (!Number.isInteger(id)) throw new Error(`[ForgettableTale] unknown component ${name}`);
    return id;
  };
  ids = { groups: {}, buttons: new Map() };
  for (const [chasm, data] of Object.entries(CHASMS)) {
    const ok = component(`${data.group}:ok_button`);
    ids.groups[chasm] = ok >>> 16;
    ids.buttons.set(ok, { chasm: Number(chasm), index: -1 });
    [...data.switches].forEach((letter, index) =>
      ids.buttons.set(component(`${data.group}:switch_${letter}`), { chasm: Number(chasm), index }));
  }
  return ids;
}

/** The junctions as last set in this chasm's machinery (0 unset, 1 green, 2 yellow). */
function settingsOf(player, chasm) {
  const saved = String(player.getAttribute(SWITCHES_ATTRIBUTE) ?? "");
  const count = CHASMS[chasm].switches.length;
  return Array.from({ length: count }, (_, index) => Number(saved[index]) || 0);
}

/** Sets the junctions (an array of 0/1/2, or nothing to clear them). */
function setSettings(player, settings = []) {
  player.setAttribute(SWITCHES_ATTRIBUTE, settings.some(Boolean) ? settings.join("") : "");
}

function openMachinery(player, chasm, green, yellow) {
  const { groups } = resolveIds();
  const count = CHASMS[chasm].switches.length;
  const state = { chasm, settings: new Array(count).fill(0), green, yellow };
  open.set(player, state);
  const out = player.getPacketSender();
  out.sendVarbit(GREEN_LEFT_VARBIT, green);
  out.sendVarbit(YELLOW_LEFT_VARBIT, yellow);
  for (let index = 0; index < count; index++) out.sendVarbit(FIRST_SWITCH_VARBIT + index, 0);
  out.sendInterface(groups[chasm]);
  out.sendVarbit(BUSY_VARBIT, 1);
}

/** The junction's next setting: green while a green is left, then yellow while a yellow is, then unset. */
function turn(state, index) {
  const value = state.settings[index];
  if (value === GREEN) state.green++;
  if (value === YELLOW) state.yellow++;
  if (value === 0 && state.green > 0) {
    state.green--;
    return GREEN;
  }
  if (value !== YELLOW && state.yellow > 0) {
    state.yellow--;
    return YELLOW;
  }
  return 0;
}

function pressButton(event) {
  const { player, buttonId } = event;
  const state = open.get(player);
  const button = resolveIds().buttons.get(buttonId);
  if (!state || !button || button.chasm !== state.chasm) return;
  event.handled = true;
  const out = player.getPacketSender();
  if (button.index < 0) {
    out.sendInterfaceRemoval();
    return;
  }
  const value = turn(state, button.index);
  if (value === state.settings[button.index]) return;
  state.settings[button.index] = value;
  out.sendVarbit(GREEN_LEFT_VARBIT, state.green);
  out.sendVarbit(YELLOW_LEFT_VARBIT, state.yellow);
  out.sendVarbit(FIRST_SWITCH_VARBIT + button.index, value);
  out.sendSound(PLACE_STONE_SOUND, 0, 0);
}

/** Ok or not, the stones stay where they were put: the switch varbits hold them. */
function closed({ player, interfaceId }) {
  const state = open.get(player);
  if (!state || interfaceId !== resolveIds().groups[state.chasm]) return;
  open.delete(player);
  setSettings(player, state.settings);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

/**
 * Where the cart goes with the junctions as set: { end: "p<n>" | EXIT | DEAD_END | BLOCKED | TOP_BOX, platform }.
 */
function route(player, chasm) {
  const { switches, junctions } = CHASMS[chasm];
  const settings = settingsOf(player, chasm);
  let at = switches[0];
  for (;;) {
    const value = settings[switches.indexOf(at)];
    if (value !== GREEN && value !== YELLOW) return { end: BLOCKED };
    const next = junctions[at][value - 1];
    if (!junctions[next]) {
      const platform = /^p(\d)$/.exec(next);
      return platform ? { end: next, platform: Number(platform[1]) } : { end: next };
    }
    at = next;
  }
}

const locationOf = ([x, y, z]) => new api.core.Location(x, y, z);

/** On a platform: its return cart and the chasm's boxes that stand there, for this player only. */
function showPlatform(player, chasm, platform) {
  clearPlatform(player);
  const { GameObject, ObjectIdentifiers, ObjectManager } = api.core;
  const data = CHASMS[chasm];
  const boxes = data.boxes.filter((box) => box.platform === undefined || box.platform === platform);
  const objects = [
    new GameObject(ObjectIdentifiers.TRAIN_CART_6, locationOf(data.platforms[platform].cart), 10, 2, null).setOwner(player),
    ...boxes.map((box) => new GameObject(ObjectIdentifiers.BOX, locationOf(box.at), 10, box.face, null).setOwner(player)),
  ];
  for (const object of objects) ObjectManager.register(object, true);
  shown.set(player, objects);
}

function clearPlatform(player) {
  for (const object of shown.get(player) ?? []) api.core.ObjectManager.deregister(object, true);
  shown.delete(player);
}

/** The platform box on this tile (its index), or -1 for the chasm's start box. */
function boxAt(chasm, location) {
  const x = location?.x ?? location?.getX?.();
  const y = location?.y ?? location?.getY?.();
  const z = location?.z ?? location?.getZ?.();
  return CHASMS[chasm].boxes.findIndex(({ at }) => at[0] === x && at[1] === y && at[2] === z);
}

function landingOf(chasm, platform) {
  return locationOf(CHASMS[chasm].platforms[platform].landing);
}

function attach(pluginApi) {
  api = pluginApi;
  api.persistAttribute(SWITCHES_ATTRIBUTE, "");
  api.onInterfaceActionButton([...resolveIds().buttons.keys()], pressButton);
  api.onCustomEvent("interface:closed", closed);
}

module.exports = {
  attach,
  CHASMS,
  BLOCKED,
  DEAD_END,
  EXIT,
  TOP_BOX,
  openMachinery,
  route,
  setSettings,
  showPlatform,
  clearPlatform,
  boxAt,
  landingOf,
};
