// Run after `yarn build`: node --test tests/tree-gnome-village-capture.test.cjs
//
// Tree Gnome Village against the user's whole-quest rsprox captures (local 1001802, with 1001800 and 1002235;
// revision 242; docs/quests/tree-gnome-village/README.md). Real Player, PlayerSession and ClientConnection, the
// real plugins, cache and map: talks and clicks are packets, each tick runs as World.process does.
const assert = require("node:assert/strict");
const { before, beforeEach, after, afterEach, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "tree_gnome_village";
const BOLREN = [2542, 3169, 0];
const BY_BOLREN = [2541, 3169, 0];
const MONTAI = [2523, 3211, 0];
const BY_MONTAI = [2522, 3211, 0];
const TRACKER_3 = [2496, 3235, 0];
const BY_TRACKER_3 = [2497, 3235, 0];
const BALLISTA = [2508, 3210];
const BY_BALLISTA = [2510, 3212, 0];
const ELKOY_OUTSIDE = [2504, 3191, 0];
const BY_ELKOY = [2504, 3192, 0];
const CHANTERS = [[2541, 3168], [2541, 3171], [2542, 3167], [2542, 3172]];
const MESSAGEBOX = 229;
const OBJECTBOX = 193;
const ORBS_VARBIT = 598;
const TRACKER_X_VARBIT = 601;

let I;
let N;
before(async () => {
  h.key = KEY;
  await h.setup([[2542, 3169], [2523, 3211], [2496, 3235], [2508, 3210], [2504, 3191], [2509, 3253], [2457, 3302]], { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

/** PluginManager logs a hook that throws and carries on: here it fails the test. */
let hookErrors;
const logError = console.error;
beforeEach(() => {
  hookErrors = [];
  console.error = (...args) => { if (/hook failed/.test(String(args[0]))) hookErrors.push(args); logError(...args); };
});
afterEach(() => {
  console.error = logError;
  assert.deepEqual(hookErrors, []);
});

const quest = () => h.quest(KEY);
const stage = (f) => quest().getStage(f.player);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const group = (f) => f.player.getPacketSender().getChatboxGroupId();
const messages = (f) => f.messages.map((m) => String(m.text));
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

function actor(t, { stage: value = 0, items = [], tile = BY_BOLREN, attributes = {} } = {}) {
  const f = h.actor(t, { at: tile, done: [], attributes });
  quest().setStage(f.player, value);
  for (const [id, count] of items) f.player.getInventory().add(new h.core.Item(id, count), false);
  return f;
}

/** Continues until `text` shows (a line, a box or a menu option), returning its tick. */
async function until(f, text, limit = 80) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line?.text?.startsWith(text) || (line?.who === "menu" && line.text.includes(text))) return f.tick;
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never showed; said: ${JSON.stringify(f.said.slice(-6))}`);
}

/** Ticks until `text` shows, without continuing anything. */
function waitFor(f, text, limit = 20) {
  for (let i = 0; i < limit; i++) {
    if (h.shown(f)?.text?.startsWith(text)) return f.tick;
    h.tick(f);
  }
  assert.fail(`"${text}" never showed; said: ${JSON.stringify(f.said.slice(-6))}`);
}

test("the quest starts as 'I would be glad to help.' is continued, and Elkoy guides the player out (t914-942)", async (t) => {
  const f = actor(t);
  const bolren = h.spawn(f, N.KING_BOLREN, BOLREN);
  await h.talk(f, bolren);
  await until(f, "Can I help at all?");
  await h.choose(f, "Can I help at all?");
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f).text, "I would be glad to help.");
  assert.equal(stage(f), 0, "picking Yes. does not start it");
  await h.continueLine(f);
  assert.equal(stage(f), 1);
  assert.ok(messages(f).some((text) => text.startsWith("You've started a new quest")));
  await until(f, "My assistant shall guide you out.");
  await h.continueLine(f);
  const box = f.tick;
  assert.equal(group(f), MESSAGEBOX, "the guide box, held without a continue, over the fade");
  assert.ok(f.calls.some((c) => c.tick === box && c.name === "sendString" && String(c.args[0]).startsWith("Elkoy guides you out of the maze.")));
  h.ticks(f, 2);
  assert.notDeepEqual(at(f), [2504, 3191, 0], "still in the village while the screen is dark");
  h.tick(f);
  assert.deepEqual(at(f), [2504, 3191, 0], "moved 3 ticks after the box (t938 -> t941)");
  assert.equal(waitFor(f, "We're out of the maze now.") - box, 4, "Elkoy's line as the screen comes back (t942)");
});

test("Montai takes the logs as the player's line shows, with no game message, and the quest moves on as lines are continued", async (t) => {
  const f = actor(t, { stage: 1, tile: BY_MONTAI, items: [[1511, 6]] });
  const montai = h.spawn(f, N.COMMANDER_MONTAI, MONTAI);
  quest().setStage(f.player, 2);
  await h.talk(f, montai);
  await until(f, "I have some here.");
  assert.equal(f.player.getInventory().getAmount(1511), 0, "the logs go as the line shows (t1081)");
  assert.equal(stage(f), 3);
  assert.ok(!messages(f).some((text) => text.startsWith("You give six loads")));
  await until(f, "That's excellent");
  await h.continueLine(f);
  for (let i = 0; i < 4 && h.shown(f); i++) h.tick(f);
  await h.talk(f, montai);
  await until(f, "I'll try my best.");
  await h.choose(f, "I'll try my best.");
  await until(f, "Thank you, you're braver than most.");
  assert.equal(stage(f), 3, "not yet");
  await h.continueLine(f);
  assert.equal(stage(f), 4, "as 'Thank you, you're braver than most.' is continued (t1186)");
});

test("tracker gnome 3's flag is set as his talk opens, and his boxes are message boxes (t1364-1415)", async (t) => {
  const f = actor(t, { stage: 4, tile: BY_TRACKER_3, attributes: { "tree-gnome-village:ballista-coordinate": 1 } });
  const tracker = h.spawn(f, N.TRACKER_GNOME_3, TRACKER_3);
  await h.talk(f, tracker);
  assert.equal(h.shown(f).text, "Are you OK?");
  assert.equal(varbit(f, TRACKER_X_VARBIT), 1);
  await until(f, "He's clearly lost the plot.");
  assert.equal(group(f), MESSAGEBOX);
  assert.ok(!f.messages.some((m) => m.type === undefined && String(m.text).startsWith("He's clearly")), "a box, not a game message");
});

test("the ballista fires as the coordinate box is continued; the hit box opens 2 ticks later, the breach on its continue (t1458-1478)", async (t) => {
  const f = actor(t, { stage: 4, tile: BY_BALLISTA, attributes: { "tree-gnome-village:trackers": 7, "tree-gnome-village:ballista-coordinate": 1 } });
  await h.clickObject(f, 2181, BALLISTA, 2);
  await until(f, "0002");
  await h.choose(f, "0002");
  assert.ok(h.shown(f).text.startsWith("You enter the height and y coordinates"));
  assert.equal(group(f), MESSAGEBOX);
  const sounds = () => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
  assert.deepEqual(sounds(), []);
  await h.continueLine(f);
  const launched = f.tick;
  assert.deepEqual(sounds(), [3488], "treevillage_catabow_launch with the launch");
  const hit = waitFor(f, "The huge spear flies through the air");
  assert.equal(hit - launched, 2);
  assert.deepEqual(sounds(), [3488, 3487], "treevillage_catabow_hit as the hit box opens");
  assert.equal(group(f), MESSAGEBOX);
  assert.equal(stage(f), 4);
  await h.continueLine(f);
  assert.equal(stage(f), 5);
});

test("Follow on Elkoy plays the guide box, the walk and his line for the stage (t1639-1644)", async (t) => {
  const f = actor(t, { stage: 6, tile: BY_ELKOY, items: [[I.ORB_OF_PROTECTION, 1]] });
  const elkoy = h.spawn(f, 6265, ELKOY_OUTSIDE);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: elkoy.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 10 && group(f) !== MESSAGEBOX; i++) h.tick(f);
  const box = f.tick;
  assert.equal(group(f), MESSAGEBOX);
  assert.ok(f.calls.some((c) => c.name === "sendString" && String(c.args[0]).startsWith("Elkoy guides you through the maze.")));
  h.ticks(f, 3);
  assert.deepEqual(at(f), [2515, 3159, 0]);
  assert.equal(waitFor(f, "Here we are. Take the orb to King Bolren") - box, 5, "inbound the line comes 5 ticks after the box (t11055 -> t11060)");
});

test("Bolren takes the first orb as 'You are brave...' is continued; bolren_got_orbs stays 0 (t1736-1750)", async (t) => {
  const f = actor(t, { stage: 6, items: [[I.ORB_OF_PROTECTION, 1]] });
  const bolren = h.spawn(f, N.KING_BOLREN, BOLREN);
  await h.talk(f, bolren);
  await until(f, "I will find the warlord and bring back the orbs.");
  await h.choose(f, "I will find the warlord and bring back the orbs.");
  await until(f, "You are brave, but this task");
  assert.equal(f.player.getInventory().getAmount(I.ORB_OF_PROTECTION), 1);
  await h.continueLine(f);
  assert.equal(f.player.getInventory().getAmount(I.ORB_OF_PROTECTION), 0);
  assert.equal(stage(f), 7);
  assert.equal(varbit(f, ORBS_VARBIT), 0);
});

test("the ceremony: Bolren takes the orbs at the chant box, the gnomes chant, the tree takes them, the scroll's lines (t2257-2320)", async (t) => {
  const f = actor(t, { stage: 8, items: [[I.ORBS_OF_PROTECTION, 1]] });
  const bolren = h.spawn(f, N.KING_BOLREN, BOLREN);
  // Normal world, rev 243, b9e15fc81e874479a697afdb35598566 t1606–1676.
  const sender = f.player.getPacketSender();
  const heads = [], jingles = [], positions = [];
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, seq) => {
    if (uid === ((231 << 16) | 2) || uid === ((217 << 16) | 2)) heads.push(seq);
    return animate(uid, seq);
  };
  const jingle = sender.sendJingle.bind(sender);
  sender.sendJingle = (id, delay) => { jingles.push([id, delay]); return jingle(id, delay); };
  const position = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (uid, x, y) => {
    if (uid === ((153 << 16) | 5)) positions.push([x, y]);
    return position(uid, x, y);
  };
  const chanters = CHANTERS.map(([x, y]) => h.spawn(f, N.LOCAL_GNOME_2, [x, y, 0]));
  // They wander within a tile of their rows (242/912220); the ceremony binds them by spawn tile, so one tile off still chants.
  for (const npc of chanters) npc.setLocation(new h.core.Location(npc.getLocation().getX() - 1, npc.getLocation().getY(), 0));
  const said = [];
  for (const npc of chanters) {
    const say = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { said.push({ tick: f.tick, y: npc.getLocation().getY(), text }); return say(text); };
  }
  // The harness runs no NPC updating; these are the NPCs the player's client has (Bolren and his chanters).
  f.player.getLocalNpcs = () => [bolren, ...chanters];
  await h.talk(f, bolren);
  const chant = await until(f, "The gnomes begin to chant.");
  assert.equal(group(f), MESSAGEBOX);
  assert.equal(f.player.getInventory().getAmount(I.ORBS_OF_PROTECTION), 0, "he takes them as the box opens");
  assert.equal(varbit(f, ORBS_VARBIT), 1);
  await h.continueLine(f);
  const rest = waitFor(f, "The orbs of protection come to rest", 30);
  assert.deepEqual(said.map((s) => s.text), ["Su tana.", "Su tana.", "En tania.", "En tania.", "Su tana.", "Su tana.", "En tania.", "En tania."]);
  for (const s of said) assert.equal(s.text === "Su tana.", s.y > 3169, "the northern pair says Su tana.");
  const first = said[0].tick;
  assert.deepEqual([...new Set(said.map((s) => s.tick - first))], [0, 2, 4, 6], "every 2 ticks");
  assert.equal(rest - first, 15, "the box 15 ticks after the first chant (t2263 -> t2278)");
  assert.equal(varbit(f, ORBS_VARBIT), 2);
  assert.equal(group(f), MESSAGEBOX);
  assert.ok(chant < first);
  await until(f, "The tree has many other powers");
  await h.continueLine(f);
  assert.equal(stage(f), 9);
  assert.equal(f.player.getInventory().getAmount(I.GNOME_AMULET), 1);
  h.ticks(f, 2);
  const models = f.calls.filter(c => c.name === "sendItemOnInterfaces" && c.args[0] === ((153 << 16) | 5));
  const speech = f.calls.filter(c => c.name === "sendString" && [217, 231].includes(c.args[1] >>> 16) &&
    (c.args[1] & 65535) === 6).map(c => c.args[0]);
  assert.deepEqual({ heads, jingles, positions, models: models.map(c => c.args.slice(1)) }, {
    heads: [588, 571, 567, 568, 568, 554, 589, 568, 567, 588, 569, 567, 570],
    jingles: [[154, 5869]], positions: [[78, 128]], models: [[589, 400]],
  });
  assert.equal(speech[3], "Hooray, you're amazing. I didn't think it was possible<br>but you've saved us.");
  assert.equal(speech.at(-1), "The tree has many other powers, some of which I<br>cannot reveal. As a friend of the gnome people, I can<br>now allow you to use the tree's magic to teleport to<br>other trees grown from related seeds.");
  assert.deepEqual(h.QuestRuntime.rewardLines(quest()).slice(1), ["2 Quest Points", "11,450 Attack XP", "Spirit Tree Access", "A Gnome Amulet"]);
});

test("the four chanter rows wander one tile, as the recordings show (242/912220, 237/03998)", () => {
  const rows = require("../data/definitions/npc-spawns.json").filter((r) => r.id === N.LOCAL_GNOME_2 && r.x >= 2540 && r.x <= 2542 && r.y >= 3167 && r.y <= 3172);
  assert.deepEqual(rows.map((r) => [r.x, r.y]).sort(), [...CHANTERS].sort());
  for (const row of rows) assert.equal(row.wanderRadius, 1);
});

test("the warlord's death shows the orbs in an object box (t2068)", async (t) => {
  const f = actor(t, { stage: 7 });
  h.QuestRuntime.startTranscript({ ...h.PM.createApi("tgv-capture"), core: h.core }, f.player, 7622, "Tree Gnome Village", "the-khazard-warlord-when-defeated");
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f).text.startsWith("As the warlord falls to the ground"));
  assert.equal(group(f), OBJECTBOX);
});

test("over the crumbled wall, the commander shouts 2 ticks after the climb and comes for the player once they land (t1524-1526)", async (t) => {
  const f = actor(t, { stage: 5, tile: [2509, 3252, 0] });
  const commander = h.spawn(f, N.KHAZARD_COMMANDER, [2508, 3255, 0]);
  const shouts = [];
  const say = commander.forceChat.bind(commander);
  commander.forceChat = (text) => { shouts.push({ tick: f.tick, text }); return say(text); };
  f.player.getLocalNpcs = () => [commander];
  await h.clickObject(f, 2185, [2509, 3253]);
  assert.ok(h.shown(f).text.startsWith("The wall has been reduced to rubble."));
  await h.continueLine(f);
  const climbed = f.tick;
  assert.equal(commander.getCombat().getTarget(), null);
  h.ticks(f, 2);
  assert.deepEqual(at(f), [2509, 3254, 0]);
  assert.equal(commander.getCombat().getTarget(), null);
  h.tick(f);
  assert.equal(commander.getCombat().getTarget(), f.player, "he comes for the player the tick after they land (live: 2 ticks earlier)");
  assert.deepEqual(shouts, [{ tick: climbed + 2, text: "Don't even think of taking the orb!" }]);
});

test("the chest's \"Oi! You!\" is not said with no commander left, and the orb's box shows (t1567)", async (t) => {
  const f = actor(t, { stage: 5, tile: [2506, 3258, 1] });
  f.player.getLocalNpcs = () => [];
  h.QuestRuntime.startTranscript({ ...h.PM.createApi("tgv-capture"), core: h.core }, f.player, N.KHAZARD_COMMANDER, "Tree Gnome Village",
    "into-the-stronghold-upon-opening-the-chest-containing-the-orb-of-protection");
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f).text, "You search the chest. Inside you find the gnomes' stolen orb of protection.");
  assert.equal(group(f), MESSAGEBOX);
  assert.ok(!messages(f).some((text) => text.includes("Oi! You!")));
  assert.equal(stage(f), 6);
  assert.equal(f.player.getInventory().getAmount(I.ORB_OF_PROTECTION), 1);
});

/** The first `count` lines of a Talk-to at `value`, as the player reads them. */
async function firstLines(t, npcId, value, items = [], count = 2) {
  const f = actor(t, { stage: value, tile: [2525, 3165, 0], items });
  const npc = h.spawn(f, npcId, [2526, 3165, 0]);
  await h.talk(f, npc);
  const lines = [];
  while (lines.length < count && h.shown(f)) {
    lines.push(h.shown(f).text);
    await h.continueLine(f);
    for (let i = 0; i < 4 && !h.shown(f); i++) h.tick(f);
  }
  return lines.join(" / ");
}

test("the villagers' words follow the quest, and thank the player once it is done (Wiki transcripts)", async (t) => {
  const orb = [[I.ORB_OF_PROTECTION, 1]];
  const expected = [
    [N.BOLKOY, 0, [], "Hello stranger, new to these parts?"],
    [N.BOLKOY, 1, [], "Hello stranger, new to these parts?"],
    [N.BOLKOY, 6, orb, "Amazing, you recovered the orb."],
    [N.BOLKOY, 7, [], "They took the other orbs, it's terrible."],
    [N.BOLKOY, 8, [], "You're that hero who saved the orbs."],
    [N.BOLKOY, 9, [], "The village is much safer now you have returned the orbs."],
    [N.REMSAI, 0, [], "Not many find their way in here."],
    [N.REMSAI, 4, [], "Oh my, oh my!"],
    [N.REMSAI, 7, [], "Khazard's men came."],
    [N.REMSAI, 8, [], "well done brave adventurer"],
    [N.REMSAI, 9, [], "You're a legend around these parts."],
    [N.KALRON, 6, orb, "I'll never find my way back"],
    [N.KALRON, 7, [], "the village has been pillaged"],
    [N.KALRON, 8, [], "It's getting cold."],
    [N.KALRON, 9, [], "Are you trying to be funny?"],
    [N.LOCAL_GNOME_2, 0, [], "Lardi dee, lardi da."],
    [N.LOCAL_GNOME_2, 6, orb, "Little man stronger than big man."],
    [N.LOCAL_GNOME_2, 7, [], "Must save the orbs"],
    [N.LOCAL_GNOME_2, 8, [], "sacred ceremony"],
    [N.LOCAL_GNOME_2, 9, [], "You're the best!"],
    [N.COMMANDER_MONTAI, 7, [], "this battle is going to take longer"],
    [6266, 6, [], "You're back! And the orb?"],
    [4971, 6, orb, "You think you're so clever. You know nothing!"],
  ];
  for (const [npcId, value, items, text] of expected) {
    const said = await firstLines(t, npcId, value, items);
    assert.ok(said.includes(text), `npc ${npcId} at stage ${value}: ${said}`);
  }
});

test("without the orb, Remsai and Elkoy hear so (Wiki transcript)", async (t) => {
  assert.match(await firstLines(t, N.REMSAI, 6, [], 3), /No, I'm afraid not\./);
  assert.match(await firstLines(t, N.REMSAI, 6, [[I.ORB_OF_PROTECTION, 1]], 3), /I have it here\./);
  assert.match(await firstLines(t, 6266, 6, [], 3), /No, I'm afraid not\./);
  assert.match(await firstLines(t, 6266, 6, [[I.ORB_OF_PROTECTION, 1]], 1), /I have the orb\./);
});

/** What `npc` shouts, with the tick of each. */
function shoutsOf(f, npc) {
  const shouts = [];
  const say = npc.forceChat.bind(npc);
  npc.forceChat = (text) => { shouts.push({ tick: f.tick, text }); return say(text); };
  return shouts;
}

const CHEST = [2506, 3259];
const openChest = async (f) => {
  await h.dispatch(f, { type: "object_option", id: 2183, x: CHEST[0], y: CHEST[1], clickType: 1 });
  h.ticks(f, 5);
};
/** Shuts the chest, for the next test: the map is shared. */
const shutChest = async (f) => {
  await h.dispatch(f, { type: "object_option", id: 2182, x: CHEST[0], y: CHEST[1], clickType: 2 });
  h.ticks(f, 5);
};

test("the commander shouts as the chest opens and again once the orb's box is continued; a second search finds nothing (rsprox.com b9e15fc8 t1055-1063, d115d0cf t8043)", async (t) => {
  const f = actor(t, { stage: 5, tile: [2506, 3258, 1] });
  const commander = h.spawn(f, N.KHAZARD_COMMANDER, [2504, 3256, 1]);
  const shouts = shoutsOf(f, commander);
  f.player.getLocalNpcs = () => [commander];
  await openChest(f);
  const opened = f.animations.find((entry) => entry.id === 536)?.tick;
  assert.ok(opened, "the chest is opened");
  assert.deepEqual(shouts, [{ tick: opened + 1, text: "Oi! You! Get out of there." }], "the tick after the player's animation");
  await h.clickObject(f, 2182, CHEST);
  assert.equal(h.shown(f).text, "You search the chest. Inside you find the gnomes' stolen orb of protection.");
  assert.equal(group(f), MESSAGEBOX);
  assert.equal(shouts.length, 1, "not again at the search");
  await h.continueLine(f);
  assert.deepEqual(shouts.slice(1).map((entry) => entry.text), ["Oi! You! Hands off the property of General Khazard."]);
  assert.equal(stage(f), 6);
  await h.dispatch(f, { type: "object_option", id: 2182, x: CHEST[0], y: CHEST[1], clickType: 1 });
  h.ticks(f, 3);
  assert.equal(messages(f).at(-1), "You search the chest, but find nothing.");
  assert.equal(shouts.length, 2);
  assert.equal(f.player.getInventory().getAmount(I.ORB_OF_PROTECTION), 1);
  await shutChest(f);
});

/** Ticks of World.process for `f`, each after sending it `packets`: its clicks, the NPCs, casts and hits are all real. */
function worldOf(f) {
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  return async (...packets) => {
    if (packets.length) await f.connection.dispatch(packets);
    f.tick++;
    h.core.World.process();
  };
}

test("no \"Oi! You!\" as the chest opens with the orb in hand, or once it no longer qualifies on arrival", async (t) => {
  const closed = h.core.MapObjects.get(2183, new h.core.Location(...CHEST, 1), null);
  /** Opens the chest from two tiles away; `delayed` runs in live's arrive delay, the tick before it opens. */
  const open = async (orb, delayed) => {
    const f = actor(t, { stage: 6, tile: [2506, 3256, 1], items: orb ? [[I.ORB_OF_PROTECTION, 1]] : [] });
    const commander = h.spawn(f, N.KHAZARD_COMMANDER, [2504, 3256, 1]);
    const shouts = shoutsOf(f, commander);
    const world = worldOf(f);
    const opened = () => f.animations.some((entry) => entry.id === 536);
    await world();
    await world({ type: "object_option", id: 2183, x: CHEST[0], y: CHEST[1], clickType: 1 }); // they reach it
    await world(); // the click acts, and having just stepped, waits a tick
    assert.ok(!opened());
    delayed?.(f);
    for (let i = 0; i < 4; i++) await world();
    if (opened()) await world({ type: "object_option", id: 2182, x: CHEST[0], y: CHEST[1], clickType: 2 });
    for (let i = 0; i < 4; i++) await world();
    h.core.World.getNpcs().remove(commander); // or the next player's nearest might be him
    return { opened: opened(), shouts: shouts.map((entry) => entry.text) };
  };
  assert.deepEqual(await open(false), { opened: true, shouts: ["Oi! You! Get out of there."] }, "control: the orb lost, he shouts");
  assert.deepEqual(await open(false, () => {}), { opened: true, shouts: ["Oi! You! Get out of there."] }, "control: and to the next player");
  assert.deepEqual(await open(true), { opened: true, shouts: [] }, "the orb held: a Search finds nothing");
  assert.deepEqual(await open(false, (f) => f.player.getInventory().add(new h.core.Item(I.ORB_OF_PROTECTION, 1), false)),
    { opened: true, shouts: [] }, "the orb in hand by the time it opens");
  const swapped = new h.core.GameObject(2182, closed.getLocation().clone(), closed.getType(), closed.getFace(), null);
  assert.deepEqual(await open(false, () => h.core.ObjectManager.replaceInPlace(closed, swapped)),
    { opened: false, shouts: [] }, "someone else has opened it");
  h.core.ObjectManager.replaceInPlace(swapped, closed);
});

const place = (x, y) => new h.core.Location(x, y, 0);
const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

/**
 * The warlord's fighter with `home` as his home, brought on by talking to the talking warlord, for a player with
 * Fire Strike on autocast.
 */
async function challenge(t, home) {
  const talkingAt = [home[0] + 1, home[1], 0];
  const f = actor(t, { stage: 7, tile: [talkingAt[0], talkingAt[1] + 1, 0], items: [[I.MIND_RUNE, 1000], [I.AIR_RUNE, 1000]] });
  const { player } = f;
  for (const skill of h.core.Skill.values()) player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99, false);
  player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(I.STAFF_OF_FIRE, 1));
  h.core.WeaponInterfaceManager.assign(player);
  h.core.BonusManager.update(player);
  player.getCombat().setAutocastSpell(h.core.CombatSpells.FIRE_STRIKE.getSpell());
  const talking = h.spawn(f, 4971, talkingAt);
  await h.talk(f, talking);
  await until(f, "Ha, you really think you stand a chance?");
  await h.continueLine(f);
  const world = worldOf(f);
  await world();
  const fighter = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 7622 && npc.getOwner() === player);
  assert.ok(fighter, "he fights");
  f.npcs.push(fighter);
  fighter.setHitpoints(5000);
  player.setHitpoints(99);
  assert.ok(fighter.getSpawnPosition().equals(place(...home)));
  const attack = { type: "npc_option", index: fighter.getIndex(), clickType: 2 };
  const walk = (x, y) => ({ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: true });
  return { f, player, fighter, world, attack, walk };
}

/** Every roll of the player's spells hits, or splashes once `dice.splash` is set. */
function loadDice(t) {
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  const dice = { splash: false };
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => !dice.splash);
  return dice;
}

const targets = (fighter, player) => fighter.getCombat().getTarget() === player;

test("in the server's boot order the warlord's range is 10 tiles: he chases to the 10th from his home", async (t) => {
  assert.equal(h.core.NpcDefinition.forId(7622).getCombatFollowDistance(), 10);
  const { player, fighter, world, walk } = await challenge(t, [2457, 3302]);
  await world(walk(2446, 3302));
  for (let i = 0; i < 15; i++) await world();
  assert.deepEqual(tile(fighter), [2447, 3302]);
  assert.ok(targets(fighter, player));
});

test("a hit from out of the warlord's range makes him back away; one from inside turns him back (rsprox.com b9e15fc8 t1364-1390)", async (t) => {
  const { player, fighter, world, attack, walk } = await challenge(t, [2457, 3302]);
  loadDice(t);
  // Where they stood at t1363, with that player's clicks from there.
  player.setLocation(place(2446, 3301));
  fighter.setLocation(place(2450, 3301));
  const clicks = { 1365: walk(2444, 3302), 1366: attack, 1378: walk(2444, 3302), 1380: attack };
  /** Each hit as it lands: how far the player stood from his home, whether he fights a tick later, and whether he stepped away. */
  const hits = [];
  for (let k = 1364; k <= 1390; k++) {
    const hitpoints = fighter.getHitpoints();
    const from = place(...tile(player)).getDistance(fighter.getSpawnPosition());
    const gap = fighter.getLocation().getDistance(player.getLocation());
    await world(...(clicks[k] ? [clicks[k]] : []));
    if (hits.length && hits.at(-1).fights === null) hits.at(-1).fights = targets(fighter, player);
    if (fighter.getHitpoints() < hitpoints) hits.push({ from, fights: null, away: fighter.getLocation().getDistance(place(2444, 3302)) > gap });
  }
  assert.ok(hits.length >= 4, JSON.stringify(hits));
  for (const hit of hits.slice(0, 4)) assert.equal(hit.fights, hit.from <= 11, JSON.stringify(hits));
  assert.deepEqual(hits.slice(0, 4).map((hit) => hit.from), [13, 9, 13, 9], "as t1370, t1376, t1381 and t1386");
});

/** The player of 885e3d5b at t1867: he backs away from them at 2458,3292, 10 tiles south of his home. */
async function kite(t) {
  const scene = await challenge(t, [2458, 3302]);
  const { player, fighter, world, attack, walk } = scene;
  const dice = loadDice(t);
  player.setLocation(place(2449, 3302));
  await world(attack);
  for (let i = 0; i < 10 && !fighter.getCombat().getHitQueue().hasPendingWork(); i++) await world();
  await world(walk(2444, 3302));
  for (let i = 0; i < 15 && fighter.getMovementCoordinator().getRetreatTarget() !== player; i++) await world();
  assert.ok(fighter.getMovementCoordinator().getRetreatTarget() === player, "a hit from out of range set him backing away");
  player.setLocation(place(2445, 3301));
  fighter.setLocation(place(2458, 3292));
  // Their clicks, every 12 ticks: back a step, attack (which runs in and casts on the 4th tick), run out.
  const clicks = {};
  for (let k = 1871; k <= 2027; k += 12) Object.assign(clicks, { [k]: walk(2444, 3302), [k + 1]: attack, [k + 5]: walk(2445, 3301) });
  return { ...scene, dice, tick: (k) => world(...(clicks[k] ? [clicks[k]] : [])) };
}

test("kited, the warlord does not come back until a spell splashes from inside his range (rsprox.com 885e3d5b t1867-2036)", async (t) => {
  const { player, fighter, dice, tick } = await kite(t);
  const casts = [], landed = [];
  for (let k = 1868; k <= 2031; k++) {
    dice.splash = k > 2023;
    const pending = fighter.getCombat().getHitQueue().hasPendingWork();
    const hitpoints = fighter.getHitpoints();
    await tick(k);
    if (!pending && fighter.getCombat().getHitQueue().hasPendingWork()) casts.push([k, ...tile(player)]);
    if (fighter.getHitpoints() < hitpoints) landed.push(k);
    assert.ok(!fighter.getCombat().getTarget(), `t${k}: he does not fight back`);
    // Live's stays at 3292. Ours steps home for the last two ticks before a hit, the core's hold on a retreat being 8 ticks.
    assert.ok(fighter.getLocation().getX() === 2458 && fighter.getLocation().getY() <= 3294, `t${k}: at ${fighter.getLocation()}`);
  }
  const every12 = (from, to) => Array.from({ length: (to - from) / 12 + 1 }, (_, i) => from + i * 12);
  assert.deepEqual(casts, every12(1875, 2031).map((k) => [k, 2452, 3299]), "the casts, on live's ticks and tile");
  assert.deepEqual(landed.filter((k) => !every12(1879, 2023).includes(k)), [], "the hits land on live's ticks");
  const path = [];
  for (let k = 2032; k <= 2036; k++) {
    await tick(k);
    path.push(tile(fighter));
    if (k === 2032) assert.ok(targets(fighter, player), "he turns the tick after the splash");
  }
  assert.deepEqual(path, [[2457, 3293], [2456, 3294], [2455, 3295], [2455, 3295], [2455, 3296]], "live's steps, t2032-2036");
});

test("home again, the warlord does not take the fight up while his challenger's spell is on its way", async (t) => {
  const { fighter, tick } = await kite(t);
  for (let k = 1868; k <= 1876; k++) await tick(k);
  fighter.setLocation(fighter.getSpawnPosition().clone());
  assert.ok(fighter.getCombat().getHitQueue().hasPendingWork());
  for (let k = 1877; k <= 1881; k++) {
    await tick(k);
    assert.ok(!fighter.getCombat().getTarget(), `t${k}`);
  }
});

test("left behind, or his target dropped, the warlord walks home and fights again once his challenger is in range", async (t) => {
  const { player, fighter, world, walk } = await challenge(t, [2457, 3302]);
  const home = [2457, 3302];
  await world(walk(2444, 3302));
  for (let i = 0; i < 25; i++) await world();
  assert.deepEqual(tile(fighter), home);
  assert.ok(!fighter.getCombat().getTarget(), "he waits, his challenger 13 tiles off");
  assert.equal(varbit({ player }, 3460), 1, "and is not despawned");
  await world(walk(2446, 3302));
  await world();
  await world();
  assert.ok(targets(fighter, player), "11 tiles off");
  for (let i = 0; i < 3; i++) await world();
  assert.notDeepEqual(tile(fighter), home);
  fighter.getCombat().reset();
  for (let i = 0; i < 12 && String(tile(fighter)) !== String(home); i++) {
    await world();
    assert.ok(!fighter.getCombat().getTarget(), "not on the way");
  }
  assert.deepEqual(tile(fighter), home);
  await world();
  await world();
  assert.ok(targets(fighter, player));
});

test("left unattacked for 30 seconds, the warlord loses patience once, and again after the next such wait (Wiki transcript)", async (t) => {
  const { player, fighter, world, walk } = await challenge(t, [2457, 3302]);
  const shouts = [];
  let tick = 0;
  t.mock.method(fighter, "forceChat", (text) => shouts.push([tick, text]));
  await world(walk(2444, 3302));
  for (tick = 2; tick <= 130; tick++) await world();
  assert.deepEqual(shouts.map(([, text]) => text), ["Bah, enough of you!"]);
  assert.ok(Math.abs(shouts[0][0] - 50) <= 2, `tick ${shouts[0][0]}`);
  fighter.getCombat().setUnderAttack(player);
  const hit = tick;
  for (; tick <= hit + 60; tick++) await world();
  assert.equal(shouts.length, 2);
  assert.ok(Math.abs(shouts[1][0] - hit - 50) <= 2, `${shouts[1][0] - hit} ticks after the hit`);
});

test("the warlord's orbs lie by him in the open world, also for a challenger who has gone into an instance", async (t) => {
  for (const gone of [false, true]) {
    const { f, player, fighter, world } = await challenge(t, [2457, 3302]);
    const fell = fighter.getLocation().clone();
    fighter.getMovementQueue().setBlockMovement(true);
    fighter.getCombat().addDamage(player, 5000);
    fighter.setHitpoints(0);
    await world();
    const room = gone ? new h.core.PrivateArea([new h.core.Boundary(2437, 2477, 3282, 3322, 0)]) : null;
    room?.enter(player);
    for (let i = 0; i < 15 && fighter.isRegistered(); i++) await world();
    assert.equal(stage(f), 8, "beaten");
    const orbs = [...h.core.World.getItems()].filter((pile) => pile.getItem().getId() === I.ORBS_OF_PROTECTION && pile.getOwner() === player.getUsername());
    assert.equal(orbs.length, 1, "one set");
    assert.ok(orbs[0].getPrivateArea() === null, gone ? "gone" : "there");
    assert.ok(orbs[0].getPosition().equals(fell), `at ${orbs[0].getPosition()}`);
    assert.ok(player.getPrivateArea() === room, "still in there");
    room?.leave(player, false);
  }
});
