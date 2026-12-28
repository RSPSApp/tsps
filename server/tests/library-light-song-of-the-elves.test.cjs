// Run after `yarn build`: node --test tests/library-light-song-of-the-elves.test.cjs
//
// The Grand Library's light puzzle. fixtures/song-of-the-elves-library-light.json is every act and every beam varbit of
// the whole library as live played it (rsprox 236/911323 and 911324); it is replayed on a real player.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const createBeams = require("../plugins/quests/songoftheelves/LibraryBeams.SongOfTheElves");
const recording = require("./fixtures/song-of-the-elves-library-light.json");

const LIGHT = "song-of-the-elves:library-light", SEALS = "quest.song_of_the_elves.library-seals";
const PANEL = 635, CLOSE = 1, ROTATE = 18, REMOVE = 19, SOTE = 9016;
const MIRROR = 23775, RED = 23776;
const CRYSTALS = { red: 23776, yellow: 23777, green: 23778, cyan: 23779, fractured: 23784 };
const NAMES = ["ithell", "cadarn", "crwys", "amlodd", "meilyr", "hefin", "trahaearn", "iorwerth"];
let beams, varbitId, random;

before(async () => {
  h.key = "song_of_the_elves";
  await h.setup([[2560, 6080], [2624, 6080], [2560, 6144], [2624, 6144], [1856, 4608], [1856, 4672]], { definitions: true });
  const { CacheDefinitions, ItemIdentifiers, Misc } = h.core;
  Object.assign(CRYSTALS, { blue: ItemIdentifiers.BLUE_CRYSTAL_2, magenta: ItemIdentifiers.MAGENTA_CRYSTAL_2 });
  beams = createBeams(CacheDefinitions.getVarbitNames());
  const byShortName = new Map([...CacheDefinitions.getVarbitNames()]
    .map(([id, name]) => [name.replace("sote_", "").replace("light_", "").replace("_to_", "-"), id]));
  varbitId = (name) => byShortName.get(name);
  random = Misc.getRandom;
});
after(() => { h.core.Misc.getRandom = random; return h.teardown(); });

function actor(t, { seals = 0, at = [2623, 6117, 1], items = [], attributes = {} } = {}) {
  const f = h.actor(t, { at, stage: 130, done: [], items, attributes: { [SEALS]: seals, ...attributes } });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const lit = (f) => Object.fromEntries(beams.varbits.map((id) => [id, varbit(f, id)]).filter(([, value]) => value));
const panel = (f) => f.player.getPacketSender().getChatboxGroupId() === PANEL;
const amount = (f, id) => f.player.getInventory().getAmount(id);
const standing = (f, pillar) => f.player.getAttribute(LIGHT).pillars[pillar];

function objectEvent(f, id, [x, y, z], extra) {
  const location = new h.core.Location(x, y, z);
  return { player: f.player, objectId: id, location: { x, y, z }, definition: h.core.ObjectDefinition.forPlayer(id, f.player),
    object: new h.core.GameObject(id, location, 10, 0, null), handled: false, ...extra };
}
const pillarId = (pillar) => h.core.CacheDefinitions.getLocId(`sote_pillar_${pillar}`);
const stand = (f, [x, y, z]) => f.player.setLocation(new h.core.Location(x, y - 1, z));
function search(f, pillar) {
  stand(f, beams.tileOf(pillar));
  assert.equal(PM.emitObjectInteraction(objectEvent(f, pillarId(pillar), beams.tileOf(pillar), { clickType: 1, option: "Search" })), true);
}
function use(f, pillar, itemId, facing = null) {
  stand(f, beams.tileOf(pillar));
  // The picture a mirror starts with is random: the one the recording had.
  if (facing) h.core.Misc.getRandom = () => beams.facings(pillar).indexOf(facing);
  const itemSlot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  try {
    assert.equal(PM.emitItemOnObject(objectEvent(f, pillarId(pillar), beams.tileOf(pillar),
      { itemId, item: f.player.getInventory().getItems()[itemSlot], itemSlot, interfaceType: 0 })), true);
  } finally { h.core.Misc.getRandom = random; }
}
async function press(f, child) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (PANEL << 16) | child, childIndex: -1 }]);
  h.tick(f);
}
function openTray(f) {
  stand(f, [2623, 6118, 1]);
  PM.emitObjectInteraction(objectEvent(f, 35076, [2623, 6118, 1], { clickType: 1, option: "Collect" }));
  return h.shown(f);
}
async function pullLever(f) {
  openTray(f);
  await h.choose(f, "Pull the lever.");
  assert.deepEqual([h.shown(f).title, h.shown(f).text], ["Pulling the lever will reset the light beams.", "Pull it.|Don't pull it."]);
  await h.choose(f, "Pull it.");
  assert.equal(h.shown(f).text, "You pull the lever.");
}
/** Touches a seal and hears its memory out: the progress rises at its last words. */
async function touch(f, index) {
  const [x, y, z] = [[2676, 6101, 1], [2622, 6097, 0], [2576, 6171, 1], [2614, 6157, 0], [2580, 6163, 2], [2562, 6129, 2], [2646, 6143, 2], [2650, 6167, 1]][index];
  PM.emitObjectInteraction(objectEvent(f, h.core.CacheDefinitions.getLocId(`sote_${NAMES[index]}_seal`), [x, y, z], { clickType: 1, option: "Touch" }));
  for (let i = 0; i < 40 && h.shown(f) && h.shown(f).text !== "And so ends the knowledge of this seal."; i++) await h.continueLine(f);
  f.player.getDialogueManager().reset();
}

