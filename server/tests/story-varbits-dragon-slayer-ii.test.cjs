// Run after `yarn build`: node --test tests/story-varbits-dragon-slayer-ii.test.cjs
//
// Dragon Slayer II's story varbits and the steps they belong to, on a real player: what the Quest Helper guide
// (DragonSlayerII, CryptPuzzle) reads to know which step comes next, and the places it sends the player to.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const D = "dragon-slayer-ii:";
const MAIN = 6104, ZEAH = 6105, KARAM = 6106, MORY = 6107, FREM = 6108, LATHAS = 6113, BRUNDT = 6114, AMIK = 6115, COORD = 6141;
const PIECES = Array.from({ length: 24 }, (_, index) => 6116 + index);
const STONEPLAQUE = 748;
let I, N, O;

before(async () => {
  h.key = "dragon_slayer_ii";
  await h.setup([[1792, 5184], [2048, 3904], [2112, 3840], [2240, 10432], [2240, 4032], [3200, 3456], [3392, 3392],
    [3456, 3392], [3520, 3392], [1472, 9920], [1536, 4864], [3520, 10432], [1472, 3520]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = h.core);
});
after(() => h.teardown());

const login = (f) => PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
function actor(t, options) {
  const f = h.actor(t, { done: [], at: [2070, 3909, 0], ...options });
  login(f);
  h.ticks(f, 2);
  return f;
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id) || 0;
const all = (f, ids) => ids.map((id) => varbit(f, id));
const attr = (f, key) => f.player.getAttribute(D + key);
const at = (f) => { const p = f.player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
const inside = ([x, y, z], [x1, x2, y1, y2, plane]) => x >= x1 && x <= x2 && y >= y1 && y <= y2 && z === plane;
/** Talk-to by packet, answering menus with the picks; returns the lines shown. */
async function talk(f, id, picks = []) {
  const cast = f.npcs.find((npc) => npc.getId() === id);
  if (cast) return h.converse(f, () => h.talk(f, cast), picks);
  const npc = h.spawn(f, id, at(f));
  const said = await h.converse(f, () => h.talk(f, npc), picks);
  h.core.World.getNpcs().remove(npc);
  f.npcs.splice(f.npcs.indexOf(npc), 1);
  return said;
}
function click(f, id, [x, y, z = 0], option = 1) {
  const area = f.player.getPrivateArea();
  const location = new h.core.Location(x, y, z);
  const object = area?.resolveObject?.(id, location) ?? new h.core.GameObject(id, location, 10, 0, area);
  const handled = PM.emitObjectInteraction({ player: f.player, object, objectId: id, clickType: option,
    definition: h.core.ObjectDefinition.forPlayer(id, f.player) ?? h.core.ObjectDefinition.forId(id), location: { x, y, z } });
  h.tick(f);
  return handled;
}
/** Shows the client nothing and logs in again: what comes back is what the login sends. */
function relog(f, ids) {
  for (const id of ids) f.player.getPacketSender().sendVarbit(id, 0);
  h.QuestRuntime.sendQuestVarps({ player: f.player });
  login(f);
}
function addQueuedNpcs(f) {
  const queue = h.core.World.getAddNPCQueue();
  for (const npc of queue.splice(0)) { h.core.World.getNpcs().add(npc); f.npcs.push(npc); }
}

test("the key hunt's saved progress is worked out for the guide and restored at login", (t) => {
  const f = actor(t, { stage: 8 });
  const ids = [KARAM, MORY, FREM];
  assert.deepEqual([varbit(f, MAIN), ...all(f, ids)], [125, 0, 0, 0]);
  const save = (values) => { for (const [key, value] of Object.entries(values)) f.player.setAttribute(D + key, value); relog(f, [MAIN, ...ids]); };
  save({ "ungael-trip": true, "morytania-step": 3 });
  assert.deepEqual(all(f, ids), [0, 35, 10]);
  save({ "ungael-visited": true, "morytania-step": 4 });
  assert.deepEqual(all(f, ids), [0, 40, 20]);
  save({ "vorkath-defeated": true, "morytania-step": 5, "locator-target": [3487, 3409] });
  assert.deepEqual([...all(f, ids), varbit(f, COORD)], [0, 50, 30, 10]);
  save({ "key-parts": 15 });
  assert.deepEqual([...all(f, ids), varbit(f, COORD)], [20, 55, 35, 0]);
  h.quest().setStage(f.player, 14);
  relog(f, [...ids, LATHAS, BRUNDT, AMIK, ...PIECES]);
  // The values every recorded finished account logs in with.
  assert.deepEqual(all(f, ids), [20, 55, 45]);
  assert.deepEqual(all(f, [LATHAS, BRUNDT, AMIK, ...PIECES]), Array(27).fill(1));
});

test("Dallas' introduction and each map piece he takes show in 6104 and the piece's own varbit", async (t) => {
  const f = actor(t, { stage: 5, items: [] });
  assert.equal(varbit(f, MAIN), 35);
  await talk(f, N.DALLAS_JONES, ["So how do we know which island to go to?"]);
  f.player.getDialogueManager().reset();
  h.MultiChatboxPrompt.clear?.(f.player);
  assert.equal(varbit(f, MAIN), 40);
  f.player.getInventory().adds(I.MAP_PIECE, 1);
  f.player.getInventory().adds(I.MAP_PIECE_24, 1);
  await talk(f, N.DALLAS_JONES);
  assert.deepEqual(all(f, PIECES), [1, ...Array(22).fill(0), 1]);
});

test("Reldo hears about the census before Sarah: 10, 15, then 25 once the book is handed over", async (t) => {
  const f = actor(t, { stage: 8, at: [3209, 3494, 0] });
  await talk(f, N.RELDO, ["Ask about Tristan."]);
  assert.equal(varbit(f, MORY), 10);
  f.player.setAttribute(`${D}morytania-step`, 2);
  f.player.getInventory().adds(I.VARROCK_CENSUS_RECORDS, 1);
  relog(f, [MORY]);
  assert.equal(varbit(f, MORY), 15);
  const said = await talk(f, N.RELDO, ["Ask about Tristan."]);
  assert.ok(said.some((line) => /Port Phasmatys/.test(line)), said.join("\n"));
  assert.equal(amount(f, I.VARROCK_CENSUS_RECORDS), 0);
  assert.equal(varbit(f, MORY), 25);
  const sent = f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === MORY).map(({ args }) => args[1]);
  assert.deepEqual(sent.slice(-2), [20, 25]);
  await talk(f, N.SARAH_6 ?? 8134);
  assert.equal(varbit(f, MORY), 35);
});

test("a lost locator orb is replaced, and a spot nobody can reach is given up for one the guide knows", async (t) => {
  const f = actor(t, { stage: 8, at: [3422, 3390, 0], done: ["animal_magnetism"], attributes: { [`${D}morytania-step`]: 5, [`${D}locator-target`]: [3422, 3364] } });
  const said = await talk(f, 4407, ["I need your help with a key piece."]);
  assert.ok(said.some((line) => /made a spare/.test(line)), said.join("\n"));
  assert.equal(amount(f, I.LOCATOR_ORB), 1);
  PM.emitItemAction({ player: f.player, itemId: I.LOCATOR_ORB, item: { getId: () => I.LOCATOR_ORB }, option: "Feel", clickType: 1, slot: 0 });
  const { ORB_SPOTS } = require("../plugins/quests/dragonslayerii/StoryVarbits.DragonSlayerII");
  const spot = ORB_SPOTS.find(({ tile }) => tile.join() === attr(f, "locator-target").join());
  assert.ok(spot);
  assert.equal(varbit(f, COORD), spot.coord);
});

test("Bob's dream: the vial, the hall behind the barrier, Robert, and the memories resumed by the brazier", async (t) => {
  const f = actor(t, { stage: 7, at: [2150, 3866, 0], attributes: { [`${D}dream-progress`]: 2 } });
  await talk(f, N.BOB_8, ["No thanks."]);
  assert.equal(amount(f, I.DREAM_VIAL_EMPTY_), 1);
  f.player.getInventory().deleteNumber(I.DREAM_VIAL_EMPTY_, 1);
  f.player.moveTo(new h.core.Location(2070, 3909, 0));
  h.ticks(f, 2);
  h.QuestRuntime.startTranscript(PM.createApi("StoryVarbitsTest"), f.player, N.BOB_8, "Dragon Slayer II", "robert-the-strong-using-the-potion-on-the-brazier");
  await h.converse(f, async () => h.tick(f), ["Yes."]);
  addQueuedNpcs(f);
  const DREAM = [1815, 1833, 5196, 5232, 2]; // the guide's zone
  assert.ok(inside(at(f), DREAM), at(f).join());
  assert.equal(varbit(f, MAIN), 110);
  const cast = f.npcs.filter((npc) => npc.getLocation().getZ() === 2).map((npc) => [npc.getId(), npc.getLocation().getX(), npc.getLocation().getY()]);
  assert.deepEqual(cast.filter(([id]) => id !== N.NOT_BOB), [[N.BOB_9, 1824, 5209], [N.ROBERT_THE_STRONG_2, 1824, 5224]]);

  await talk(f, N.BOB_9);
  assert.equal(varbit(f, MAIN), 111);
  assert.equal(click(f, O.ENERGY_BARRIER_5, [1823, 5213, 2]), true);
  assert.equal(at(f)[1], 5214, "through the barrier to the guardian");

  // Leaving needs no second potion.
  f.player.moveTo(new h.core.Location(2070, 3909, 0));
  h.ticks(f, 2);
  assert.equal(attr(f, "instance-area") ?? null, null);
  await talk(f, N.BOB_8, ["Yes."]);
  addQueuedNpcs(f);
  assert.ok(inside(at(f), DREAM));

  const robert = attr(f, "instance-boss");
  PM.emitNpcDeath({ killer: f.player, npc: robert });
  assert.deepEqual(at(f), [2074, 3912, 0]);
  assert.equal(varbit(f, MAIN), 120);
  f.player.getDialogueManager().reset(); // walked off in the middle of it
  h.ticks(f, 2);
  assert.equal(h.stage(f), 7);
  await talk(f, N.BOB_8);
  assert.equal(h.stage(f), 8);
  assert.equal(varbit(f, MAIN), 125);
});

test("Camorra's tomb: the inscription holds the guide's clues, and each bust is the one its label says", (t) => {
  const f = actor(t, { stage: 8, at: [1484, 3548, 0], attributes: { [`${D}kourend-crypt-ready`]: true } });
  click(f, O.CRYPT_ENTRANCE, [1483, 3548, 0]);
  const area = attr(f, "instance-area");
  const tile = (x, y) => { const spot = area.tile(x - 1472, y - 9920, 1); return [spot.getX(), spot.getY(), 1]; };
  f.player.setAttribute(`${D}kourend-crypt-order`, [I.AIVAS_BUST, I.TRISTAN_BUST, I.CAMORRA_BUST, I.ROBERT_BUST]);
  f.calls.length = 0;
  f.player.getPacketSender().sendVarbit(ZEAH, 5); // the tomb offers Inspect from 5
  click(f, 29901, tile(1503, 9938));
  const story = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >> 16 === STONEPLAQUE)
    .sort((a, b) => a.args[1] - b.args[1]).map(({ args }) => args[0]).join(" ");
  // CryptPuzzle's own phrases: north by home town, south by weapon, west by weapon.
  for (const clue of ["Zartharim sat at the north of the table", "opposite the one with the sword", "The one with an axe asked the"]) {
    assert.ok(story.includes(clue), `${clue}: ${story}`);
  }
  assert.equal(varbit(f, ZEAH), 25);
  // What the room shows in each place is what the cache's own bust there turns into.
  for (const [cacheBust, x, y] of [[29902, 1500, 9936], [29903, 1507, 9936], [29904, 1507, 9941], [29905, 1500, 9941]]) {
    const shown = h.core.ObjectDefinition.forPlayer(cacheBust, f.player);
    assert.equal(shown.getInteractions()[0], "Take");
    const [ax, ay, az] = tile(x, y);
    const overlay = area.puzzleObjects.find((object) => object.getLocation().getX() === ax && object.getLocation().getY() === ay && object.getLocation().getZ() === az);
    assert.equal(overlay.getId(), shown.id, `bust ${cacheBust}`);
  }
  click(f, 29905, tile(1500, 9941));
  assert.equal(amount(f, I.AIVAS_BUST), 1);
});

