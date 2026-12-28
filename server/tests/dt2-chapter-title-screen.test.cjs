// Run after `yarn build`: node --test tests/dt2-chapter-title-screen.test.cjs
// Desert Treasure II: the chapters' titles, tick by tick against rsprox 1703 (rev 226, an ordinary world). A place's stands on
// black, a boss's over the scene that shows the boss. Each belongs to the scene the player is in: whoever teleports out, is taken
// elsewhere or dies meanwhile has their screen, minimap and feet back at once; who stays sees all of it; and what somebody else
// lays over the screen in the meantime, another fade to black too, stays until they close it. The boat, the prison's door, the rope
// to Lassar and the Guardian's ride have no title on a way back in, and hold the player either way, until the tick after the black
// lifts. The players' own clicks through the client's packets, every plugin loaded; supplied are the accounts, the quest stage, what
// they carry, where they stand and the Guardian's last word.
const assert = require("node:assert/strict");
const { afterEach, before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const BLACK = 174, TITLE = 837, SANITY_HUD = 834; // fade_overlay, dt2_textoverlay, the Whisperer's HUD
const OVERLAY = (161 << 16) | 1, component = (id) => (TITLE << 16) | id, TITLE_TEXT = component(12);
const FADE_LAYER = 7057, FADE_TEXT = 7059, CLEAR = 255;
const DUSK = 97, PRISON_DUSK = 200; // darkness_light, a black layer of that opacity over the whole prison (1703, 9029 to 10228)
/** Ticks after a title opens. A place's (The Stranglewood 1925, The Scar 4859, Ghorrock Prison 9012, Lassar Undercity 11929). */
const PLACE = { name: 2, wiped: 10, landing: 13, lifts: 15, closes: 17 };
/** A boss's (Vardorvis 3511, The Leviathan 8339, Duke Sucellus 10443, The Whisperer 15812). `closes`: ours, if no fade came before. */
const BOSS = { name: 1, wiped: 13, closes: 20 };
const LIFT_TICKS = 2;
const VARROCK = [3213, 3424, 0], MINIMAP = 6719, RING_OF_VISIBILITY = 4657, QUEST_VARDORVIS = 12224; // 6719: minimap_state
const PACK_TAB = (161 << 16) | 79, PACK = 149; // toplevel's inventory slot

const PRISON = { "sucellus-captain-accepted": true };
const PAST_THE_CELL = { ...PRISON, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true };
const click = (s, [x, y], option) => {
  const loc = s.sdk.client.read.getNearbyLocs({ radius: 3 }).find((l) => l.x === x && l.y === y && l.options.some((o) => o?.toLowerCase() === option.toLowerCase()));
  assert.ok(loc, `${option} at ${x},${y}`);
  s.sdk.client.write.interactLoc(x, y, loc.id, option);
};
const areaTile = (s, key, tile) => s.player.getAttribute(PREFIX + key).tile(...tile);
const stand = (s, location) => s.player.moveTo(location);
const DARK = "black", NAMED = "the name on black", NAME = "the name", DIM = "dusk", OPEN = "open";
/** What a plain colour of this opacity (0 is solid) makes of the view. */
const shade = (opacity) => (opacity === 0 ? DARK : opacity === PRISON_DUSK ? DIM : OPEN);
/** What a player sees who comes to a place: its title opens three ticks after the fade. */
const ARRIVAL = { ticks: PLACE, opens: 3, lands: 16, screen: [[0, BLACK], [3, TITLE], [20, undefined]], view: [[0, DARK], [5, NAMED], [13, DARK], [18, OPEN]] };
/** The prison's: the black lifts to the dusk, which stays. */
const INTO_THE_PRISON = { ...ARRIVAL, title: "Ghorrock Prison", from: PRISON_DUSK, lit: PRISON_DUSK, after: DUSK, screen: [[0, BLACK], [3, TITLE], [20, DUSK]], view: [[0, DARK], [5, NAMED], [13, DARK], [18, DIM]] };
/**
 * The boat, the prison's door, the rope and the Guardian's ride take the minimap from the tick after the fade until the black lifts,
 * and hold the player for one tick more: live refuses a click on the light's own tick (1703, 15639) and takes one on the next (3285, 19787 and 19788).
 */
const RIDE = { held: true, hidden: [1, 18] };

/** The Catalytic Guardian's last word, which the ride follows; dt2-scar-ride-screen.test.cjs clicks through the talk before it. */
const lastWord = (text) => ({ player }) => {
  const line = { player, npcId: 12384, text, step: { npc: text } };
  PluginManager.emitCustomEvent("npc-dialogue:line", line);
  line.after();
};

/**
 * The scenes with a title: `opens` is its tick, counted from the scene's fade to black (0); `screen` is what is over the screen
 * and `view` what the player sees of it, each by the tick it changes. `held`: the player's own clicks lead to nothing meanwhile.
 * `hidden`: the ticks without a minimap, from the first until it is back with the light. `after`: the layer the place itself has
 * over the screen, if any; `stays`: the one the scene leaves there. `replays`: it plays on when their tasks are cancelled. `asks`:
 * the first tick on which it asks whether the player is still there (1 if not given). `figures`: the NPCs it shows them.
 */
const SCENES = {
  "the first boat to the Stranglewood": {
    ...ARRIVAL, ...RIDE, title: "The Stranglewood",
    at: [1227, 3468], progress: { "vardorvis-progress": 5 }, start: (s) => click(s, [1227, 3469], "Travel"),
  },
  "the door of Ghorrock Prison": {
    ...INTO_THE_PRISON, ...RIDE,
    at: [2927, 10353], progress: PRISON, start: (s) => click(s, [2926, 10354], "Enter"),
  },
  "the first climb down to Lassar": {
    ...ARRIVAL, ...RIDE, title: "Lassar Undercity",
    at: [2922, 5826], progress: { lassar: { rope: true, ropeTied: true, entered: false } }, start: (s) => click(s, [2922, 5827], "Climb-rope"),
  },
  "the first ride to the Scar": {
    ...ARRIVAL, ...RIDE, title: "The Scar",
    at: [3612, 9473], progress: {}, start: lastWord("Then may your death come quick, human. Good luck."),
  },
  // The recorded gate scene (1703 [10422-10465]): the pan and the sleeping Duke under the title at +21, the landing at +41. Its cutscene takes the tabs and minimap (held), as at [10424].
  "the Duke's gate": {
    ticks: BOSS, title: "Duke Sucellus", opens: 21, held: true, screen: [[0, BLACK], [5, undefined], [15, BLACK], [20, undefined], [21, TITLE], [39, BLACK], [45, undefined]], asks: 2,
    view: [[0, DARK], [3, OPEN], [15, DARK], [18, OPEN], [22, NAME], [34, OPEN], [39, DARK], [43, OPEN]],
    at: [2927, 10353], progress: { ...PAST_THE_CELL, "sucellus-prison-complete": true, "sucellus-prison-gear-returned": true },
    ready: (s) => stand(s, areaTile(s, "sucellus-area", [167, 96, 0])),
    start: (s) => { const gate = areaTile(s, "sucellus-area", [167, 97, 0]); click(s, [gate.getX(), gate.getY()], "Open"); },
  },
  "Vardorvis' rocks": {
    ticks: BOSS, title: "Vardorvis", opens: 6, screen: [[0, BLACK], [6, TITLE], [21, BLACK], [27, undefined]],
    view: [[0, DARK], [4, OPEN], [7, NAME], [19, OPEN], [21, DARK], [25, OPEN]], held: true, lands: 23, hidden: [2, 25], asks: 2, figures: [12228],
    at: [1117, 3429], progress: { "vardorvis-progress": 16 }, start: (s) => click(s, [1118, 3428], "Climb-over"),
  },
  "the rowboat to the Leviathan": {
    ticks: BOSS, title: "The Leviathan", opens: 6, screen: [[0, BLACK], [6, TITLE], [22, BLACK], [28, undefined]],
    view: [[0, DARK], [4, OPEN], [7, NAME], [19, OPEN], [22, DARK], [26, OPEN]], held: true, replays: true, lands: 24, hidden: [2, 26], figures: [12219, 12221],
    at: [3610, 9473],
    progress: { "scar-demons-defeated": true, "scar-boat-tried": true, "scar-boat3-burned": true, "scar-persten-room3-talked": true, "scar-leviathan-ready": true },
    ready: (s) => stand(s, areaTile(s, "scar-area", [64, 35, 0])),
    start: (s) => { const boat = areaTile(s, "scar-area", [65, 35, 0]); click(s, [boat.getX(), boat.getY()], "Travel"); },
  },
  "the Whisperer's cathedral": {
    ticks: BOSS, title: "The Whisperer", opens: 10, screen: [[0, BLACK], [10, TITLE], [25, BLACK], [30, undefined], [31, SANITY_HUD]],
    view: [[0, DARK], [4, OPEN], [11, NAME], [23, OPEN], [25, DARK], [28, OPEN]], held: true, hidden: [2, 28], figures: [12213], stays: SANITY_HUD,
    at: [2655, 6385], progress: { lassar: { rope: true, ropeTied: true, entered: true, inShadow: false, cameTo: true, cathedralTentacles: true } },
    start: (s) => s.sdk.client.write.walk(2655, 6384),
  },
};
/**
 * A way back in: no title, the landing on 3 and the light on 5 (the boat in 1703, 3886 to 3893, and after the quest in 3285 and
 * 3344; the rope in 1703, 15634 to 15641; the Scar in 1703, 8235 to 8242; the door after the quest in 91, 1751, 1827 and 3285).
 */
const AGAIN = { held: true, hidden: [1, 5], lands: 3, screen: [[0, BLACK], [7, undefined]], view: [[0, DARK], [5, OPEN]] };
const PRISON_DOOR = {
  at: [2927, 10353], from: PRISON_DUSK, start: (s) => click(s, [2926, 10354], "Enter"),
  ready: (s) => stand(s, new s.core.Location(2927, 10353, 0)), // the login put them back into the prison
};
const PRISON_AGAIN = { ...AGAIN, ...PRISON_DOOR, after: DUSK, screen: [[0, BLACK], [7, DUSK]], view: [[0, DARK], [5, DIM]] };
const RETURNS = {
  "a later boat to the Stranglewood": { ...SCENES["the first boat to the Stranglewood"], ...AGAIN, title: undefined, progress: { "vardorvis-progress": 6 } },
  "the boat to the Stranglewood after the quest": { ...SCENES["the first boat to the Stranglewood"], ...AGAIN, title: undefined, progress: {}, stage: "complete" },
  "the prison's door once more, the guard still ahead": { ...PRISON_AGAIN, progress: { ...PRISON, "sucellus-prison-entered": true } },
  "the prison's door once more, the cell behind them": { ...PRISON_AGAIN, progress: PAST_THE_CELL },
  "the prison's door with the Duke dead, into the asylum": {
    ...AGAIN, ...PRISON_DOOR,
    progress: { ...PAST_THE_CELL, "sucellus-prison-complete": true, "sucellus-prison-gear-returned": true, "sucellus-defeated": true },
  },
  "a later ride to the Scar": {
    ...SCENES["the first ride to the Scar"], ...AGAIN, title: undefined, progress: { "scar-guardian-accepted": true }, start: lastWord("Very well. Good luck."),
  },
  "a later climb down to Lassar": { ...SCENES["the first climb down to Lassar"], ...AGAIN, title: undefined, progress: { lassar: { rope: true, ropeTied: true, entered: true } } },
};
const ROWBOAT = "the rowboat to the Leviathan", ROWS_BACK = "the rowboat back to the Leviathan", LEVIATHAN_STARTED = 1 << 3;
const CATHEDRAL = "the Whisperer's cathedral";
const WAYS = {
  ...SCENES, ...RETURNS,
  // After an escape: a fade straight to the lair (inferred). The player's feet stay their own.
  [ROWS_BACK]: {
    ...SCENES[ROWBOAT], title: undefined, held: false, replays: false, hidden: undefined, figures: undefined, lands: 2, asks: 2,
    progress: { ...SCENES[ROWBOAT].progress, "bosses-started": LEVIATHAN_STARTED }, screen: [[0, BLACK], [4, undefined]], view: [[0, DARK], [2, OPEN]],
  },
};
const RIDES = ["the first boat to the Stranglewood", "the door of Ghorrock Prison", "the first climb down to Lassar", "the first ride to the Scar", ...Object.keys(RETURNS)];
/** The tick after a scene's title: its own close, or the scene's next fade. */
const titleGone = ({ screen }) => screen[screen.findIndex(([, group]) => group === TITLE) + 1][0];
/** The scenes whose player may click under the black, a tablet too. */
const OPEN_SCENES = Object.keys(SCENES).filter((name) => !SCENES[name].held);

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

const login = (player) => PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
const at = ({ player }) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** The player of a play leaves the world before the next one begins, with their areas: a test may play a scene a hundred times. */
let visits = [];
async function clear() {
  const over = visits.splice(0);
  for (const { player, core } of over) if (player.isRegistered()) core.World.getRemovePlayerQueue().push(player);
  await over[0]?.ticks(1);
  for (const { end } of over) end();
}
afterEach(clear);
async function visit(setup) {
  let end;
  const s = await scenario({ after: (remove) => { end = remove; } }, setup);
  visits.push({ ...s, end });
  return s;
}
/** The changes of a value over the ticks: [[0, first], [tick, next], ...]. */
const runs = (values) => values.reduce((list, value, tick) => { if (tick === 0 || value !== values[tick - 1]) list.push([tick, value]); return list; }, []);

/** The layer over the player's screen: the very one that was opened, whoever did. */
const over = ({ player }) => player.getPacketSender().getSubInterfaceAt(OVERLAY);
/** How many of the NPCs that a scene shows its player are there. */
const figures = ({ core }, name) => (WAYS[name].figures ? [...core.World.getNpcs()].filter((npc) => WAYS[name].figures.includes(npc?.getId?.())).length : 0);

/** Starts a scene and runs it for `length` ticks from its fade (tick 0); `midway` maps a tick to what comes before it. */
async function play(name, midway = {}, length = (SCENES[name] ? titleGone(SCENES[name]) : 7) + 4, first = null) {
  const scene = WAYS[name];
  await clear();
  const s = await visit({ at: scene.at, skills: { hitpoints: 99 }, quests: { all: "complete", [QUEST]: scene.stage ?? CHAPTERS_STAGE }, inventory: ["Varrock teleport"] });
  s.player.setPlayerBot(false); // a turn on every tick, as a client's player has
  for (const [key, value] of Object.entries(scene.progress)) s.player.setAttribute(PREFIX + key, value);
  login(s.player);
  await s.ticks(2);
  scene.ready?.(s);
  first?.(s);
  await s.ticks(2);
  const sender = s.player.getPacketSender();
  sender.sendTabInterface(79, PACK); // the pack's tab is there from the login on; a test's player gets it here
  const overlay = () => sender.getSubInterfaceAt(OVERLAY)?.groupId;
  // What the client draws. The title's two layers are clear as it opens and 7057 fades them, 7059 its text; 948 fades the plain black.
  const drawn = { behind: CLEAR, before: CLEAR, text: null, ink: 0, plain: 0, from: null };
  const layers = { [component(1)]: "behind", [component(13)]: "before" };
  /** Notes what the sender is asked for, and sends it. */
  const note = (method, noted) => { const send = sender[method].bind(sender); sender[method] = (...args) => { noted(...args); return send(...args); }; };
  note("sendString", (line, uid) => { if (uid === TITLE_TEXT) drawn.text = line; });
  note("sendClientScript", (id, ...args) => {
    if (id === FADE_LAYER && layers[args[5]]) drawn[layers[args[5]]] = args[3];
    if (id === FADE_TEXT && args[3] === TITLE_TEXT) drawn.ink = args[1];
  });
  note("mountSubInterface", (uid, group, type, options) => {
    if (group === TITLE) Object.assign(drawn, { behind: CLEAR, before: CLEAR, text: null, ink: 0 });
    if (group === BLACK) {
      drawn.plain = options.postScripts[0].args[3];
      drawn.from ??= options.postScripts[0].args[1];
    }
  });
  let ownCamera = true;
  for (const [method, own] of [["sendCameraMoveTo", false], ["sendCameraMoveArc", false], ["sendCameraLookAt", false], ["sendCameraReset", true]]) note(method, () => { ownCamera = own; });
  const named = () => overlay() === TITLE && drawn.text !== null && drawn.ink === 0 && drawn.before === CLEAR;
  const view = () => {
    if (overlay() === BLACK) return shade(drawn.plain);
    if (overlay() === DUSK) return DIM;
    if (overlay() !== TITLE) return OPEN;
    return drawn.behind === 0 ? (named() ? NAMED : DARK) : named() ? NAME : drawn.before === 0 ? DARK : shade(drawn.behind);
  };
  assert.equal(overlay(), undefined, `${name}: nothing is over the screen before it`);
  scene.start(s);
  for (let tick = 0; tick < 12 && !overlay(); tick++) await s.ticks(1);
  assert.equal(overlay(), BLACK, `${name}: the scene starts`);
  const r = { ...s, drawn, screen: [], mounts: [], view: [], text: [], where: [], alive: [], minimap: [], held: [], pack: [], chat: [], camera: [], figures: [] };
  const look = () => {
    r.screen.push(overlay());
    r.mounts.push(over(s));
    r.view.push(view());
    r.text.push(named() ? drawn.text : null);
    r.where.push(at(s).join());
    r.alive.push(s.player.getHitpoints() > 0);
    r.minimap.push(s.sdk.client.read.getVarbit(MINIMAP) === 0);
    r.held.push(!s.player.getMovementQueue().getMobility().canMove());
    r.pack.push(sender.getSubInterfaceAt(PACK_TAB)?.groupId === PACK);
    r.chat.push(s.sdk.client.read.getDialog() === null); // some hold an empty box there
    r.camera.push(ownCamera);
    r.figures.push(figures(s, name));
  };
  look();
  for (let tick = 1; tick <= length; tick++) {
    await midway[tick]?.(r);
    await s.ticks(1);
    if (!s.player.isRegistered()) break;
    look();
  }
  return r;
}
const elsewhere = ({ player, core }) => player.moveTo(new core.Location(...VARROCK));
const breakTablet = ({ sdk }) => sdk.client.write.useItem(0, "Break");
/** A layer of somebody else's: a fade to black, or another group's. */
const layOver = ({ player }, group = BLACK) => player.getPacketSender().mountSubInterface(OVERLAY, group, 1, { postScripts: [{ scriptId: 948, args: [0, 255, 0, 0, 50] }] });
const strike = ({ player, core }) => player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(200, core.HitMask.RED)]);
const cancel = ({ player, core }) => core.TaskManager.cancelTasks(player);
/** A teleport that asks nobody: the player's own are refused while a scene holds them. */
const teleport = ({ player, core }) => core.TeleportHandler.teleport(player, new core.Location(...VARROCK), core.TeleportType.NORMAL, false);
/** Every tick of a scene, up to the one that closes its last layer. */
const everyTick = (name) => Array.from({ length: WAYS[name].screen.at(-1)[0] }, (_, i) => i + 1);

