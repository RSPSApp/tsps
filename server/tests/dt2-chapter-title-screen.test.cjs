// Run after `yarn build`: node --test tests/dt2-chapter-title-screen.test.cjs
// Desert Treasure II: a chapter's title covers the screen in black for 13 ticks, and that belongs to the scene the player is in.
// Whoever teleports out, is taken elsewhere or dies meanwhile has their screen back at once; who stays sees all of it, tick by
// tick; and what takes the overlay in the meantime keeps it. The players' own clicks through the client's packets, every
// plugin loaded; supplied are the accounts, the quest stage, what they carry and where they stand.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const BLACK = 174, TITLE = 837, SANITY_HUD = 834; // fade_overlay, the title with its own black, the Whisperer's HUD
const OVERLAY = (161 << 16) | 1, TITLE_TEXT = (TITLE << 16) | 12, WIPE = 7059;
const TITLE_TICKS = 13, TEXT_TICKS = 8, LIFT_TICKS = 3;
const VARROCK = [3213, 3424, 0];

const PRISON = { "sucellus-captain-accepted": true };
const PAST_THE_CELL = { ...PRISON, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true };
const click = (s, [x, y], option) => {
  const loc = s.sdk.client.read.getNearbyLocs({ radius: 3 }).find((l) => l.x === x && l.y === y && l.options.some((o) => o?.toLowerCase() === option.toLowerCase()));
  assert.ok(loc, `${option} at ${x},${y}`);
  s.sdk.client.write.interactLoc(x, y, loc.id, option);
};
const areaTile = (s, key, tile) => s.player.getAttribute(PREFIX + key).tile(...tile);
const stand = (s, location) => s.player.moveTo(location);

/**
 * The scenes with a title: `opens` is its tick, counted from the scene's fade to black (0); `screen` is all that is over the
 * screen, by the tick it changes. `held`: the player's own clicks lead to nothing meanwhile. `fades`: the scene's own later fades
 * still come for a player who has left it.
 */
const SCENES = {
  "the first boat to the Stranglewood": {
    title: "The Stranglewood", opens: 3, screen: [[0, BLACK], [3, TITLE], [16, undefined]],
    at: [1227, 3468], progress: { "vardorvis-progress": 5 }, start: (s) => click(s, [1227, 3469], "Travel"),
  },
  "the door of Ghorrock Prison": {
    title: "Ghorrock Prison", opens: 3, screen: [[0, BLACK], [3, TITLE], [16, undefined]],
    at: [2927, 10353], progress: PRISON, start: (s) => click(s, [2926, 10354], "Enter"),
  },
  "the same door with the cell behind them": {
    title: "Ghorrock Prison", opens: 3, screen: [[0, BLACK], [3, TITLE], [16, undefined]],
    at: [2927, 10353], progress: PAST_THE_CELL,
    ready: (s) => stand(s, new s.core.Location(2927, 10353, 0)), start: (s) => click(s, [2926, 10354], "Enter"),
  },
  "the Duke's gate": {
    title: "Duke Sucellus", opens: 2, screen: [[0, BLACK], [2, TITLE], [15, undefined], [22, BLACK], [24, undefined]],
    at: [2927, 10353], progress: { ...PAST_THE_CELL, "sucellus-prison-complete": true, "sucellus-prison-gear-returned": true },
    ready: (s) => stand(s, areaTile(s, "sucellus-area", [167, 96, 0])),
    start: (s) => { const gate = areaTile(s, "sucellus-area", [167, 97, 0]); click(s, [gate.getX(), gate.getY()], "Open"); },
  },
  "the first climb down to Lassar": {
    title: "Lassar Undercity", opens: 3, screen: [[0, BLACK], [3, TITLE], [16, BLACK], [18, undefined]], held: true,
    at: [2922, 5826], progress: { lassar: { rope: true, ropeTied: true, entered: false } }, start: (s) => click(s, [2922, 5827], "Climb-rope"),
  },
  "the Whisperer's cathedral": {
    title: "The Whisperer", opens: 10, screen: [[0, BLACK], [10, TITLE], [23, undefined], [25, BLACK], [30, undefined], [31, SANITY_HUD]], held: true, fades: true,
    at: [2655, 6385], progress: { lassar: { rope: true, ropeTied: true, entered: true, inShadow: false, cameTo: true, cathedralTentacles: true } },
    start: (s) => s.sdk.client.write.walk(2655, 6384),
  },
  "the rowboat to the Leviathan": {
    title: "The Leviathan", opens: 6, screen: [[0, BLACK], [6, TITLE], [19, undefined], [22, BLACK], [27, undefined]], held: true, fades: true,
    at: [3610, 9473],
    progress: { "scar-demons-defeated": true, "scar-boat-tried": true, "scar-boat3-burned": true, "scar-persten-room3-talked": true, "scar-leviathan-ready": true },
    ready: (s) => stand(s, areaTile(s, "scar-area", [64, 35, 0])),
    start: (s) => { const boat = areaTile(s, "scar-area", [65, 35, 0]); click(s, [boat.getX(), boat.getY()], "Travel"); },
  },
};
/** The scenes whose player may click under the black, a tablet too. */
const OPEN_SCENES = Object.keys(SCENES).filter((name) => !SCENES[name].held);

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

