// Run after `yarn build`: node --test tests/story-varbits-song-of-the-elves.test.cjs
//
// Song of the Elves' story varbits and the steps they belong to, on a real player: the clan leaders' clues, Ysgawyn's
// trail, the children in the burning Lletya and the dwarven camp's holes (rsprox 236/911323 and 911325), and the Grand
// Library's portal, pack and seal progress.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const Q = "quest.song_of_the_elves.";
const SOTE = 9016, AMLODD = 9020, HEFIN = 9024, TRAIL = [9027, 9028, 9029, 9030, 9031, 9032], EOIN = 9033, IONA = 9034;
const HOLES = [9042, 9043, 9044, 9045, 9047, 9048, 9049];
const POTION = 23818, ORB = () => h.core.ItemIdentifiers.ORB_OF_LIGHT_5;

before(async () => {
  h.key = "song_of_the_elves";
  await h.setup([[2240, 3136], [2304, 3136], [2240, 3072], [2432, 6080], [2880, 6144], [2560, 6080], [2624, 6080],
    [2560, 6144], [2624, 6144], [3008, 4480]], { definitions: true });
});
after(() => h.teardown());

function actor(t, options) {
  const f = h.actor(t, { done: [], ...options });
  login(f);
  h.ticks(f, 2);
  return f;
}
const login = (f) => PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id) || 0;
const all = (f, ids) => ids.map((id) => varbit(f, id));
const at = (f) => { const p = f.player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
const put = (f, tile) => { f.player.moveTo(new h.core.Location(...tile)); h.ticks(f, 2); };
/** Shows the client nothing and logs in again: what comes back is what the login sends. */
function relog(f, ids) {
  for (const id of ids) f.player.getPacketSender().sendVarbit(id, 0);
  login(f);
}
const play = (f, variant, npcId = 1) => {
  require("../plugins/quests/QuestRuntime").startTranscript(PM.createApi("StoryVarbitsTest"), f.player, npcId, "Song of the Elves", variant);
  h.tick(f);
};
/** Continues, answering menus with the picks, until the line starts with `text`; returns the varbits just before it. */
async function until(f, text, ids, picks = []) {
  let last = all(f, ids);
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text)) return last;
    last = all(f, ids);
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, line.text.split("|").includes(picks[0]) ? picks.shift() : assert.fail(line.text));
    else await h.continueLine(f);
  }
  assert.fail(`"${text}" never came: ${JSON.stringify(f.said.slice(-4))}`);
}
/** Continues to the chat's end or its next menu. */
async function finish(f) {
  for (let i = 0; i < 80 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
}

test("Edmond's first talk raises 9016 to 6, 8 and 10 as those lines show (rsprox 236/911323 ticks 1196-1228)", async (t) => {
  const f = actor(t, { stage: 20, at: [2566, 3334, 0] });
  play(f, "making-a-knightly-disguise-talking-to-edmond-after-completing-the-disguise", h.core.NpcIdentifiers.EDMOND);
  assert.deepEqual(await until(f, "Well... She's right. The plague is a lie.", [SOTE]), [4]);
  assert.equal(varbit(f, SOTE), 6);
  assert.deepEqual(await until(f, "All the mourners are actually Iorwerth elves", [SOTE]), [6]);
  assert.equal(varbit(f, SOTE), 8);
  assert.deepEqual(await until(f, "My wife should be able to help you", [SOTE], ["How do I get this disguise?"]), [8]);
  assert.equal(varbit(f, SOTE), 10);
});

test("Elena asks for the acid at 22 as that line shows, also with the liquid already taken (tick 1407)", async (t) => {
  for (const [items, asked] of [[[], 22], [[23794], 24]]) {
    const f = actor(t, { stage: 30, at: [2572, 9714, 0], items, attributes: { "song-of-the-elves:elena-escape-progress": 20 } });
    await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.ELENA_2, [2573, 9714, 0]));
    assert.deepEqual(await until(f, "Thankfully it's pretty much essential", [SOTE]), [20]);
    assert.equal(varbit(f, SOTE), asked);
  }
});