/** From `tick` on there is no title and no black over the screen, and a fade that still clears is closed. */
function screenIsTheirs(r, tick, what) {
  const seen = `${what}: ${JSON.stringify([runs(r.screen), runs(r.view)])}`;
  assert.ok(!r.screen.includes(TITLE, tick), `${seen}: no title from tick ${tick} on`);
  assert.ok(![DARK, NAMED, NAME].some((dark) => r.view.includes(dark, tick)), `${seen}: nothing covers it from tick ${tick} on`);
  // The prison's dusk and Lassar's HUD are the place's own, and stay over one who lies dead there.
  const open = (group, i) => group === undefined || ([DUSK, SANITY_HUD].includes(group) && !r.alive[tick + LIFT_TICKS + 1 + i]);
  assert.ok(r.screen.slice(tick + LIFT_TICKS + 1).every(open), `${seen}: nothing stays over it`);
}
/** The first tick on which they stand in Varrock's square, or -1. */
const inVarrock = (r) => r.where.findIndex((tile) => { const [x, y] = tile.split(",").map(Number); return Math.abs(x - VARROCK[0]) < 10 && Math.abs(y - VARROCK[1]) < 10; });
/** Their feet are their own: a click on one of the tiles around them takes them there. */
async function walks({ player, sdk, ticks }, what) {
  const from = player.getLocation().clone();
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    sdk.client.write.walk(from.getX() + dx, from.getY() + dy);
    await ticks(2);
    if (!player.getLocation().equals(from)) return;
  }
  assert.fail(`${what}: they don't walk from ${from}`);
}