const login = (player) => PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
const at = ({ player }) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** The changes of a value over the ticks: [[0, first], [tick, next], ...]. */
const runs = (values) => values.reduce((list, value, tick) => { if (tick === 0 || value !== values[tick - 1]) list.push([tick, value]); return list; }, []);

/** Starts a scene and runs it for `length` ticks from its fade (tick 0); `midway` maps a tick to what comes before it. */
async function play(t, name, midway = {}, length = SCENES[name].opens + TITLE_TICKS + 4) {
  const scene = SCENES[name];
  const s = await scenario(t, { at: scene.at, skills: { hitpoints: 99 }, quests: { all: "complete", [QUEST]: CHAPTERS_STAGE }, inventory: ["Varrock teleport"] });
  s.player.setPlayerBot(false); // a turn on every tick, as a client's player has
  for (const [key, value] of Object.entries(scene.progress)) s.player.setAttribute(PREFIX + key, value);
  login(s.player);
  await s.ticks(2);
  scene.ready?.(s);
  await s.ticks(2);
  const sender = s.player.getPacketSender();
  const overlay = () => sender.getSubInterfaceAt(OVERLAY)?.groupId;
  let text = null;
  const sendString = sender.sendString.bind(sender), sendClientScript = sender.sendClientScript.bind(sender);
  t.mock.method(sender, "sendString", (line, uid, ...rest) => { if (uid === TITLE_TEXT) text = line; return sendString(line, uid, ...rest); });
  t.mock.method(sender, "sendClientScript", (id, ...args) => { if (id === WIPE && args[3] === TITLE_TEXT) text = null; return sendClientScript(id, ...args); });
  assert.equal(overlay(), undefined, `${name}: nothing is over the screen before it`);
  scene.start(s);
  for (let tick = 0; tick < 12 && !overlay(); tick++) await s.ticks(1);
  assert.equal(overlay(), BLACK, `${name}: the scene starts`);
  const r = { ...s, screen: [], text: [], where: [], alive: [] };
  const look = () => {
    r.screen.push(overlay());
    r.text.push(overlay() === TITLE ? text : null);
    r.where.push(at(s).join());
    r.alive.push(s.player.getHitpoints() > 0);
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
const strike = ({ player, core }) => player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(200, core.HitMask.RED)]);
const cancel = ({ player, core }) => core.TaskManager.cancelTasks(player);
/** The ticks on which the title can be up, and one before it. */
const titleTicks = (name) => Array.from({ length: TITLE_TICKS + 1 }, (_, i) => SCENES[name].opens - 1 + i).filter((tick) => tick > 0);

