// From server/: node --test tests/underground-pass-maze.test.cjs (after yarn build).
//
// Underground Pass below the well (stages 4-5) against the user's capture "Underground Pass" (rev 243.1):
// what the player sees at the crate, pipes, gates, mud, ledge, bridges, the unicorn room, the paladins'
// badges, the blood well and the temple doors. Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, ITEM, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const { TEXT, chartChance } = require("../plugins/quests/undergroundpass/Maze.UndergroundPass");

let core;
const upass = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "underground_pass");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2393, 9650], [2374, 9640], [2397, 9605], [2372, 9605], [2373, 9718], [2371, 9666], [2173, 4725], [2404, 9620], [2380, 9619]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage = STAGE.WELL, items = [], at, bits = 0 } = {}) {
  const f = H.actor(t, { items, at });
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push(id); return effect(id, ...rest); };
  upass().setStage(f.player, stage);
  f.player.setAttribute(BITS_ATTRIBUTE, bits);
  return f;
}
const bitOn = (f, bit) => ((Number(f.player.getAttribute(BITS_ATTRIBUTE)) >>> bit) & 1) === 1;
const texts = (f) => f.messages.map((entry) => entry.text);
const count = (f, id) => f.player.getInventory().getAmount(id);
const sounds = (f) => f.sounds;
/** Message boxes shown, held ones (no continue) included: messagebox (229) text writes. */
const boxes = (f) => H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((229 << 16) | 3)).map((call) => call.args[0]);
function settle(f, limit = 20) { H.ticks(f, limit); }

test("the crate gives two salmon and two meat pies once (t2415; Wiki: Crate)", async (t) => {
  const f = player(t, { at: [2417, 9657, 0] });
  await H.objectOption(f, 3360, [2417, 9658]);
  settle(f, 3);
  assert.equal(H.shown(f)?.text, TEXT.CRATE_FOOD);
  assert.equal(count(f, ITEM.SALMON), 2);
  assert.equal(count(f, ITEM.MEAT_PIE), 2);
  assert.ok(bitOn(f, BIT.CRATE_FOOD));
  await H.finishChat(f);
  await H.objectOption(f, 3360, [2417, 9658]);
  settle(f, 3);
  assert.ok(texts(f).includes(TEXT.CRATE_EMPTY));
  assert.equal(count(f, ITEM.SALMON), 2);
});

test("a full pack leaves the crate's food (Wiki transcript)", async (t) => {
  const f = player(t, { at: [2417, 9657, 0], items: Array.from({ length: 26 }, () => 1925) });
  await H.objectOption(f, 3360, [2417, 9658]);
  settle(f, 3);
  assert.equal(H.shown(f)?.text, TEXT.CRATE_FULL);
  assert.equal(count(f, ITEM.SALMON), 0);
  assert.equal(bitOn(f, BIT.CRATE_FOOD), false);
});

test("the grilled pipes are blocked (t2436)", async (t) => {
  const f = player(t, { at: [2418, 9648, 0] });
  await H.objectOption(f, 35942, [2419, 9648]);
  settle(f, 3);
  assert.equal(H.shown(f)?.text, TEXT.PIPE_BLOCKED);
});

test("the pipe into the unicorn room: squeeze, line, 3 Agility XP; after the boulder it opens on the second room (t3176)", async (t) => {
  const f = player(t, { at: [2419, 9605, 0] });
  await H.objectOption(f, 3237, [2417, 9605]);
  settle(f, 12);
  assert.deepEqual(H.xy(f.player.getLocation()), [2412, 9605, 0]);
  assert.ok(texts(f).includes(TEXT.CRAWL));
  assert.ok(f.animations.some((a) => a.id === 749));
  assert.deepEqual(f.xp.filter((x) => /agility/i.test(String(x.skill))).map((x) => x.amount), [3]);
  assert.ok(sounds(f).includes(2489), "squeeze_in");

  const g = player(t, { stage: STAGE.BOULDER, at: [2419, 9605, 0] });
  await H.objectOption(g, 3237, [2417, 9605]);
  settle(g, 12);
  assert.deepEqual(H.xy(g.player.getLocation()), [2387, 9605, 0]);
});