for (const [name, { title, ticks, opens, lands, hidden, screen, view, replays, after, lit = CLEAR }] of Object.entries(SCENES)) {
  test(`${name}: "${title}" stands there from ${ticks.name} to ${ticks.wiped} ticks after it opens, for a player who stays`, async () => {
    const r = await play(name, {}, screen.at(-1)[0] + 3);
    assert.deepEqual(runs(r.screen), screen);
    assert.deepEqual(runs(r.view), view);
    assert.deepEqual(runs(r.text), [[0, null], [opens + ticks.name, title], [opens + ticks.wiped, null]]);
    if (hidden) assert.deepEqual(runs(r.minimap), [[0, true], [hidden[0], false], [hidden[1], true]], "the minimap");
    if (ticks === PLACE) {
      assert.deepEqual([r.where.findIndex((tile) => tile !== r.where[0]), new Set(r.where).size], [lands, 2], "the landing");
      assert.equal(r.drawn.behind, lit, "how far the black lifts");
    }
  });

  test(`${name}: the title comes to its end when the player's tasks are cancelled under it`, async () => {
    const end = replays ? titleGone(SCENES[name]) : opens + ticks.closes;
    for (let tick = opens + 1; tick < titleGone(SCENES[name]); tick++) {
      const r = await play(name, { [tick]: cancel }, end + 2);
      assert.deepEqual(runs(r.screen.slice(opens)).slice(0, 2), [[0, TITLE], [end - opens, replays ? BLACK : after]], `cancelled before tick ${tick}`);
      assert.deepEqual(runs(r.text), [[0, null], [opens + ticks.name, title], [opens + ticks.wiped, null]], `cancelled before tick ${tick}`);
    }
  });
}