/** From `tick` on there is no title over the screen; what black there still is clears, and doesn't come back. */
function screenIsTheirs(r, name, tick, what) {
  const left = r.screen.slice(tick), seen = `${what}: ${JSON.stringify(runs(r.screen))}`;
  assert.ok(!left.includes(TITLE), `${seen}: no title from tick ${tick} on`);
  assert.equal(left.at(-1), undefined, `${seen}: nothing stays over the screen`);
  if (!SCENES[name].fades) assert.ok(!left.includes(BLACK, left.indexOf(undefined)), `${seen}: it doesn't turn black again`);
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

for (const [name, { title, opens, screen, fades }] of Object.entries(SCENES)) {
  test(`${name}: a player who stays sees "${title}" for ${TEXT_TICKS} ticks and its black for ${TITLE_TICKS}`, async (t) => {
    const r = await play(t, name, {}, screen.at(-1)[0] + 3);
    assert.deepEqual(runs(r.screen), screen);
    assert.deepEqual(runs(r.text), [[0, null], [opens, title], [opens + TEXT_TICKS, null]]);
  });

  test(`${name}: the title closes at once for a player taken elsewhere, and never opens for one who had left`, async (t) => {
    for (const tick of titleTicks(name)) {
      const what = `taken before tick ${tick}`, r = await play(t, name, { [tick]: elsewhere }, 34);
      assert.deepEqual(at(r), VARROCK, what);
      screenIsTheirs(r, name, tick, what);
      if (tick >= opens) continue;
      assert.ok(!r.screen.includes(TITLE), `${what}: the title doesn't open`);
      if (!fades) assert.ok(r.screen.slice(opens + LIFT_TICKS).every((group) => !group), `${what}: the black lifts instead: ${JSON.stringify(runs(r.screen))}`);
    }
  });

  test(`${name}: the title closes for a player who dies under it, before they are back on their feet`, async (t) => {
    for (const tick of titleTicks(name)) {
      // Long enough for the cathedral: its scene begins once more for a player who lies dead in it.
      const what = `struck before tick ${tick}`, r = await play(t, name, { [tick]: strike }, 62);
      const dead = r.alive.indexOf(false);
      assert.ok(dead >= tick, what);
      screenIsTheirs(r, name, dead + 1, what);
      assert.ok(r.alive.at(-1), `${what}: they have respawned`);
    }
  });

  test(`${name}: the title closes on its own tick when the player's tasks are cancelled under it`, async (t) => {
    for (let tick = opens + 1; tick < opens + TITLE_TICKS; tick++) {
      const r = await play(t, name, { [tick]: cancel });
      assert.deepEqual(runs(r.screen.slice(opens)).slice(0, 2), [[0, TITLE], [TITLE_TICKS, undefined]], `cancelled before tick ${tick}`);
    }
  });
}

for (const name of OPEN_SCENES) {
  test(`${name}: a teleport tablet takes the player out from under the title, and they walk about with an open screen`, async (t) => {
    const { opens } = SCENES[name];
    let under = 0;
    for (let tick = 1; tick < opens + TITLE_TICKS; tick++) {
      const what = `broken before tick ${tick}`, r = await play(t, name, { [tick]: breakTablet }, 32);
      const landed = inVarrock(r);
      if (landed < 0) continue; // the scene's own move came first and the tablet is still whole
      if (r.screen[landed - 1] === TITLE) under++;
      screenIsTheirs(r, name, landed + 1, what);
      assert.equal(r.sdk.client.read.countInventoryItems(/^Varrock teleport$/), 0, what);
      await walks(r, what);
    }
    assert.ok(under >= 6, `the tablet landed under the title ${under} times`);
  });
}

test("the rowboat to the Leviathan: a tablet broken as the boat leaves lands before the title, which doesn't open in Varrock", async (t) => {
  const name = "the rowboat to the Leviathan", r = await play(t, name, { 1: breakTablet }, 34), landed = inVarrock(r);
  assert.ok(landed > 0 && landed < SCENES[name].opens, `they land on tick ${landed}`);
  assert.ok(!r.screen.includes(TITLE), JSON.stringify(runs(r.screen)));
  assert.equal(r.screen.at(-1), undefined);
  await walks(r, name);
});

test("the guard's ambush under the title keeps the screen black until its own end", async (t) => {
  // The player walks north from the prison's door under the title; five tiles on the guard strikes.
  const r = await play(t, "the door of Ghorrock Prison", {
    5: ({ player, sdk }) => { const l = player.getLocation(); sdk.client.write.walk(l.getX(), l.getY() + 6); },
  }, 34);
  assert.equal(r.player.getAttribute(PREFIX + "sucellus-cell-entered"), true, "they wake in the cell");
  const struck = r.screen.indexOf(BLACK, SCENES["the door of Ghorrock Prison"].opens);
  assert.ok(struck > 0 && struck < 3 + TITLE_TICKS, `the blow comes under the title: ${JSON.stringify(runs(r.screen))}`);
  // 2 ticks of flash, 9 of black, and the lift over 80 client cycles.
  assert.deepEqual(runs(r.screen).slice(1), [[3, TITLE], [struck, BLACK], [struck + 14, undefined]]);
});

test("a second click on the boat under the title doesn't bring the title back in the Stranglewood", async (t) => {
  const name = "the first boat to the Stranglewood", { opens, start } = SCENES[name], landing = opens + TITLE_TICKS;
  for (let tick = 1; tick < landing; tick++) {
    const what = `clicked again before tick ${tick}`, r = await play(t, name, { [tick]: start }, 40);
    const landed = r.where.findIndex((tile) => tile !== r.where[0]);
    assert.equal(landed, landing, `${what}: the first trip lands on its own tick`);
    assert.equal(new Set(r.where).size, 2, `${what}: they are brought over once`);
    screenIsTheirs(r, name, landed, what);
  }
});

/** The player's save, and the player it makes at their next login. */
function save(player) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence(), saved = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  return async (t, name) => {
    const back = await scenario(t, { at: SCENES[name].at });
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
for (const [how, leave] of Object.entries(LEAVES)) {
  test(`a player who ${how} under a title comes back to an open screen, and walks`, async (t) => {
    for (const name of Object.keys(SCENES)) {
      const { opens } = SCENES[name];
      for (const tick of how === "has their server stop" ? titleTicks(name) : [opens + 1, opens + TEXT_TICKS + 1]) {
        const what = `${name}, before tick ${tick}`;
        let back;
        const r = await play(t, name, { [tick]: (run) => { back = save(run.player); leave(run); } });
        assert.equal(r.player.isRegistered(), false, what);
        const again = await back(t, name);
        const over = again.player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId;
        assert.ok(![BLACK, TITLE].includes(over), `${what}: ${over} is over the screen`);
        await walks(again, what);
      }
    }
  });
}