test("a cell gate's lock: line, 3 Thieving XP, open gate drawn across and the step through (t2489)", async (t) => {
  t.mock.method(Math, "random", () => 0); // the pick works (Wiki: Thieving chart 128-400)
  const f = player(t, { at: [2393, 9656, 0] });
  await H.objectOption(f, 3266, [2393, 9656]);
  settle(f, 1);
  assert.ok(texts(f).includes(TEXT.PICKLOCK));
  settle(f, 5);
  assert.deepEqual(H.xy(f.player.getLocation()), [2393, 9657, 0]);
  assert.deepEqual(f.xp.filter((x) => /thiev/i.test(String(x.skill))).map((x) => x.amount), [3]);
  const added = H.callsNamed(f, "sendObject").map((call) => call.args[0]?.getId?.());
  assert.ok(added.includes(3269) && added.includes(38848), `open gate and invisible wall, got ${added}`);
  assert.ok(sounds(f).includes(1631) && sounds(f).includes(62), "lockeddoor and door_open");
});

test("the spade on the loose mud digs into the cave (t2781)", async (t) => {
  const f = player(t, { at: [2393, 9651, 0], items: [ITEM.SPADE] });
  await H.useOnObject(f, ITEM.SPADE, 3216, [2393, 9650]);
  settle(f, 6);
  assert.ok(f.animations.some((a) => a.id === 830));
  assert.ok(texts(f).includes(TEXT.MUD));
  assert.deepEqual(H.xy(f.player.getLocation()), [2392, 9646, 0]);
});

test("the ledge: made it (t2914) and fell into the rat pit for 5 (t2860)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = player(t, { at: [2375, 9644, 0] });
  await H.objectOption(f, 3238, [2374, 9644]);
  settle(f, 12);
  assert.deepEqual(texts(f).filter((m) => m.startsWith("You put") || m.startsWith("...")), [TEXT.LEDGE_START, TEXT.LEDGE_MADE]);
  assert.deepEqual(H.xy(f.player.getLocation()), [2374, 9638, 0]);
  assert.ok(f.animations.some((a) => a.id === 752) && f.animations.some((a) => a.id === 758));

  t.mock.method(Math, "random", () => 0.999);
  const g = player(t, { at: [2375, 9644, 0] });
  const hp = g.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
  await H.objectOption(g, 3238, [2374, 9644]);
  settle(g, 8);
  assert.ok(texts(g).includes(TEXT.LEDGE_FALL));
  assert.deepEqual(H.xy(g.player.getLocation()), [2373, 9642, 0]);
  assert.equal(g.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS), hp - 5);
});

test("a stone bridge: both lines and two steps across (t2994)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = player(t, { at: [2393, 9627, 0] });
  await H.objectOption(f, 3276, [2392, 9627]);
  settle(f, 5);
  assert.deepEqual(texts(f).filter((m) => m.includes("bridge") || m.includes("make it")), [TEXT.BRIDGE_START, TEXT.BRIDGE_MADE]);
  assert.deepEqual(H.xy(f.player.getLocation()), [2391, 9627, 0]);
});

test("a stone bridge failed: the slide off its side, a step down, and 5 damage three ticks on (rsprox.com bc569379 t3575-3581)", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  // The pit is south of five bridges and north of two, whichever way the player crosses (the map).
  for (const [from, bridge, pit] of [[[2379, 9634], [2380, 9634], -1], [[2381, 9634], [2380, 9634], -1], [[2407, 9632], [2406, 9632], 1]]) {
    const f = player(t, { at: [...from, 0] });
    const max = f.player.getHitpoints(), forced = [];
    const force = f.player.setForceMovement.bind(f.player);
    f.player.setForceMovement = (move) => { if (move) forced.push({ tick: f.tick, move }); return force(move); };
    const where = () => H.xy(f.player.getLocation()).slice(0, 2);
    await H.objectOption(f, 3276, bridge);
    for (let i = 0; i < 6 && !texts(f).includes(TEXT.BRIDGE_START); i++) H.tick(f);
    const start = f.tick;
    assert.deepEqual(where(), bridge);
    H.tick(f);
    assert.equal(texts(f).at(-1), TEXT.BRIDGE_FALL);
    assert.deepEqual(where(), bridge);
    assert.ok(f.animations.some((entry) => entry.id === 764));
    assert.ok(sounds(f).includes(2493));
    H.tick(f);
    assert.deepEqual(where(), [bridge[0], bridge[1] + pit]);
    assert.equal(forced.at(-1)?.tick, start + 2);
    H.tick(f);
    assert.deepEqual(where(), [bridge[0], bridge[1] + 2 * pit]);
    assert.ok(sounds(f).includes(2455));
    H.ticks(f, 2);
    assert.equal(f.player.getHitpoints(), max, "not hurt yet");
    H.ticks(f, 2);
    assert.equal(f.player.getHitpoints(), max - 5);
    assert.ok(sounds(f).some((id) => id >= 518 && id <= 521));
    assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
    assert.ok(!texts(f).includes(TEXT.BRIDGE_MADE));
  }
});