// ---- Whoever leaves one of these scenes, and what somebody else lays over the screen meanwhile ----------------------------------
/** From `tick` on the player has their minimap, tabs, chat box and camera, and the scene's NPCs are gone; from `free` on, on their feet, they may go. */
function letGo(r, tick, what, free = tick) {
  for (const [name, own] of [["minimap", true], ["pack", true], ["chat", true], ["camera", true], ["figures", 0]]) {
    assert.ok(r[name].slice(tick).every((value) => value === own), `${what}: from tick ${tick} on, ${name} ${JSON.stringify(runs(r[name]))}`);
  }
  assert.ok(r.held.slice(free).every((held, i) => !held || !r.alive[free + i]), `${what}: held ${JSON.stringify(runs(r.held))}`);
}
/**
 * The ways to leave, by what `play` noted: `out` is the first tick on which they have everything back, and `down` the one on which
 * they are on their feet again: until then the death or the teleport holds them. `length`: how many ticks that takes at most.
 */
const FATES = {
  "is taken elsewhere": { leave: elsewhere, length: 1, out: (r, tick) => tick, down: (r, tick) => tick },
  "is struck dead": { leave: strike, length: 14, out: (r) => r.alive.indexOf(false) + 1, down: (r) => r.alive.indexOf(true, r.alive.indexOf(false)) },
  "is teleported": { leave: teleport, length: 6, out: (r) => inVarrock(r) + 1, down: (r) => inVarrock(r) },
};
for (const name of Object.keys(WAYS)) {
  const { opens, asks = 1, screen, after, stays = after } = WAYS[name], every = everyTick(name), end = every.at(-1);
  for (const [fate, { leave, length, out, down }] of Object.entries(FATES)) {
    test(`${name}: a player who ${fate} on any tick of it has their screen, minimap, camera and feet back by the next`, async () => {
      for (const tick of every) {
        const what = `${name}, ${fate} before tick ${tick}`, r = await play(name, { [tick]: leave }, Math.max(end, tick + length) + LIFT_TICKS + 2);
        const gone = Math.max(out(r, tick), asks), up = down(r, tick);
        assert.ok(gone >= tick && up >= tick, `${what}: they leave it`);
        letGo(r, gone, what, Math.max(gone, up));
        screenIsTheirs(r, gone, what);
        if (opens && gone <= opens) assert.ok(!r.screen.includes(TITLE), `${what}: the title doesn't open any more`);
        // The death holds them from there on, a teleport from its cast.
        assert.ok(r.held.slice(fate === "is teleported" ? tick : gone, up).every(Boolean), `${what}: held until then, ${JSON.stringify(runs(r.held))}`);
        if (fate === "is taken elsewhere") assert.deepEqual(at(r), VARROCK, `${what}: it doesn't move them any more`);
        await walks(r, what);
        if (fate !== "is taken elsewhere") continue;
        // The fade of their next scene has come and gone at once: this one brings nothing back.
        const later = await play(name, { [tick]: (run) => { leave(run); run.player.getPacketSender().closeSubInterfaceMount(layOver(run)); } }, end + 2);
        assert.ok(later.screen.slice(tick).every((group) => group === undefined), `${what}, with an open screen: ${JSON.stringify(runs(later.screen))}`);
      }
    });
  }

  test(`${name}: what somebody else lays over the screen on any tick of it, a fade to black too, stays until they close it`, async () => {
    const fates = { stays: { leave: () => {}, length: 3 }, ...FATES }, kinds = Object.keys(fates);
    const ever = await play(name, {}, end + 5);
    for (const tick of every) {
      // Another fade over each of them, and the HUD and another title over one after the other.
      const others = [SANITY_HUD, TITLE].map((group, i) => [kinds[(tick + i) % kinds.length], group]);
      for (const [fate, group] of [...kinds.map((kind) => [kind, BLACK]), ...others]) {
        const what = `${name}, ${group} before tick ${tick} over a player who ${fate}`, { leave, length, out, down } = fates[fate];
        let layer;
        const r = await play(name, { [tick]: (run) => { leave(run); layer = layOver(run, group); } }, Math.max(end, tick + length) + 2);
        const theirs = r.mounts.map((mount) => mount === layer);
        // A respawn closes whatever is there: the death hook of another quest, not the scene.
        assert.ok(theirs.slice(tick, fate === "is struck dead" ? down(r) : undefined).every(Boolean), `${what}: ${JSON.stringify([runs(r.screen), runs(theirs)])}`);
        if (out) letGo(r, Math.max(out(r, tick), asks), what, r.held.length);
        else for (const noted of ["where", "minimap", "held", "pack", "camera"]) assert.deepEqual(r[noted], ever[noted].slice(0, r[noted].length), `${what}: ${noted}, as ever`);
        r.player.getPacketSender().closeSubInterfaceMount(layer);
        await r.ticks(1);
        assert.equal(over(r)?.groupId, out ? undefined : stays, `${what}: once they have closed it`);
      }
    }
  });
}
/** The three that a maintainer found: another fade over a player who is somewhere else by then, and over one who stays. */
for (const [what, name, tick, leave, length] of [
  ["over a player moved off the rowboat before its second tick", ROWBOAT, 2, elsewhere, 12],
  ["over a player moved away from the Duke's gate before its second tick", "the Duke's gate", 2, elsewhere, 30],
  ["before tick 23 over a player who stays on the rowboat", ROWBOAT, 23, () => {}, 36],
]) {
  test(`another fade to black that comes ${what} stays`, async () => {
    let layer;
    const r = await play(name, { [tick]: (run) => { leave(run); layer = layOver(run); } }, length);
    assert.deepEqual(runs(r.mounts.map((mount) => mount === layer)), [[0, false], [tick, true]]);
    assert.ok(r.view.slice(tick).every((seen) => seen === DARK), JSON.stringify(runs(r.view)));
  });
}
test("a title opens over the screen that somebody else has closed their layer on, and not over the layer", async () => {
  for (const [name, { opens, ticks, title }] of Object.entries(SCENES)) {
    for (const [closes, seen] of [[opens, [[0, null], [opens + ticks.name, title], [opens + ticks.wiped, null]]], [opens + 1, [[0, null]]]]) {
      let layer;
      const r = await play(name, { [opens - 1]: (run) => { layer = layOver(run); }, [closes]: ({ player }) => player.getPacketSender().closeSubInterfaceMount(layer) });
      assert.deepEqual(runs(r.text), seen, `${name}, closed before tick ${closes}`);
    }
  }
});