test("Lady Hefin's clue, the hermit and her leaving raise 9024 as those lines show, and a relog keeps it", async (t) => {
  const f = actor(t, { stage: 150, at: [2353, 3172, 0] });
  play(f, "reporting-back-after-the-revelations-talking-to-baxtorian-after-the-meeting", h.core.NpcIdentifiers.BAXTORIAN);
  assert.deepEqual(await until(f, "The Hefin clan are our religious leaders.", [HEFIN], ["How do I find Lady Hefin?"]), [0]);
  assert.equal(varbit(f, HEFIN), 1);
  f.player.getDialogueManager().reset();
  play(f, "reporting-back-after-the-revelations-finding-lady-hefin", h.core.NpcIdentifiers.ELF_HERMIT);
  assert.deepEqual(await until(f, "Baxtorian? I see.", [HEFIN]), [1]);
  assert.equal(varbit(f, HEFIN), 2);
  relog(f, [HEFIN]);
  assert.equal(varbit(f, HEFIN), 2);
  await finish(f);
  assert.equal(varbit(f, HEFIN), 3);
});

test("Lord Amlodd's seed, its enchanting, his name and his journey raise 9020", async (t) => {
  const f = actor(t, { stage: 120, at: [2353, 3172, 0], attributes: { "song-of-the-elves:preparation-progress": 80 } });
  play(f, "preparing-to-enter-prifddinas-talking-to-arianwyn-and-baxtorian", h.core.NpcIdentifiers.BAXTORIAN);
  await finish(f);
  await h.choose(f, "How do I find Lord Amlodd?");
  await finish(f);
  assert.equal(varbit(f, AMLODD), 1);
  f.player.getDialogueManager().reset();
  play(f, "preparing-to-enter-prifddinas-finding-lord-amlodd-talking-to-eluned", h.core.NpcIdentifiers.ELUNED);
  await finish(f);
  await h.choose(f, "I have a seed from Baxtorian that I think needs enchanting.");
  await finish(f);
  assert.equal(varbit(f, AMLODD), 2);
  f.player.getDialogueManager().reset();
  f.player.setAttribute("quest.song_of_the_elves.valley-figure", true); // the enchanted seed has brought the player to the valley
  play(f, "preparing-to-enter-prifddinas-a-mysterious-figure", h.core.NpcIdentifiers.MYSTERIOUS_FIGURE);
  assert.deepEqual(await until(f, "So you are Lord Amlodd?", [AMLODD], ["Beautiful."]), [2]);
  assert.equal(varbit(f, AMLODD), 3);
  await finish(f);
  assert.equal(varbit(f, AMLODD), 4);
  relog(f, [AMLODD]);
  assert.equal(varbit(f, AMLODD), 4);
});