test("a stone bridge failed, left half-way by a teleport or a death: no slide, no step, no later hit", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  for (const [way, leave] of [["moved", (f) => f.player.moveTo(new core.Location(2393, 9650, 0))], ["dead", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }]]) {
    const f = player(t, { at: [2379, 9634, 0] });
    await H.objectOption(f, 3276, [2380, 9634]);
    for (let i = 0; i < 6 && !texts(f).includes(TEXT.BRIDGE_FALL); i++) H.tick(f);
    assert.ok(texts(f).includes(TEXT.BRIDGE_FALL));
    leave(f);
    const at = H.xy(f.player.getLocation()), hp = f.player.getHitpoints();
    H.ticks(f, 2);
    assert.deepEqual(H.xy(f.player.getLocation()), at, way);
    H.ticks(f, 4);
    if (way === "moved") {
      assert.equal(f.player.getHitpoints(), hp);
      assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
    }
  }
});

test("the ledge's fall is heard as the player's own hurt sound, not one sound every time (8085242c t4850-4851)", async (t) => {
  const heard = new Set();
  for (const pick of [0, 0.999]) {
    const f = player(t, { at: [2375, 9644, 0] });
    // The roll fails; what is drawn once the player is falling picks the sound.
    const random = t.mock.method(Math, "random", () => (texts(f).includes(TEXT.LEDGE_FALL) ? pick : 0.999));
    await H.objectOption(f, 3238, [2374, 9644]);
    settle(f, 8);
    random.mock.restore();
    const hurt = sounds(f).filter((id) => id >= 518 && id <= 521);
    assert.equal(hurt.length, 1);
    heard.add(hurt[0]);
  }
  assert.equal(heard.size, 2);
});

test("the cage's railing, once (t3239; Wiki transcript)", async (t) => {
  const f = player(t, { at: [2397, 9604, 0] });
  await H.objectOption(f, 3267, [2397, 9605], 2);
  settle(f, 3);
  assert.equal(H.shown(f)?.text, TEXT.RAILING);
  assert.equal(count(f, ITEM.RAILING), 1);
  await H.finishChat(f);
  await H.objectOption(f, 3267, [2397, 9605], 2);
  settle(f, 3);
  assert.ok(texts(f).includes(TEXT.CAGE_EMPTY));
  assert.equal(count(f, ITEM.RAILING), 1);
});

test("the boulder: without the railing the player's line; with it stage 5 and the room's second copy (t3272)", async (t) => {
  const f = player(t, { at: [2397, 9594, 0] });
  const boulder = H.spawn(f, 4543, [2396, 9595, 0]);
  await H.talk(f, boulder);
  assert.equal(H.shown(f)?.text, TEXT.BOULDER_HANDS);
  await H.finishChat(f);

  const g = player(t, { at: [2397, 9594, 0], items: [ITEM.RAILING] });
  const rock = H.spawn(g, 4543, [2396, 9595, 0]);
  await g.connection.dispatch([{ type: "npc_option", index: rock.getIndex(), clickType: 1 }]);
  settle(g, 3);
  assert.ok(boxes(g).includes(TEXT.BOULDER_LEVER));
  settle(g, 10);
  assert.equal(upass().getStage(g.player), STAGE.BOULDER);
  assert.equal(g.player.getLocation().getX(), 2397 - 25);
  assert.equal(H.shown(g)?.text, TEXT.BOULDER_CRASH);
  assert.ok(sounds(g).includes(1678) && sounds(g).includes(1093), "rumbling and smash_machine");
  assert.deepEqual(H.xy(rock.getLocation()), [2396, 9595, 0], "the world's boulder is back for everyone else");
});

test("the smashed cage's horn (t3297)", async (t) => {
  const f = player(t, { stage: STAGE.BOULDER, at: [2370, 9602, 0] });
  await H.objectOption(f, 3308, [2371, 9603]);
  settle(f, 3);
  assert.equal(H.shown(f)?.text, TEXT.HORN);
  assert.equal(count(f, ITEM.UNICORN_HORN), 1);
});

test("the unicorn room's tunnel to the paladins (t3317)", async (t) => {
  const f = player(t, { stage: STAGE.BOULDER, at: [2375, 9610, 0] });
  await H.objectOption(f, 3219, [2375, 9611]);
  settle(f, 1);
  assert.ok(boxes(f).includes(TEXT.TUNNEL));
  settle(f, 5);
  assert.deepEqual(H.xy(f.player.getLocation()), [2371, 9666, 0]);
  assert.ok(f.animations.some((a) => a.id === 2796));
});