test("the whole library as live played it: every act gives the recorded beams, trays and progress", async (t) => {
  const f = actor(t, { seals: 1 });
  const expected = {};
  const trays = { 96: "There are 7 mirrors and 1 crystal in the tray...", 98: "There are 10 mirrors and 4 crystals in the tray...",
    100: "There are 16 mirrors and 4 crystals in the tray...", 102: "There are 18 mirrors and 4 crystals in the tray...",
    104: "There are 20 mirrors and 1 crystal in the tray...", 106: "There are 22 mirrors and 1 crystal in the tray...",
    108: "There are 26 mirrors and 2 crystals in the tray..." };
  let stage = 0, acts = 0, checked = 0;
  for (const [kind, where, what, facing] of recording.steps) {
    const at = `act ${acts}, ${kind} ${where}, stage ${stage}`;
    if (kind === "stage") {
      stage = where;
      if (stage < 94) continue;
      // An odd stage is a seal its light has reached; the player's touch makes it even.
      if (stage > 94 && stage % 2 === 0) await touch(f, (stage - 96) / 2);
      assert.equal(varbit(f, SOTE), stage, at);
      if (stage !== 96) continue;
      assert.equal(openTray(f).title, trays[96]);
      assert.equal(h.shown(f).text, "Take the mirrors.|Take the crystal.|Take everything.|Pull the lever.|Do nothing.");
      await h.choose(f, "Take everything.");
      assert.equal(h.shown(f).text, "You take 8 items from the tray.");
    } else if (kind === "lever") {
      await pullLever(f);
      await h.continueLine(f);
      // Live's player pulled it once more at a stage already reset, with everything back in hand.
      assert.equal(h.shown(f).title, trays[stage], at);
      await h.choose(f, "Take everything.");
    } else if (kind === "rotate") {
      search(f, where);
      await press(f, ROTATE);
      assert.equal(standing(f, where) ?? 0, what, at);
      acts++;
    } else if (kind === "place") {
      use(f, where, what === "mirror" ? MIRROR : CRYSTALS[what], facing);
      if (facing) assert.equal(panel(f), true, `${at}: more than one picture opens the mirror`);
      else assert.equal(h.shown(f).text, `You place the ${what}${what === "mirror" ? "" : " crystal"} in the pillar.`, at);
      h.tick(f); // a seal's line follows what the placing opened by a tick
      acts++;
    } else {
      for (const [name, value] of Object.entries(where)) {
        assert.ok(varbitId(name), name);
        if (value) expected[varbitId(name)] = value; else delete expected[varbitId(name)];
      }
      assert.deepEqual(lit(f), expected, at);
      checked++;
    }
  }
  assert.equal(stage, 110);
  assert.ok(acts > 200 && checked > 200, `${acts} acts, ${checked} checks`);
  assert.equal(h.stage(f), 140, "the eighth seal ends the library");
});