test("whoever takes hold of a player after they have left one of these scenes keeps them, and the minimap", async () => {
  const hold = ({ player }) => { player.getMovementQueue().setBlockMovement(true); player.getPacketSender().sendVarbit(MINIMAP, 2); };
  for (const name of Object.keys(WAYS)) {
    const r = await play(name, { 2: elsewhere, 4: hold }, everyTick(name).at(-1) + 4);
    assert.deepEqual([runs(r.held.slice(3)), runs(r.minimap.slice(3))], [[[0, false], [1, true]], [[0, true], [1, false]]], name);
  }
});
test("the Whisperer's scene plays again for a player who has left it and comes back", async () => {
  const { at: door, start } = WAYS[CATHEDRAL], r = await play(CATHEDRAL, { 5: elsewhere }, 12);
  r.player.moveTo(new r.core.Location(...door, 0));
  await r.ticks(1);
  start(r);
  await r.ticks(3);
  assert.equal(over(r)?.groupId, BLACK);
});
test("the Whisperer's HUD doesn't come up for a player who is elsewhere in the city by then", async () => {
  const inTheCity = ({ player, core }) => player.moveTo(new core.Location(2588, 6435, 0));
  const r = await play(CATHEDRAL, { 30: inTheCity }, 36);
  assert.equal(r.where.at(-1), "2588,6435,0");
  assert.deepEqual(runs(r.screen.slice(26)), [[0, BLACK], [4, undefined]]);
});