test("a paladin's first kill drops only his badge; with it held, his table without one (Wiki: Sir Jerro)", (t) => {
  const f = player(t, { stage: STAGE.BOULDER, at: [2422, 9720, 0] });
  const drops = [{ itemId: 526, amount: 1 }, { itemId: 1488, amount: 1 }];
  H.PM.createApi("UndergroundPassMazeTest").emitCustomEvent("npc-drops:roll", { player: f.player, npcId: 9210, drops });
  assert.deepEqual(drops.map((d) => d.itemId), [1488]);

  f.player.getInventory().add(new core.Item(1488, 1));
  const again = [];
  H.PM.createApi("UndergroundPassMazeTest").emitCustomEvent("npc-drops:roll", { player: f.player, npcId: 9210, drops: again });
  assert.ok(again.some((d) => d.itemId === 526), "bones");
  assert.ok(!again.some((d) => d.itemId === 1488), "no second badge");
});

test("the blood well: the verse, the four offerings and the skull's click; then the doors open into the lair (t3793-3863)", async (t) => {
  const f = player(t, { stage: STAGE.BOULDER, at: [2372, 9718, 0], items: [ITEM.UNICORN_HORN, ...ITEM.BADGES] });
  await H.objectOption(f, 3305, [2373, 9718]);
  settle(f, 2);
  assert.ok(bitOn(f, BIT.READ_WELL));
  const verse = H.callsNamed(f, "sendString").filter((call) => (call.args[1] >>> 16) === 221).map((call) => call.args[0]);
  assert.equal(verse[2], "While I sense the soft beating of a");
  assert.equal(verse.length, 12);

  await H.objectOption(f, 3221, [2368, 9719]);
  settle(f, 8);
  assert.ok(texts(f).includes(TEXT.DOOR_LOCKED), JSON.stringify([texts(f), H.xy(f.player.getLocation())]));

  for (const [index, id] of [ITEM.UNICORN_HORN, ...ITEM.BADGES].entries()) {
    await H.useOnObject(f, id, 3305, [2373, 9718]);
    settle(f, 1);
    assert.equal(H.shown(f)?.text, index === 0 ? TEXT.THROW_HORN : TEXT.THROW_BADGE);
    assert.equal(count(f, id), 0);
    if (index < 3) await H.finishChat(f);
  }
  assert.ok(bitOn(f, BIT.CAVE_UNICORN) && BIT.BADGE.every((b) => bitOn(f, b)));
  await H.continueLine(f);
  settle(f, 1);
  assert.equal(H.shown(f)?.text, TEXT.CLICK);
  assert.ok(sounds(f).includes(2402), "locked");
  await H.finishChat(f);

  let entered = null;
  H.PM.createApi("UndergroundPassMazeTest").onCustomEvent("underground-pass:entered-lair", (event) => { if (event.player === f.player) entered = event; });
  f.player.moveTo(new core.Location(2370, 9719, 0));
  settle(f, 1);
  await H.objectOption(f, 3221, [2368, 9719]);
  settle(f, 1);
  assert.ok(boxes(f).includes(TEXT.DOORS));
  settle(f, 4);
  assert.equal(upass().getStage(f.player), STAGE.LAIR);
  assert.deepEqual(H.xy(f.player.getLocation()), [2173, 4725, 1]);
  assert.ok(sounds(f).includes(2410), "scrape");
  settle(f, 5);
  assert.equal(entered, null, "Koftik waits for the box");
  assert.equal(H.shown(f)?.text, TEXT.DOORS);
  await H.continueLine(f);
  assert.equal(entered?.first, true, "and speaks as it is continued (rsprox.com 8034ff95 t2107-2108)");
});

test("the paladins' camp crates hold nothing (t3686-3699)", async (t) => {
  const f = player(t, { stage: STAGE.BOULDER, at: [2425, 9722, 0] });
  await H.objectOption(f, 356, [2426, 9722]);
  settle(f, 4);
  assert.ok(texts(f).includes(TEXT.OLD_CRATE), JSON.stringify(texts(f)));
});

test("the railing used on the boulder pushes it as Push does (Quest Helper's step)", async (t) => {
  const g = player(t, { at: [2397, 9594, 0], items: [ITEM.RAILING] });
  const rock = H.spawn(g, 4543, [2396, 9595, 0]);
  await H.useOnNpc(g, ITEM.RAILING, rock);
  settle(g, 3);
  assert.ok(boxes(g).includes(TEXT.BOULDER_LEVER));
  settle(g, 10);
  assert.equal(upass().getStage(g.player), STAGE.BOULDER);
});