test("a change puts out every beam and lights them again, and the seal's varbit follows its beam", async (t) => {
  const f = actor(t, { seals: 3, at: [2623, 6101, 0], attributes: { [LIGHT]: { lit: 1,
    pillars: { "1_d_5": 2, "1_e_5": 4, "0_e_5": 5, "0_e_3": 2, "0_d_3": beams.facings("0_d_3")[0], "0_d_2": "red",
      "0_d_1": beams.facings("0_d_1")[0], "0_e_1": 2 } } } });
  const facings = beams.facings("0_e_1");
  const others = { ...lit(f) };
  assert.equal(varbit(f, SOTE), 96);
  search(f, "0_e_1");
  f.calls.length = 0;
  for (let i = 0; i < facings.length && varbit(f, SOTE) === 96; i++) { f.calls.length = 0; await press(f, ROTATE); }
  const sent = f.calls.filter(({ name }) => name === "sendVarbit").map(({ args }) => args);
  const firstLit = sent.findIndex(([, value]) => value);
  assert.ok(firstLit > 0 && sent.slice(0, firstLit).every(([, value]) => value === 0));
  assert.deepEqual(sent.slice(0, firstLit).map(([id]) => id).filter((id) => others[id] && id !== varbitId("0_e_1_east")).length > 5, true);
  const seal = sent.findIndex(([id]) => id === varbitId("0_e_1-seal") );
  const reached = sent.findIndex(([id, value]) => id === varbitId("0_e_1-seal") && value === 4);
  assert.ok(seal >= 0 && reached >= 0);
  assert.deepEqual(sent[reached + 1], [SOTE, 97]);
  assert.ok(sent.length > reached + 2, "the other sources follow");
  assert.equal(h.shown(f).text, "You hear a strange sound coming from the nearby seal.");
  assert.ok(f.messages.some(({ text }) => text === "<col=ef1020>You hear a strange sound coming from the nearby seal.</col>"));
  // The lever darkens the beam but not the seal.
  await pullLever(f);
  assert.equal(varbit(f, varbitId("0_e_1-seal")), 0);
  assert.equal(varbit(f, SOTE), 97);
  await touch(f, 1);
  assert.equal(varbit(f, SOTE), 98);
});

test("a relog in the library shows the same beams and progress", (t) => {
  const pillars = { "1_d_5": 2, "1_e_5": 4 };
  const f = actor(t, { seals: 3, attributes: { [LIGHT]: { pillars, lit: 1 } } });
  assert.equal(varbit(f, SOTE), 96);
  assert.equal(varbit(f, varbitId("1_d_5-1_e_5")), 4);
  assert.equal(varbit(f, varbitId("pillar_0_e_5-1_e_5")), 4);
  assert.equal(varbit(f, varbitId("1_d_5_north")), 0);
});

test("a wrong mirror sends the light elsewhere, lights no seal, and can be turned or taken out", async (t) => {
  const f = actor(t, { seals: 3, items: [MIRROR, MIRROR, RED] });
  use(f, "1_d_5", MIRROR, 1); // north-east: its back catches nothing
  assert.equal(varbit(f, varbitId("1_d_5_north")), 0);
  assert.equal(varbit(f, varbitId("1_d_5-1_e_5")), 0);
  assert.equal(varbit(f, SOTE), 96);
  await press(f, ROTATE);
  assert.equal(varbit(f, varbitId("1_d_5-1_e_5")), 4);
  await press(f, REMOVE);
  assert.equal(standing(f, "1_d_5"), undefined);
  assert.equal(amount(f, MIRROR), 2);
  assert.equal(varbit(f, varbitId("1_d_5_north")), 4, "the beam runs on as before");

  use(f, "1_e_2", RED);
  use(f, "1_e_2", MIRROR);
  assert.equal(h.shown(f).text, "There's already something in this pillar.");
  assert.equal(amount(f, MIRROR), 2);
  search(f, "1_e_5");
  assert.equal(h.shown(f).text, "There is nothing in the pillar.");
  search(f, "ithell_d_2");
  assert.equal(h.shown(f).text, "There is a black crystal in this pillar. It has been wedged in place and can't be removed.");
  assert.equal(varbit(f, SOTE), 96);
});

test("a pillar is clicked and a mirror used on it as a client does, and Close shuts the panel", async (t) => {
  const f = actor(t, { seals: 3, at: [2609, 6155, 1], items: [MIRROR] });
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === MIRROR);
  await h.dispatch(f, { type: "item_on_object", objectId: 35287, x: 2609, y: 6158, itemId: MIRROR, slot, widgetId: 149 << 16 });
  for (let i = 0; i < 10 && !panel(f); i++) h.tick(f);
  assert.equal(panel(f), true);
  assert.equal(amount(f, MIRROR), 0);
  await f.connection.dispatch([{ type: "widget_action", widgetId: (PANEL << 16) | CLOSE, groupId: PANEL, childId: CLOSE, buttonNum: 1, opId: 1 }]);
  h.tick(f);
  assert.equal(panel(f), false);
  await f.connection.dispatch([{ type: "object_option", id: 35287, x: 2609, y: 6158, clickType: 1 }]);
  for (let i = 0; i < 10 && !panel(f); i++) h.tick(f);
  assert.equal(panel(f), true);
});