// ---- The boat, the prison's door, the rope and the Guardian's ride: the player is held under the black, and a tick longer --------
const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
/** A click on the tile beside the player before `tick`, and the first tick on which they then stand on it (-1: never). */
async function step(name, tick, [dx, dy], length) {
  let to;
  const r = await play(name, { [tick]: ({ sdk, player }) => {
    const l = player.getLocation();
    to = [l.getX() + dx, l.getY() + dy, l.getZ()].join();
    sdk.client.write.walk(l.getX() + dx, l.getY() + dy);
  } }, length);
  return r.where.indexOf(to);
}
for (const name of [...RIDES, "Vardorvis' rocks", "the rowboat to the Leviathan"]) {
  const light = WAYS[name].hidden[1];

  test(`${name}: a click on the light's own tick, ${light}, leads nowhere, and one on the next is a step`, async () => {
    let taken = null;
    for (const side of SIDES) if (!taken && await step(name, light + 1, side, light + 4) === light + 1) taken = side;
    assert.ok(taken, "a click on the tick after the light is a step on that tick");
    assert.equal(await step(name, light, taken, light + 6), -1, "the same click a tick earlier");
  });
}
for (const name of RIDES) {
  const { screen, view, lands, hidden: [from, until], from: open = CLEAR } = WAYS[name];
  const every = Array.from({ length: until + 1 }, (_, i) => i + 1);
  /** The minimap comes back with the light, the player's feet on the tick after it. */
  const map = [[0, true], [from, false], [until, true]], feet = [[0, false], [from, true], [until + 1, false]];

  test(`${name}: the minimap is taken from tick ${from} to ${until} and the player's feet until ${until + 1}, the landing is on ${lands}`, async () => {
    const r = await play(name, {}, until + 6);
    assert.deepEqual([runs(r.screen), runs(r.view)], [screen, view]);
    assert.equal(r.drawn.from, open, "how far the screen was open before the fade");
    if (RETURNS[name]) assert.deepEqual(runs(r.text), [[0, null]], "no title");
    assert.deepEqual([r.where.findIndex((tile) => tile !== r.where[0]), new Set(r.where).size], [lands, 2]);
    assert.deepEqual([runs(r.minimap), runs(r.held)], [map, feet]);
    await walks(r, name);
  });

  test(`${name}: it goes on as ever when the player's tasks are cancelled on any tick of it`, async () => {
    for (const tick of [...every, until + 2]) {
      const what = `${name}, cancelled before tick ${tick}`, r = await play(name, { [tick]: cancel }, until + 6);
      assert.deepEqual([runs(r.screen), runs(r.view)], [screen, view], what);
      assert.deepEqual([runs(r.minimap), runs(r.held)], [map, feet], what);
    }
  });

  test(`${name}: nothing the player clicks on it starts another, moves them or closes it`, async () => {
    const clicks = {
      "the same again": WAYS[name].start,
      "a walk": ({ sdk, player }) => { const l = player.getLocation(); sdk.client.write.walk(l.getX() + 1, l.getY()); },
      "a tablet": breakTablet,
      Escape: ({ sdk }) => sdk.client.write.closeModal(),
    };
    for (const [clicked, action] of Object.entries(clicks)) {
      for (const tick of clicked === "the same again" ? every.slice(0, lands) : [...new Set([1, 2, lands, until - 1, until])]) {
        const what = `${name}, ${clicked} before tick ${tick}`, r = await play(name, { [tick]: action }, until + 6);
        assert.deepEqual([runs(r.screen), runs(r.view)], [screen, view], what);
        assert.deepEqual(runs(r.text), RETURNS[name] ? [[0, null]] : [[0, null], [5, WAYS[name].title], [13, null]], what);
        assert.deepEqual([r.where.findIndex((tile) => tile !== r.where[0]), new Set(r.where).size], [lands, 2], `${what}: ${JSON.stringify(runs(r.where))}`);
        assert.deepEqual([runs(r.minimap), runs(r.held)], [map, feet], what);
        assert.equal(r.sdk.client.read.countInventoryItems(/^Varrock teleport$/), 1, `${what}: the tablet is whole`);
      }
    }
  });
}

test("the ring of visibility comes off with the light at the foot of the rope, and stays on for a player who has left", async () => {
  for (const name of ["the first climb down to Lassar", "a later climb down to Lassar"]) {
    const light = WAYS[name].hidden[1], worn = [];
    const ring = ({ player, core }) => player.getEquipment().getItems()[core.Equipment.RING_SLOT]?.getId() === RING_OF_VISIBILITY;
    const wear = ({ player, core }) => player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(RING_OF_VISIBILITY, 1));
    // `play` runs a step before each tick, which finds what the tick before left.
    const look = Object.fromEntries(Array.from({ length: light + 3 }, (_, i) => [i + 1, (r) => { worn.push(ring(r)); }]));
    await play(name, look, light + 3, wear);
    assert.deepEqual(runs(worn), [[0, true], [light, false]], name); // 1703: the light and the ring on 11944
    const left = await play(name, { [light]: elsewhere }, light + 3, wear);
    assert.ok(ring(left), `${name}: taken elsewhere before the light`);
  }
});