test("Ysgawyn's trail: Elena opens it, each Inspect shows the next footprints, and they go once he takes the player back", async (t) => {
  const f = actor(t, { stage: 150, at: [2325, 3152, 0], items: [ORB()], attributes: { [`${Q}recruited-elders`]: 3 } });
  play(f, "recovering-the-orb-talking-to-baxtorian-after-getting-the-orb", h.core.NpcIdentifiers.BAXTORIAN);
  await until(f, "I'm afraid not. Elena said", [SOTE]);
  assert.equal(varbit(f, SOTE), 134);
  f.player.getDialogueManager().reset();
  play(f, "recovering-the-orb-talking-to-elena", h.core.NpcIdentifiers.ELENA);
  assert.deepEqual(await until(f, "He only left recently", [SOTE], ["That's fair. Anyway, I wanted to ask you about Ysgawyn."]), [134]);
  assert.equal(varbit(f, SOTE), 136);
  f.player.getDialogueManager().reset();

  const clues = [[37292, 2302, 3195, [2303, 3195], "mushrooms have"], [37297, 2291, 3187, [2292, 3187], "rocks have"], [37296, 2277, 3184, [2277, 3185], "rock has"],
    [37301, 2269, 3164, [2270, 3164], "lamp has"], [37299, 2259, 3158, [2258, 3158], "mushrooms have"], [37297, 2244, 3170, [2244, 3169], "rocks have"]];
  for (const [index, [id, x, y, stand, what]] of clues.entries()) {
    put(f, [...stand, 0]);
    f.messages.length = f.animations.length = 0;
    await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
    for (let i = 0; i < 6 && !f.animations.length; i++) h.tick(f);
    assert.equal(f.animations[0]?.id, 5216, `clue ${index + 1}`);
    assert.equal(varbit(f, TRAIL[index]), 0, "not before the search is done");
    h.ticks(f, 3);
    assert.deepEqual(all(f, TRAIL), TRAIL.map((_, i) => i <= index ? 1 : 0));
    assert.equal(f.messages[0].text, `The ${what} been disturbed recently. Someone came this way.`);
    assert.equal(varbit(f, SOTE), 138);
  }
  relog(f, TRAIL);
  assert.deepEqual(all(f, TRAIL), [1, 1, 1, 1, 1, 1]);
  put(f, [2254, 3168, 0]);
  PM.emitPlayerProcess({ player: f.player });
  assert.equal(varbit(f, SOTE), 140);
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, kind: "message", stepId: "XhOxpi", text: "You return to Lletya." });
  assert.deepEqual(all(f, [...TRAIL, SOTE]), [0, 0, 0, 0, 0, 0, 142]);
  assert.deepEqual(at(f), [2910, 6174, 0], "the village under attack");
});

test("a clue out of its order isn't found", async (t) => {
  const f = actor(t, { stage: 150, at: [2277, 3185, 0], items: [ORB()], attributes: { [`${Q}ysgawyn-track-step`]: 1 } });
  await h.dispatch(f, { type: "object_option", id: 37296, x: 2277, y: 3184, clickType: 1 });
  h.ticks(f, 6);
  assert.deepEqual(all(f, TRAIL), [1, 0, 0, 0, 0, 0]);
});

test("Eoin and Iona are searched for in the burning Lletya, which a player in Lletya is taken to", async (t) => {
  const f = actor(t, { stage: 160, at: [2353, 3172, 0] });
  assert.deepEqual(at(f), [2910, 6174, 0]);
  h.tick(f);
  const mawrth = f.player.getAttribute("song-of-the-elves:lletya-mawrth-npc");
  assert.deepEqual([mawrth.getId(), mawrth.getLocation().getX(), mawrth.getLocation().getY()], [8927, 2911, 6175]);
  await h.clickObject(f, 35873, [2916, 6166]);
  assert.equal(h.shown(f).text, "What's happening? Where's mummy?");
  assert.deepEqual(all(f, [EOIN, IONA, SOTE]), [1, 0, 144]);
  f.player.getDialogueManager().reset();
  await h.dispatch(f, { type: "object_option", id: 8744, x: 2911, y: 6168, clickType: 1 });
  for (let i = 0; i < 15 && at(f)[2] !== 1; i++) h.tick(f);
  assert.equal(at(f)[2], 1, "the ladder leads up");
  await h.clickObject(f, 35875, [2915, 6164]);
  assert.equal(h.shown(f).text, "Are you okay?");
  assert.deepEqual(all(f, [EOIN, IONA, SOTE]), [1, 1, 146]);
  f.player.getDialogueManager().reset();
  relog(f, [EOIN, IONA]);
  assert.deepEqual(all(f, [EOIN, IONA]), [1, 1]);

  put(f, [2882, 6200, 0]);
  await h.dispatch(f, { type: "object_option", id: 8742, x: 2881, y: 6199, clickType: 1 });
  for (let i = 0; i < 10 && at(f)[0] > 2400; i++) h.tick(f);
  assert.deepEqual(at(f), [2304, 3192, 0], "the tree gate leads out");
  h.tick(f);
  assert.equal(mawrth.isRegistered(), false);
});