test("the Ungael laboratory: in by its cave, a lever that shows pulled for as long as the door is open, and out", (t) => {
  const f = actor(t, { stage: 8, at: [2247, 4078, 0], attributes: { [`${D}vorkath-defeated`]: true } });
  assert.equal(varbit(f, FREM), 30);
  click(f, O.CAVE_62, [2248, 4077, 0]);
  const area = attr(f, "instance-area");
  const tile = (x, y) => { const spot = area.tile(x - 2248, y - 10448, 0); return [spot.getX(), spot.getY(), 0]; };
  assert.deepEqual(at(f), tile(2259, 10482));
  const route = new h.core.RsmodRouteFinding().findRoute({ level: 0, srcX: at(f)[0], srcY: at(f)[1], srcSize: 1,
    destX: tile(2260, 10463)[0], destY: tile(2260, 10463)[1], privateArea: area, moveNear: false });
  assert.equal(route.success, true, "the lever can be walked to");
  const lever = () => area.lever?.getId();
  click(f, O.LEVER_55, tile(2260, 10464));
  assert.equal(lever(), O.LEVER_18);
  h.ticks(f, 32);
  assert.equal(lever(), O.LEVER_55, "it can be pulled again");
  click(f, O.LEVER_55, tile(2260, 10464));
  assert.equal(lever(), O.LEVER_18);
  click(f, O.STONE_CHEST_3, tile(2292, 10466));
  assert.deepEqual([amount(f, I.DRAGON_KEY_PIECE_3), amount(f, I.ANCIENT_KEY), varbit(f, FREM)], [1, 1, 35]);
  click(f, O.CAVE_ENTRANCE_61, tile(2257, 10481));
  assert.deepEqual(at(f), [2247, 4078, 0]);
});