for (const name of OPEN_SCENES) {
  test(`${name}: a teleport tablet takes the player out from under the title, and they walk about with an open screen`, async () => {
    const { opens } = SCENES[name];
    let under = 0;
    for (let tick = 1; tick < titleGone(SCENES[name]); tick++) {
      const what = `broken before tick ${tick}`, r = await play(name, { [tick]: breakTablet }, 36);
      const landed = inVarrock(r);
      if (landed < 0) continue; // the scene's own move came first and the tablet is still whole
      if (r.screen[landed - 1] === TITLE) under++;
      screenIsTheirs(r, landed + 1, what);
      assert.equal(r.sdk.client.read.countInventoryItems(/^Varrock teleport$/), 0, what);
      await walks(r, what);
    }
    assert.ok(under >= 6, `the tablet landed under the title ${under} times`);
  });
}

// ---- The Leviathan's reveal: what a player who leaves it gets back ------------------------------------------------------------
const REVEAL = { enters: 2, ends: 24, lights: 26 };

test("the Leviathan's reveal takes the camera, the minimap and the tabs for its 22 ticks, the minimap for the 2 after them too, and gives them back", async () => {
  const r = await play(ROWBOAT, {}, REVEAL.lights + 6);
  for (const [name, until] of [["minimap", REVEAL.lights], ["pack", REVEAL.ends]]) assert.deepEqual(runs(r[name]), [[0, true], [REVEAL.enters, false], [until, true]], name);
  assert.deepEqual(runs(r.camera), [[0, true], [REVEAL.enters + 1, false], [REVEAL.ends, true]]);
  assert.deepEqual(runs(r.chat), [[0, false], [REVEAL.ends, true]]);
  assert.equal(r.figures.at(-1), 0, "the boss itself lies there instead");
  await walks(r, ROWBOAT);
});

test("the rowboat doesn't take a player whose teleport has begun: the lair is still ahead of them, reveal and all", async () => {
  for (const name of [ROWBOAT, ROWS_BACK]) {
    const r = await play(name, { 1: breakTablet }, 36), landed = inVarrock(r);
    assert.ok(landed > REVEAL.enters && landed < SCENES[ROWBOAT].opens, `${name}: they land on tick ${landed}`);
    assert.ok(!r.screen.includes(TITLE), JSON.stringify(runs(r.screen)));
    assert.ok(r.minimap.every(Boolean) && r.pack.every(Boolean), `${name}: the scene hasn't begun`);
    letGo(r, 1, `${name}, a tablet on tick 1`, landed + 1);
    assert.ok(!r.player.getAttribute(PREFIX + "leviathan-area"), `${name}: they were never in the lair`);
    await walks(r, name);
  }
});

test("the Leviathan's reveal plays to its end when the player's tasks are cancelled in it", async () => {
  for (let tick = 1; tick <= REVEAL.lights; tick++) {
    const what = `cancelled before tick ${tick}`, r = await play(ROWBOAT, { [tick]: cancel }, REVEAL.lights + 6);
    for (const [name, until] of [["minimap", REVEAL.lights], ["pack", REVEAL.ends]]) assert.deepEqual(runs(r[name]), [[0, true], [REVEAL.enters, false], [until, true]], `${what}: ${name}`);
    assert.equal(r.camera.at(-1), true, what);
    await walks(r, what);
  }
});

test("Vardorvis' scene and the Leviathan's hold the player from the landing until the tick after the light, whatever cancels their tasks", async () => {
  for (const name of ["Vardorvis' rocks", ROWBOAT]) {
    const { lands, hidden: [, until] } = SCENES[name];
    assert.equal(until - lands, 2);
    for (const tick of [0, 1, 2, 3].map((later) => lands + later)) {
      const what = `${name}, cancelled before tick ${tick}`, r = await play(name, tick > lands ? { [tick]: cancel } : {}, until + 6);
      assert.deepEqual(runs(r.held.slice(lands)), [[0, true], [until + 1 - lands, false]], what);
      letGo(r, until, what, until + 1);
      await walks(r, what);
    }
  }
});
// ---- The prison's guard, its dusk, other layers, a second player ---------------------------------------------------------------
test("the guard's ambush keeps its own black to its end, however early the player walks into it", async () => {
  const name = "the door of Ghorrock Prison", { opens, ticks } = SCENES[name], struckOn = [];
  for (let start = opens + ticks.lifts + 1; start <= opens + ticks.closes + 2; start++) {
    // The player runs north from the prison's door; five tiles on the guard strikes.
    const r = await play(name, {
      [start]: ({ player, sdk }) => { player.setRunning(true); const l = player.getLocation(); sdk.client.write.walk(l.getX(), l.getY() + 6); },
    }, 44);
    const seen = `from tick ${start}: ${JSON.stringify(runs(r.screen))}`, struck = r.screen.indexOf(BLACK, opens);
    assert.equal(r.player.getAttribute(PREFIX + "sucellus-cell-entered"), true, `${seen}: they wake in the cell`);
    struckOn.push(struck - opens);
    // 2 ticks of flash, 9 of black, and the lift over 80 client cycles.
    assert.deepEqual(runs(r.screen.slice(struck)), [[0, BLACK], [14, DUSK]], seen);
    assert.equal(r.screen.slice(opens, struck).indexOf(TITLE, ticks.closes), -1, seen);
  }
  assert.equal(struckOn[0], ticks.closes + 2, `the earliest, after a click on the first tick that takes one: ${struckOn}`);
});