test("a save from the old fixed route goes on: a seal it had lit is lit, and its mirrors are in the tray again", async (t) => {
  const old = { "quest.song_of_the_elves.library-mirrors": 7, "quest.song_of_the_elves.library-crystals": "red" };
  const mid = actor(t, { seals: 3, attributes: { ...old, "quest.song_of_the_elves.library-puzzle": "1:4",
    "quest.song_of_the_elves.library-pillar-state": JSON.stringify({ "2609,6158,1": { operation: "E", x: 2609, y: 6158, z: 1, step: 0 } }) } });
  assert.equal(varbit(mid, SOTE), 96);
  assert.equal(openTray(mid).title, "There are 7 mirrors and 1 crystal in the tray...");
  const done = actor(t, { seals: 3, attributes: { ...old, "quest.song_of_the_elves.library-puzzle": "1:8" } });
  assert.equal(varbit(done, SOTE), 97);
  await touch(done, 1);
  assert.equal(varbit(done, SOTE), 98);
});

test("before the Forgotten memory the tray is empty, and the memory's end rings the central chamber", (t) => {
  const f = actor(t, { seals: 0 });
  assert.deepEqual([openTray(f).title, h.shown(f).text], ["There is nothing in the tray...", "Pull the lever.|Do nothing."]);
  const text = "You hear a strange sound coming from the central chamber.";
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, kind: "message", text, handled: false });
  assert.ok(f.messages.some((message) => message.text === `<col=ef1020>${text}</col>`));
});
/** Mourning's End Part II's temple shows the same panel: moves the player between the two, as a teleport does. */
function moveTo(f, at) {
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.setLocation(new h.core.Location(...at));
  h.ticks(f, 2); // one tick leaves the old area, the next enters the new one
  // The way into the library makes the player's copy of it; a login in it does the same.
  if (at[0] > 2500) PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
}
const temple = (f) => f.player.getAttribute("mournings-end-part-ii:light-puzzle").pillars;
function openTempleMirror(f) {
  moveTo(f, [1860, 4664, 0]);
  PM.emitObjectInteraction(objectEvent(f, h.core.CacheDefinitions.getLocId("mourning_temple_pillar_1_1"), [1860, 4665, 0],
    { clickType: 1, option: "Search" }));
  assert.equal(panel(f), true);
}
async function turnAndTakeLibraryMirror(f) {
  moveTo(f, [2623, 6117, 1]);
  use(f, "1_d_5", MIRROR, 1);
  await press(f, ROTATE);
  assert.equal(varbit(f, varbitId("1_d_5-1_e_5")), 4, "the library mirror turned");
  await press(f, REMOVE);
  assert.equal(standing(f, "1_d_5"), undefined);
  assert.equal(amount(f, MIRROR), 1);
}
async function turnTempleMirror(f) {
  openTempleMirror(f);
  const before = temple(f)["1_1"];
  await press(f, ROTATE);
  assert.notEqual(temple(f)["1_1"], undefined);
  assert.notEqual(temple(f)["1_1"], before, "the temple mirror turned");
}

for (const [order, steps] of [["temple then library", [turnTempleMirror, turnAndTakeLibraryMirror, turnTempleMirror]],
  ["library then temple", [turnAndTakeLibraryMirror, turnTempleMirror, turnAndTakeLibraryMirror]]]) {
  test(`${order}: each puzzle's panel answers for its own mirror only`, async (t) => {
    const f = actor(t, { seals: 3, items: [MIRROR] });
    h.quest("mournings_end_part_ii").setStage(f.player, h.quest("mournings_end_part_ii").completionValue);
    for (const step of steps) {
      // The other puzzle's mirrors stay as they were.
      const other = () => structuredClone((step === turnTempleMirror ? f.player.getAttribute(LIGHT) : f.player.getAttribute("mournings-end-part-ii:light-puzzle"))?.pillars ?? {});
      const kept = other();
      await step(f);
      assert.deepEqual(other(), kept);
    }
  });
}