test("the orb room behind the mithril door, and its lit heads, move the forge steps on", (t) => {
  const f = actor(t, { stage: 9, at: [1759, 5341, 1] });
  assert.equal(varbit(f, FREM), 35);
  f.player.moveTo(new h.core.Location(1555, 4876, 0));
  h.ticks(f, 2);
  assert.equal(varbit(f, FREM), 40);
  f.player.setAttribute(`${D}forge-heads`, 7);
  relog(f, [FREM]);
  assert.equal(varbit(f, FREM), 45);
});

test("the vault scene cut short starts again at the doors", async (t) => {
  const f = actor(t, { stage: 11, at: [3548, 10480, 0], attributes: { [`${D}lithkren-arrived`]: true } });
  const doors = () => PM.emitObjectInteraction({ player: f.player, object: new h.core.GameObject(O.ANCIENT_DOORS_3, new h.core.Location(3548, 10482, 0), 10, 0),
    objectId: O.ANCIENT_DOORS_3, clickType: 1, definition: h.core.ObjectDefinition.forId(O.ANCIENT_DOORS_3), location: { x: 3548, y: 10482, z: 0 } });
  doors();
  h.ticks(f, 2);
  assert.ok(h.shown(f), "the scene plays");
  f.player.getDialogueManager().reset();
  h.ticks(f, 2);
  await h.converse(f, async () => { doors(); h.tick(f); });
  assert.equal(varbit(f, MAIN), 155);
});