test("the shortcut gate wants 50 Thieving (Wiki: Gate (Underground Pass Shortcut)); below it, no loc change", async (t) => {
  const { Skill } = H.core;
  const low = player(t, { at: [2405, 9620, 0] });
  low.player.getSkillManager().setCurrentLevel(Skill.THIEVING, 49, true);
  await H.objectOption(low, 3268, [2404, 9620]);
  settle(low, 6);
  assert.ok(texts(low).includes(TEXT.SHORTCUT_LEVEL));
  assert.ok(!texts(low).includes(TEXT.PICKLOCK));
  assert.ok(!H.callsNamed(low, "sendObject").some((call) => call.args[0]?.getId?.() === 3269), "no open gate");
  assert.ok(low.player.getLocation().getX() >= 2404, "not through the gate");

  const ok = player(t, { at: [2405, 9620, 0] });
  ok.player.getSkillManager().setMaxLevel?.(Skill.THIEVING, 50);
  ok.player.getSkillManager().setCurrentLevel(Skill.THIEVING, 50, true);
  await H.objectOption(ok, 3268, [2404, 9620]);
  settle(ok, 6);
  assert.ok(texts(ok).includes(TEXT.PICKLOCK));
  assert.ok(ok.player.getLocation().getX() < 2404, `through the gate: ${H.xy(ok.player.getLocation())}`);
});

test("the rockpile by the well's landing and the cave out move the player (older plugin's landings; Ours)", async (t) => {
  for (const [x, y] of [[2423, 9661], [2438, 9607]]) H.core.RegionManager.loadMapFiles(x, y);
  const f = player(t, { at: [2423, 9660, 0] });
  await H.objectOption(f, 3307, [2423, 9661]);
  settle(f, 3);
  assert.ok(texts(f).includes(TEXT.ROCKPILE));
  assert.deepEqual(H.xy(f.player.getLocation()), [2420, 9667, 0]);

  const g = player(t, { stage: STAGE.COMPLETE, at: [2439, 9607, 0] });
  await H.objectOption(g, 3224, [2438, 9607]);
  settle(g, 3);
  assert.deepEqual(H.xy(g.player.getLocation()), [2428, 9607, 0]);
});

// ---- review fixes (#7490) ------------------------------------------------------------------------------------------
test("a cell gate's lock is on the Wiki chart (0.50 at 1 Thieving, certain from 47); a failed pick opens nothing", async (t) => {
  assert.equal(chartChance(128, 400, 1), 0.50390625);
  assert.equal(chartChance(128, 400, 47), 1);
  assert.ok(chartChance(128, 400, 46) < 1);
  t.mock.method(Math, "random", () => 0.999);
  const f = player(t, { at: [2393, 9656, 0] });
  f.player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 1, false);
  await H.objectOption(f, 3266, [2393, 9656]);
  settle(f, 5);
  assert.ok(texts(f).includes(TEXT.PICKLOCK_FAIL));
  assert.ok(!texts(f).includes(TEXT.PICKLOCK));
  assert.deepEqual(H.xy(f.player.getLocation()), [2393, 9656, 0]);
  assert.deepEqual(f.xp.filter((x) => /thiev/i.test(String(x.skill))), []);
});

test("from the rat pit the ledge is out of reach: no lift onto it (Wiki: Ledge (Underground Pass))", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = player(t, { at: [2373, 9642, 0] });
  await H.objectOption(f, 3238, [2374, 9644]);
  settle(f, 12);
  assert.ok(!texts(f).includes(TEXT.LEDGE_START));
  assert.equal(f.player.getLocation().getX(), 2373, "still in the pit");
  assert.ok(f.player.getLocation().getY() >= 9640 && f.player.getLocation().getY() <= 9644);
});

test("the spade's Dig next to the loose mud digs it as using the spade on it does (Wiki: Underground Pass (dungeon))", async (t) => {
  const f = player(t, { at: [2393, 9651, 0], items: [ITEM.SPADE] });
  await H.itemOption(f, ITEM.SPADE, "Dig");
  settle(f, 6);
  assert.ok(texts(f).includes(TEXT.MUD));
  assert.deepEqual(H.xy(f.player.getLocation()), [2392, 9646, 0]);
  // Two tiles off, the spade's own Dig answers.
  const far = player(t, { at: [2395, 9652, 0], items: [ITEM.SPADE] });
  await H.itemOption(far, ITEM.SPADE, "Dig");
  settle(far, 6);
  assert.ok(!texts(far).includes(TEXT.MUD));
});