test("the prison's dusk lies over it on every tick between two fades, up to the stairs to the asylum, and stays behind with it", async (t) => {
  const { player, sdk, core, ticks } = await scenario(t, { at: [2927, 10353], quests: { all: "complete", [QUEST]: CHAPTERS_STAGE } });
  player.setPlayerBot(false);
  const sender = player.getPacketSender(), over = () => sender.getSubInterfaceAt(OVERLAY)?.groupId, seen = [];
  const watch = async (length) => { seen.length = 0; for (let tick = 0; tick < length; tick++) { await ticks(1); seen.push(over()); } };
  for (const [key, value] of Object.entries({ ...PAST_THE_CELL, "sucellus-prison-progress": 58, "sucellus-prison-complete": true })) player.setAttribute(PREFIX + key, value);
  login(player);
  await ticks(2);
  assert.equal(over(), DUSK, "a login in the prison");
  player.moveTo(new core.Location(2927, 10353, 0));
  await ticks(2);
  assert.equal(over(), undefined, "none outside the prison's door");
  click({ sdk }, [2926, 10354], "Enter");
  await ticks(24);
  assert.equal(over(), DUSK);
  const tile = (...at) => player.getAttribute(PREFIX + "sucellus-area").tile(...at);
  player.moveTo(tile(101, 103, 2)); // 2973,6439
  await watch(3);
  assert.deepEqual(runs(seen), [[0, DUSK]], "one layer, wherever they are in it");
  const mounted = sender.getSubInterfaceAt(OVERLAY);
  await ticks(3);
  assert.equal(sender.getSubInterfaceAt(OVERLAY), mounted, "it isn't sent again");
  const stairs = tile(101, 104, 2); // 2973,6440
  click({ sdk }, [stairs.getX(), stairs.getY()], "Climb");
  await watch(16);
  const climbed = seen.indexOf(BLACK);
  assert.deepEqual(runs(seen.slice(climbed)), [[0, BLACK], [7, undefined]], "1703, 10228 to 10235");
  assert.ok(player.getLocation().equals(tile(167, 81, 0)), "3039,6417");
  player.moveTo(tile(101, 103, 2));
  await watch(2);
  assert.equal(seen.at(-1), DUSK, "back in the prison");
  elsewhere({ player, core });
  await watch(3);
  assert.equal(seen.at(-1), undefined, "Varrock has none");
});

test("a title is only on the screen of the player it is for", async (t) => {
  for (const [name, { at: [x, y], screen }] of Object.entries(WAYS)) {
    if (["the Duke's gate", ROWBOAT, ROWS_BACK].includes(name)) continue; // nobody else gets into those two copies
    const other = await scenario(t, { at: [x, y] }), overlays = new Set(), feet = other.player.getLocation().clone();
    const look = () => overlays.add(other.player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId);
    await play(name, Object.fromEntries(Array.from({ length: 34 }, (_, i) => [i + 1, look])), screen.at(-1)[0] + 3);
    assert.deepEqual([...overlays], [undefined], name);
    assert.ok(other.player.getLocation().equals(feet), `${name}: they stand where they stood`);
    await walks(other, name);
    other.player.moveTo(new other.core.Location(...VARROCK));
  }
});

test("Vardorvis can be attacked from the tick after the light on, and not before", async () => {
  const name = "Vardorvis' rocks", light = SCENES[name].hidden[1];
  const attack = ({ sdk }) => sdk.client.write.interactNpc(sdk.client.read.getNearbyNpcs({ radius: 20 }).find((npc) => npc.id === QUEST_VARDORVIS).index, "Attack");
  for (const [tick, taken] of [[light - 1, false], [light, false], [light + 1, true]]) {
    let target;
    await play(name, { [tick]: attack, [light + 2]: ({ player }) => { target = player.getCombat().getTarget()?.getId(); } }, light + 2);
    assert.equal(target, taken ? QUEST_VARDORVIS : undefined, `clicked before tick ${tick}`);
  }
});

/** The player's save, and the player it makes at their next login. */
function save(player) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence(), saved = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  return async (name) => {
    const back = await visit({ at: WAYS[name].at });
    codec.hydratePlayerSave(JSON.parse(saved, codec.reviver.bind(codec))).applyToPlayer(back.player);
    login(back.player);
    await back.ticks(40); // the cathedral's scene plays again for a player who comes back in it
    return back;
  };
}
const LEAVES = {
  "logs out": ({ player }) => player.requestLogout(),
  "loses the connection": ({ player, core }) => { player.setDisconnectSource("socket_close"); core.World.getRemovePlayerQueue().push(player); },
  // Server.gracefulShutdown: the plugins' own stop, then the saves; nobody is logged out first.
  "has their server stop": ({ player, core }) => { PluginManager.emitServerShutdown({ timestamp: Date.now() }); core.World.getRemovePlayerQueue().push(player); },
};
test("a player who leaves the world on one of the ways in is not landed", async () => {
  for (const name of RIDES) {
    for (const [how, leave] of Object.entries(LEAVES)) {
      const r = await play(name, { 2: leave }), from = at(r);
      assert.equal(r.player.isRegistered(), false, name);
      await r.ticks(WAYS[name].hidden[1]);
      assert.deepEqual(at(r), from, `${name}: a player who ${how}`);
    }
  }
});
for (const [how, leave] of Object.entries(LEAVES)) {
  test(`a player who ${how} in one of these scenes comes back to an open screen, and walks`, async () => {
    for (const name of Object.keys(WAYS)) {
      const { opens, ticks, lands, hidden } = WAYS[name], every = everyTick(name);
      const when = [ROWBOAT, ROWS_BACK].includes(name) || (name === CATHEDRAL && how === "logs out") ? every
        : RIDES.includes(name) ? [1, 2, hidden[1] - 2, hidden[1] - 1, hidden[1], hidden[1] + 1]
        : how === "has their server stop" ? every.filter((_, i) => i % 3 === 0 || i === every.length - 1) : [opens + ticks.name, opens + ticks.wiped, ...(lands ? [lands + 1, lands + 2, lands + 3] : [])];
      for (const tick of when) {
        const what = `${name}, before tick ${tick}`;
        let back;
        const r = await play(name, { [tick]: (run) => { back = save(run.player); leave(run); } }, tick + 4);
        // One whom the Scar's creatures have hit already stays in the world until that fight lets them go.
        for (let i = 0; i < 110 && r.player.isRegistered(); i++) await r.ticks(1);
        assert.equal(r.player.isRegistered(), false, what);
        assert.equal(figures(r, name), 0, `${what}: the scene's NPCs go with them`);
        const again = await back(name);
        const over = again.player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId;
        assert.ok(![BLACK, TITLE].includes(over), `${what}: ${over} is over the screen`);
        assert.equal(again.sdk.client.read.getVarbit(MINIMAP), 0, `${what}: the minimap`);
        assert.equal(again.sdk.client.read.getDialog(), null, `${what}: the chat box`);
        await walks(again, what);
      }
    }
  });
}