test("the camp's holes open with Elena's potions, are filled one by one, and go after Baxtorian's talk", async (t) => {
  const f = actor(t, { stage: 180, at: [2445, 6092, 0], attributes: { [`${Q}camp-baxtorian-briefed`]: true } });
  assert.deepEqual(all(f, [SOTE, ...HOLES]), [166, 0, 0, 0, 0, 0, 0, 0]);
  await h.talk(f, Array.from(h.core.World.getNpcs()).find((npc) => npc?.getId() === h.core.NpcIdentifiers.ELENA_3));
  await until(f, "Here's the explosives.", [SOTE], ["Baxtorian said you had an idea to help our defence."]);
  assert.deepEqual(all(f, [SOTE, ...HOLES]), [167, 1, 1, 1, 1, 1, 1, 1]);
  await finish(f);
  assert.equal(amount(f, POTION), 7);
  f.player.getDialogueManager().reset();

  const tiles = [[2457, 6109], [2459, 6114], [2456, 6119], [2452, 6122], [2450, 6127], [2444, 6129], [2439, 6126]];
  for (const [index, [x, y]] of tiles.entries()) {
    put(f, [x, y - 1, 0]);
    if (index === 1) {
      const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === POTION);
      await h.dispatch(f, { type: "item_on_object", objectId: 37312, x, y, itemId: POTION, slot, widgetId: 149 << 16 });
      for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
    } else await h.clickObject(f, 37311 + index, [x, y]);
    assert.equal(h.shown(f)?.text, "You place the potion in the hole and gently cover the top with dirt.", `hole ${index + 1}`);
    assert.deepEqual(all(f, HOLES), HOLES.map((_, i) => i <= index ? 2 : 1));
    assert.equal(varbit(f, SOTE), index === 6 ? 168 : 167);
    assert.equal(amount(f, POTION), 6 - index);
    f.player.getDialogueManager().reset();
  }
  relog(f, HOLES);
  assert.deepEqual(all(f, HOLES), [2, 2, 2, 2, 2, 2, 2]);
  play(f, "preparations-at-the-dwarf-camp-a-final-meeting", h.core.NpcIdentifiers.BAXTORIAN_2);
  await until(f, "Thank you friend.", []);
  assert.deepEqual(all(f, [SOTE, ...HOLES]), [170, 3, 3, 3, 3, 3, 3, 3]);
});

test("a finished quest's login shows the recorded last values", (t) => {
  const f = actor(t, { stage: 200, at: [2445, 3092, 0] });
  assert.deepEqual(all(f, [AMLODD, HEFIN, EOIN, IONA, ...HOLES, ...TRAIL]), [4, 3, 1, 1, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0]);
});

test("the library's portal leads out, and its pack holds a colour wheel for who has none", async (t) => {
  const f = actor(t, { stage: 130, at: [2622, 6117, 1], attributes: { [`${Q}library-seals`]: 1 } });
  await h.clickObject(f, 35077, [2621, 6118]);
  assert.equal(amount(f, 6638), 1);
  f.player.getDialogueManager().reset();
  await h.clickObject(f, 35077, [2621, 6118]);
  assert.equal(amount(f, 6638), 1);
  f.player.getDialogueManager().reset();
  put(f, [2623, 6090, 1]);
  await h.dispatch(f, { type: "object_option", id: 35075, x: 2623, y: 6088, clickType: 1 });
  for (let i = 0; i < 8 && at(f)[1] > 6000; i++) h.tick(f);
  assert.deepEqual(at(f), [2351, 3181, 0]);
});

test("a seal counts from the end of its memory: walking off before leaves it to be touched again", async (t) => {
  const f = actor(t, { stage: 130, at: [2622, 6134, 1] });
  const touch = () => h.clickObject(f, 35467, [2622, 6135]);
  await touch();
  assert.equal(varbit(f, SOTE), 92);
  f.player.getDialogueManager().reset();
  await touch();
  assert.deepEqual(await until(f, "Start with the Seal of Ithell", [SOTE]), [92]);
  assert.equal(varbit(f, SOTE), 94);
});