for (const king of ["King Lathas", "King Thoros"]) {
  test(`the leaders: Bob, King Roald, the other three with ${king}, the meeting and Bob again reach the fleet`, async (t) => {
    const f = actor(t, { stage: 11, at: [3222, 3474, 0], done: ["black_knights_fortress"], attributes: { [`${D}lithkren-arrived`]: true } });
    assert.equal(varbit(f, MAIN), 140);
    f.player.setAttribute(`${D}vault-scene-complete`, true);
    relog(f, [MAIN]);
    assert.equal(varbit(f, MAIN), 150);
    const outside = await talk(f, N.BOB_8);
    assert.ok(outside.some((line) => /may have a slight problem/.test(line)), outside.join("\n"));
    assert.ok(!outside.some((line) => /That is one big dragon/.test(line)), "only the part after the escape");
    assert.equal(varbit(f, MAIN), 155);

    await talk(f, N.KING_ROALD_3, ["Talk about something else."]);
    assert.equal(varbit(f, MAIN), 155, "another question wins nobody over");
    await talk(f, N.KING_ROALD_3, ["Talk about the dragon threat."]);
    assert.equal(varbit(f, MAIN), 160);
    await talk(f, 9263, ["Ask about the dragon threat."]);
    await talk(f, N.SIR_AMIK_VARZE_4, ["Talk about the dragon threat."]);
    assert.deepEqual([varbit(f, MAIN), ...all(f, [BRUNDT, AMIK, LATHAS])], [160, 1, 1, 0]);
    const said = await talk(f, king === "King Thoros" ? N.KING_THOROS : 9005, ["Talk about the dragon threat."]);
    assert.ok(said.some((line) => line.startsWith(king) && /We have no quarrel with Misthalin/.test(line)), said.join("\n"));
    assert.deepEqual([varbit(f, MAIN), varbit(f, LATHAS)], [161, 1]);

    const meeting = await h.converse(f, async () => click(f, O.DOOR_565, [3222, 3479, 0]), ["It's a good plan."]);
    assert.ok(meeting.some((line) => /Good luck to us all/.test(line)), meeting.join("\n"));
    assert.equal(h.stage(f), 12);
    assert.equal(varbit(f, MAIN), 170);
    assert.ok(f.calls.some(({ name, args }) => name === "sendVarbit" && args[0] === MAIN && args[1] === 165));
    assert.deepEqual(at(f), [3222, 3478, 0]);
  });
}

test("the king on Ardougne's throne answers for Ardougne: Lathas, or Thoros after Song of the Elves", async (t) => {
  const THREAT = "Talk about the dragon threat.", ARDOUGNE_KING = 9228;
  const said = async (king, done) => {
    const f = actor(t, { stage: 11, at: [3222, 3475, 0], attributes: { [D + "leaders"]: 16, [D + "vault-scene-complete"]: true } });
    for (const key of done) h.quest(key).setStage(f.player, h.quest(key).completionValue);
    h.ticks(f, 2);
    const roald = await talk(f, N.KING_ROALD_3, [THREAT]);
    const again = await talk(f, N.KING_ROALD_3, [THREAT]);
    const first = await talk(f, ARDOUGNE_KING, [THREAT]);
    const second = await talk(f, ARDOUGNE_KING, [THREAT]);
    f.player.setAttribute(D + "leaders", 31);
    f.player.moveTo(new h.core.Location(3222, 3475, 0));
    const meeting = await h.converse(f, () => h.clickObject(f, 32464, [3222, 3479]), ["It's a good plan."]);
    assert.equal(h.stage(f), 12);
    for (const line of [...roald, ...again, ...meeting]) assert.doesNotMatch(line, /Lathas\/Thoros/);
    const has = (lines, text) => lines.some((line) => line.includes(text));
    assert.ok(has(roald, `you will visit ${king}, Chieftain Brundt`));
    assert.ok(has(again, `Talk to ${king}, Chieftain Brundt`));
    assert.ok(first.at(-1).endsWith("I'll see you in Varrock."));
    assert.ok(has(meeting, `${king}: So we amass the fleets?`));
    return { roald, second, meeting, has };
  };
  const lathas = await said("King Lathas", ["regicide"]);
  assert.ok(lathas.has(lathas.roald, "I'm not sure if we want King Lathas on our side."));
  assert.ok(lathas.has(lathas.roald, "Enough. This enemy is threatening us directly"));
  assert.ok(lathas.has(lathas.meeting, "King Arthur: Careful Lathas."));
  const thoros = await said("King Thoros", ["regicide", "song_of_the_elves", "darkness_of_hallowvale"]);
  assert.ok(!thoros.has(thoros.roald, "I'm not sure if we want King Lathas"));
  assert.ok(thoros.has(thoros.roald, "This isn't like Morytania."));
  assert.ok(!thoros.has(thoros.meeting, "Careful Lathas."));
  assert.ok(thoros.has(thoros.meeting, "King Thoros: With our forces united"));
  assert.equal(thoros.second.at(-1), "PLAYER: Fair enough. I'll see you there.");
});
