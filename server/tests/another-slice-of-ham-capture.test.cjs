// Run after `yarn build`: node --test tests/another-slice-of-ham-capture.test.cjs
//
// Another Slice of H.A.M. against its public recordings (docs/quests/another-slice-of-ham/README.md): 70d and f46 are
// rsprox.com 70d75f90624e4db28046ffbd5c264556 and f46dc50168b44648b4c41aea7090c7d0. Real Player, PlayerSession and
// ClientConnection, the real plugins, cache and map; the clicks are packets and every tick is World.process. No client ran.
// The fixtures set the stage, the levels, the items and the starting tile by hand.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { StatementDialogue } = require("../dist/game/model/dialogues/entries/impl/StatementDialogue");
const Noticeboard = require("../plugins/skills/shootingstars/Noticeboard.ShootingStars");

const KEY = "quest.another_slice_of_ham.";
const REQUIRED = ["death_to_the_dorgeshuun", "giant_dwarf", "the_dig_site"];
const UR_TAG = 2315, TEGDAK = 5182, SCRIBE = 2302, OLDAK = 11398, MOSSFISTS = 5161, WARTFACE = 670;
const TROWEL = 676, BRUSH = 670, COINS = 995, MACE = 11061;
const FAR = [3222, 3218, 0];
let core;

before(async () => {
  Noticeboard.resetForTests(); // in memory, so a star landing writes no save
  h.key = "another_slice_of_ham";
  await h.setup([[2730, 5360], [2700, 5280], [2510, 5560], [2510, 5600], [2960, 3500], [2440, 5420], [3170, 3172], [3170, 9570], [2400, 5540], [2540, 5510], [2480, 5540], [2480, 5515], FAR], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function actor(t, { at, stage = 0, items = [], attributes = {}, level = 90 }) {
  const f = h.actor(t, { at, stage, items, done: REQUIRED, attributes: { "account:onboarded": true, ...Object.fromEntries(Object.entries(attributes).map(([key, value]) => [KEY + key, value])) } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.MAGIC, core.Skill.RANGED, core.Skill.PRAYER]) skills.setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  go(f, 2);
  return f;
}

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
const send = (f, packet) => f.connection.dispatch([packet]);
const stage = (f) => h.stage(f);
const count = (f, id) => f.player.getInventory().getAmount(id);
const box = (f) => h.shown(f)?.text ?? null;
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const pending = (f) => h.MultiChatboxPrompt.getPending(f.player);
const teleTo = (f, at) => f.player.moveTo(new core.Location(...at));
const place = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
function until(f, done, what, limit = 25) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks; the chat: ${box(f)}`); }

/** Continues the box that is up, or takes the option (its words, or a pattern) of the menu that is. */
function goOn(f, option = /./) {
  if (pending(f)) {
    const childIndex = pending(f).options.findIndex((text) => typeof option === "string" ? text === option : option.test(text)) + 1;
    return send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
  }
  const group = chatbox(f);
  return send(f, { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 });
}
/** Continues whatever is up until nothing is. */
async function hearOut(f, limit = 60) {
  for (let i = 0; i < limit && box(f); i++) { await goOn(f); go(f); }
  assert.equal(box(f), null, "heard out");
}
async function talkTo(f, id, tile) {
  const npc = f[id] ??= h.spawn(f, id, tile);
  go(f);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  until(f, () => box(f), "the first line");
}

/** Every talk that moves the quest on or hands something over: who, where, from what state, and the menu options it takes. */
const TALKS = {
  "Ur-tag's start": { npc: UR_TAG, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 0, picks: [/arguing/, "Yes."], to: 1 },
  "Alvijar's start": { npc: 5177, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 0, picks: ["Yes."], to: 1 },
  "Tegdak's tools": { npc: TEGDAK, by: [2511, 5568, 0], at: [2512, 5568, 0], stage: 1, to: 2 },
  "Tegdak and the last two finds": { npc: TEGDAK, by: [2511, 5568, 0], at: [2512, 5568, 0], stage: 2, items: [11050, 11058], attributes: { spots: 63, "handed-in": 4, delivered: 0b1111 }, to: 3 },
  "the scribe": { npc: SCRIBE, by: [2712, 5368, 1], at: [2713, 5368, 1], stage: 3, attributes: { "zanik-following": true }, to: 4 },
  "Oldak": { npc: OLDAK, by: [2704, 5368, 0], at: [2705, 5368, 0], stage: 4, attributes: { "zanik-following": true }, to: 5 },
  "the generals' price for a lost mace": { npc: WARTFACE, by: [2956, 3512, 0], at: [2957, 3512, 0], stage: 8, items: [], coins: 1000, attributes: { "received-mace": true }, picks: [/rescue Zanik/, /^Fair/], to: 8 },
  "the sergeants": { npc: MOSSFISTS, by: [3170, 3173, 0], at: [3171, 3173, 0], stage: 8, items: [MACE], attributes: { "received-mace": true }, to: 9 },
};
TALKS["the sergeants, Slimetoes first"] = { ...TALKS["the sergeants"], npc: 5162 };
const held = (f) => [TROWEL, BRUSH, COINS, MACE, 11050, 11058, 10972].map((id) => count(f, id)).join();

async function begin(t, talk) {
  const f = actor(t, talk);
  if (talk.coins) f.player.getInventory().adds(COINS, talk.coins);
  await talkTo(f, talk.npc, talk.by);
  return f;
}
/** Plays on through `boxes` boxes or menus; how many there were. */
async function read(f, talk, boxes = Infinity) {
  const picks = [...(talk.picks ?? [])];
  let read = 0;
  for (; read < Math.min(boxes, 100) && (box(f) || pending(f)); read++) {
    await goOn(f, pending(f) ? picks.shift() : undefined);
    go(f);
    f.nextPick = picks[0];
    if (!box(f) && !pending(f)) go(f, 3);
  }
  return read;
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: the talk ends for a player who has been moved away, at every box`, async (t) => {
    const whole = await begin(t, talk);
    const boxes = await read(whole, talk);
    until(whole, () => stage(whole) === talk.to, "the stage it leads to");
    assert.ok(boxes >= 4, `${boxes} boxes`);
    // A long talk is cut at its last boxes, where its stages and items are.
    for (let cut = Math.max(0, boxes - 14); cut < boxes; cut++) {
      const f = await begin(t, talk);
      await read(f, talk, cut);
      if (!box(f) && !pending(f)) continue;
      const was = [stage(f), held(f)];
      teleTo(f, FAR);
      await goOn(f, pending(f) ? f.nextPick ?? talk.picks?.[0] : undefined);
      go(f, 4);
      assert.deepEqual([stage(f), held(f)], was, `box ${cut}: nothing more comes of it`);
      assert.equal(box(f), null, `box ${cut}: the talk is closed`);
      assert.deepEqual(place(f), FAR);
    }
  });
}

test("another feature's box, or the bank, over a talk ends it and stays; a Continue on that box is its own", async (t) => {
  const talk = TALKS["Tegdak's tools"];
  const f = await begin(t, talk);
  await read(f, talk, 5);
  assert.equal(box(f), "Okay.");
  StatementDialogue.send(f.player, "Somebody else's box.");
  await goOn(f);
  go(f, 3);
  assert.deepEqual([stage(f), count(f, TROWEL)], [1, 0]);

  const banker = await begin(t, talk);
  await read(banker, talk, 5);
  banker.player.getBank(0).open();
  go(banker, 2);
  assert.ok(banker.player.getInterfaceId() > 0, "the bank is open");
  assert.deepEqual([stage(banker), count(banker, TROWEL), box(banker)], [1, 0, null]);
});

test("the quest and its message start on Alvijar's answer, not on the Yes (70d t491-502, f46 t416-427)", async (t) => {
  for (const name of ["Ur-tag's start", "Alvijar's start"]) {
    const talk = TALKS[name], f = await begin(t, talk);
    const boxes = [];
    for (const picks = [...talk.picks]; boxes.length < 30 && (box(f) || pending(f));) {
      boxes.push([box(f), stage(f), f.messages.filter(({ text }) => /new quest/.test(text)).length]);
      await goOn(f, pending(f) ? picks.shift() : undefined);
      go(f);
    }
    assert.deepEqual(boxes.slice(-3), [
      ["I'd love to help!", 0, 0],
      ["Splendid! The path to the train tunnel is in the south-west of the city.", 0, 0],
      ["Perhaps now we can get this finished quickly and get on with laying the tracks.", 1, 1],
    ]);
  }
});

const TABLE = [2513, 5558], SPOT = [23290, 2513, 5563], ARTEFACT = 11049, SHARD = 11048;
const useOnLoc = (f, itemId, objectId, [x, y], slot = f.player.getInventory().getSlotForItemId(itemId)) =>
  send(f, { type: "item_on_object", objectId, x, y, itemId, slot, widgetId: 149 << 16 });

test("brushing requires the original find and a brush at the last tick", async (t) => {
  for (const change of ["replace", "lose brush"]) {
    const f = actor(t, { at: [2513, 5560, 0], stage: 2, items: [TROWEL, BRUSH, ARTEFACT, ARTEFACT], attributes: { spots: 1 } });
    await useOnLoc(f, ARTEFACT, 23305, TABLE, 2);
    until(f, () => f.animations.some(({ id }) => id === 6217), "the brush");
    go(f, 9);
    const pack = f.player.getInventory();
    if (change === "replace") pack.swap(2, 3);
    else pack.deleteAtSlot(1, 1);
    go(f, 2);
    assert.deepEqual([count(f, ARTEFACT), count(f, SHARD)], [2, 0], change);
  }
});

test("a find is brushed for ten ticks before the clean one takes its place (70d t651-661, f46 t596-606)", async (t) => {
  const brushed = (f) => f.animations.filter(({ id }) => id === 6217);
  const brushing = async () => {
    const f = actor(t, { at: [2513, 5560, 0], stage: 2, items: [TROWEL, BRUSH, ARTEFACT], attributes: { spots: 1 } });
    await useOnLoc(f, ARTEFACT, 23305, TABLE);
    until(f, () => brushed(f).length, "the brush");
    return f;
  };
  const f = await brushing(), from = brushed(f)[0].tick;
  assert.ok(f.messages.some(({ tick, text }) => tick === from && text === "You clean the find with your brush."));
  await useOnLoc(f, ARTEFACT, 23305, TABLE);
  go(f, 9);
  assert.deepEqual([count(f, ARTEFACT), count(f, SHARD)], [1, 0]);
  go(f);
  assert.deepEqual([f.tick - from, count(f, ARTEFACT), count(f, SHARD), brushed(f).length], [10, 0, 1, 1]);
  assert.equal(f.player.getInventory().getItems()[2].getId(), SHARD, "in the find's own slot");

  const away = await brushing();
  teleTo(away, FAR);
  const walked = await brushing();
  await send(walked, { type: "move", worldX: 2513, worldY: 5562, modifierFlags: 0, run: false });
  const moved = await brushing(), items = moved.player.getInventory().getItems();
  [items[2], items[5]] = [items[5], items[2]];
  const dead = await brushing();
  dead.player.setHitpoints(0);
  dead.player.appendDeath();
  for (const [what, player] of Object.entries({ teleported: away, "swapped away": moved, dead })) {
    go(player, 14);
    assert.equal(count(player, SHARD), 0, what);
  }
  assert.equal(count(walked, SHARD), 0, "walked off");
  assert.equal(count(walked, ARTEFACT), 1);
  await useOnLoc(walked, ARTEFACT, 23305, TABLE);
  go(walked, 20);
  assert.equal(count(walked, SHARD), 1, "and can be brushed again");
});

const FOLLOWER = 5147, SPHERE = 10972;
const follower = (f) => [...core.World.getNpcs()].find((npc) => npc?.getId() === FOLLOWER && npc.isRegistered() && npc.getOwner?.() === f.player);
/** What the player and the quest's NPCs do, noted as it happens: [tick, who, what, id, delay]. */
function watchActs(f, npc) {
  f.acts ??= [];
  const who = npc ? npc.getId() : "player", mobile = npc ?? f.player;
  for (const [method, of] of [["performAnimation", (a) => a.getId()], ["performGraphic", (g) => g?.getId()], ["forceChat", (text) => text]]) {
    const original = mobile[method].bind(mobile);
    mobile[method] = (what, ...rest) => { f.acts.push([f.tick, who, of(what), what?.getDelay?.() ?? 0]); return original(what, ...rest); };
  }
}

test("Zanik is the player's follower as she says she comes along (70d t998, f46 t942)", async (t) => {
  const talk = TALKS["Tegdak and the last two finds"], f = await begin(t, talk);
  for (let i = 0; i < 40 && !box(f).startsWith("It's covered in symbols"); i++) { await goOn(f); go(f); }
  assert.equal(Boolean(follower(f)), false);
  await goOn(f);
  go(f);
  assert.equal(box(f).startsWith("Sure thing!"), true);
  assert.ok(follower(f), "with the line, not after it");
  await goOn(f);
  go(f, 3);
  assert.equal([...core.World.getNpcs()].filter((npc) => npc?.getId() === FOLLOWER && npc.getOwner?.() === f.player).length, 1);
});

async function toTheVillage(t) {
  const f = await begin(t, TALKS.Oldak);
  watchActs(f);
  watchActs(f, follower(f));
  watchActs(f, f[OLDAK]);
  for (let i = 0; i < 20 && !box(f).startsWith("Thanks Oldak!"); i++) { await goOn(f); go(f); }
  await goOn(f);
  go(f);
  return f;
}

test("Oldak's sphere: one to come back with, twelve ticks to the village and Zanik's line as the view returns (70d t1240-1257, f46 t1212-1230)", async (t) => {
  const f = await toTheVillage(t), from = f.tick;
  assert.deepEqual([stage(f), count(f, SPHERE), box(f)], [5, 1, null]);
  assert.deepEqual(f.acts, [[from, "player", 1034, 22], [from, "player", 6064, 22], [from, FOLLOWER, 1034, 0], [from, FOLLOWER, 6084, 0]]);
  await send(f, { type: "interface_close" });
  go(f, 11);
  assert.deepEqual(place(f), [2705, 5368, 0]);
  go(f);
  assert.deepEqual(place(f), [2960, 3502, 0]);
  go(f, 4);
  assert.equal(box(f), null);
  go(f);
  assert.equal(box(f), "Ow, my eyes...");
  assert.equal(follower(f).getLocation().getX(), 2959, "she stands beside the player");
  // The rest of it, heard out: no cry over the player's head, the words are in the chat.
  const heard = [];
  for (let i = 0; i < 20 && box(f); i++) { heard.push(box(f)); await goOn(f); go(f); }
  assert.deepEqual(heard.slice(4, 6).map((line) => line.slice(0, 6)), ["Aaaah!", "Sorry "]);
  assert.deepEqual(f.acts.filter(([, who]) => who === OLDAK), [], "what Oldak says to himself is his own");
  assert.equal(f.acts.filter(([, who, what]) => who === "player" && what === "Aaaah!").length, 0);
});

test("a player who walks off during Zanik's lines falls there and then with a cry (70d t1258, f46 t1232)", async (t) => {
  const f = await toTheVillage(t);
  go(f, 17);
  assert.equal(box(f), "Ow, my eyes...");
  f.acts.length = 0;
  await send(f, { type: "move", worldX: 2958, worldY: 3504, modifierFlags: 0, run: false });
  go(f, 3);
  assert.equal(box(f), null);
  assert.deepEqual(f.acts.filter(([, who]) => who === "player").map(([, , what]) => what), ["Aaaah!", 3640]);

  const gone = await toTheVillage(t);
  go(gone, 17);
  gone.acts.length = 0;
  teleTo(gone, FAR);
  go(gone, 3);
  assert.deepEqual(gone.acts.filter(([, who]) => who === "player"), [], "not somewhere else");
});

/** Every chat head sent: [head NPC (0: the player), animation, words]. */
function watchHeads(f) {
  f.heads = [];
  const sender = f.player.getPacketSender();
  const wrap = (name, note) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { note(...args); return original(...args); };
  };
  let id = 0;
  wrap("sendNpcHeadOnInterface", (npcId, widget) => { if (widget >>> 16 === 231) id = npcId; });
  wrap("sendInterfaceAnimation", (widget, animation) => {
    if (![217, 231].includes(widget >>> 16)) return;
    f.heads.push([widget >>> 16 === 217 ? 0 : id, animation]);
  });
}
const DIG_ZANIK = 6284, ALVIJAR = 6282, SLIMETOES_HEAD = 6279, MOSSFISTS_HEAD = 6278;
/** The recorded heads of the lines each talk ends on, in their order. Those with the player's name are for one of nine letters. */
const HEADS = {
  "Ur-tag's start": [[ALVIJAR, 590], [UR_TAG, 591], [0, 554], [UR_TAG, 589], [ALVIJAR, 570], [ALVIJAR, 615], [UR_TAG, 590], [UR_TAG, 555],
    [0, 567], [UR_TAG, 569], [0, 567], [UR_TAG, 568], [ALVIJAR, 568]], // f46 t400-427, 70d t483-502; the first six: the private recording
  "Tegdak's tools": [[TEGDAK, 589], [0, 589], [TEGDAK, 567], [TEGDAK, 591], [TEGDAK, 589], [0, 588], [TEGDAK, 588]], // 70d t604-626, f46 t551-576
  "Tegdak and the last two finds": [[TEGDAK, 567], [DIG_ZANIK, 554], [TEGDAK, 576], [DIG_ZANIK, 567], [DIG_ZANIK, 590], [TEGDAK, 591], [TEGDAK, 568],
    [0, 588], [DIG_ZANIK, 554], [TEGDAK, 576], [0, 588], [TEGDAK, 554], [0, 588], [TEGDAK, 589], [TEGDAK, 591], [TEGDAK, 590], [FOLLOWER, 568]], // 70d t944-998, f46 t881-942
  "the scribe": [[SCRIBE, 588], [FOLLOWER, 568], [SCRIBE, 588], [0, 588], [FOLLOWER, 567], [SCRIBE, 606], [FOLLOWER, 589], [SCRIBE, 588], [SCRIBE, 589],
    [FOLLOWER, 610], [SCRIBE, 590], [0, 588], [SCRIBE, 589], [FOLLOWER, 567], [FOLLOWER, 594]], // 70d t1116-1166, f46 t1076-1132
  Oldak: [[OLDAK, 568], [FOLLOWER, 590], [OLDAK, 591], [0, 590], [OLDAK, 589], [OLDAK, 589], [FOLLOWER, 567]], // 70d t1209-1237, f46 t1177-1208
  "the sergeants": [[MOSSFISTS_HEAD, 554], [0, 588], [SLIMETOES_HEAD, 588], [MOSSFISTS_HEAD, 589], [SLIMETOES_HEAD, 588], [MOSSFISTS_HEAD, 589], [SLIMETOES_HEAD, 589]], // 70d t1724-1744
  "the sergeants, Slimetoes first": [[SLIMETOES_HEAD, 554], [0, 588], [MOSSFISTS_HEAD, 588], [SLIMETOES_HEAD, 589], [MOSSFISTS_HEAD, 588], [SLIMETOES_HEAD, 589], [MOSSFISTS_HEAD, 589]], // f46 t1755-1777
};

for (const [name, expected] of Object.entries(HEADS)) {
  test(`${name}: every line's head and its animation, as recorded`, async (t) => {
    const talk = TALKS[name], f = actor(t, talk);
    watchHeads(f);
    await talkTo(f, talk.npc, talk.by);
    await read(f, talk, expected.length + (talk.picks?.length ?? 0) + (name === "the scribe" || name === "Oldak" ? 1 : 0));
    assert.deepEqual(f.heads.slice(0, expected.length), expected);
  });
}

test("the scribe hears he with 568 or she with the default 589, both from Zanik 5147", async (t) => {
  for (const [look, word, animation] of [[0, "he", 568], [1, "she", 589]]) {
    const talk = TALKS["the scribe"], f = actor(t, talk);
    f.player.getAppearance().setLook(0, look);
    watchHeads(f);
    await talkTo(f, talk.npc, talk.by);
    await goOn(f);
    go(f);
    assert.ok(box(f)?.endsWith("Look what " + word + " dug up!"), box(f));
    assert.deepEqual(f.heads.at(-1), [5147, animation]);
  }
});

for (const change of ["move", "replace", "delete", "return", "keep"]) {
  test("Tegdak binds each offered find to its slot and object: " + change, async (t) => {
    const talk = TALKS["Tegdak and the last two finds"];
    const f = await begin(t, { ...talk, items: [11050, 11050, 11058] });
    const pack = f.player.getInventory(), other = pack.getItems()[1];
    if (change === "delete") pack.deleteAtSlot(0, 1);
    else if (change !== "keep") {
      pack.swap(0, 4);
      if (change === "replace") pack.swap(1, 0);
      if (change === "return") { go(f); pack.swap(4, 0); }
    }
    pack.refreshItems();
    if (change !== "keep") {
      const before = pack.getItems().slice();
      await goOn(f);
      go(f, 2);
      assert.equal(chatbox(f), -1, "no success line");
      assert.deepEqual([stage(f), f.player.getAttribute(KEY + "handed-in"), f.player.getAttribute(KEY + "delivered")], [2, 4, 15]);
      for (const [slot, item] of before.entries()) assert.equal(pack.getItems()[slot], item);
      await talkTo(f, talk.npc, talk.by);
    }
    await read(f, talk);
    assert.deepEqual([stage(f), count(f, 11050), count(f, 11058)], [3, change === "delete" ? 0 : 1, 0]);
    if (change === "keep") assert.equal(pack.getItems()[1], other);
  });
}

test("a name can take a line to one row more, and its head goes along (f46 t405, t1076)", async (t) => {
  for (const [name, at, called, head] of [["Ur-tag's start", 7, "Al", 554], ["the scribe", 0, "WWWWWWWWWWWW", 589]]) {
    const talk = TALKS[name], f = actor(t, talk);
    f.player.getDisplayName = () => called;
    watchHeads(f);
    await talkTo(f, talk.npc, talk.by);
    await read(f, talk, at + 2);
    assert.equal(f.heads[at][1], head);
  }
});

// ---- the village: the generals, the speech, the snipers and the kidnapping -------------------------------------------

const VILLAGE_FADE = { group: 174, script: 948 };
const copy = (f) => (f.player.getArea() instanceof core.TemplatedInstanceArea ? f.player.getArea() : null);
/** The player's tile in the map the copy is of. */
const at = (f) => { const l = copy(f) ? copy(f).toSource(f.player.getLocation()) : f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const put = (f, x, y, z = 0) => f.player.moveTo(copy(f).sourceTile(x, y, z));
const actorsOf = (f, ...ids) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered() && npc.getOwner?.() === f.player && ids.includes(npc.getId()));
const clickLoc = (f, id, x, y, z = 0) => { const tile = copy(f).sourceTile(x, y, z); return send(f, { type: "object_option", id, x: tile.getX(), y: tile.getY(), clickType: 1 }); };
/** What the player is sent of a scene: [tick, what, ...]. */
function watchScene(f) {
  f.sent = [];
  const sender = f.player.getPacketSender();
  const wrap = (name, note) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { const row = note(...args); if (row) f.sent.push([f.tick, ...row]); return original(...args); };
  };
  wrap("mountSubInterface", (_target, group, _type, options) => ["mount", group, options?.postScripts?.[0].args[1] ?? null]);
  wrap("closeSubInterface", (target) => target === ((161 << 16) | 1) && ["view cleared", 174]);
  wrap("sendCameraMoveTo", (_x, _y, height, rates) => ["camera", height, rates.rate, rates.rate2]);
  wrap("sendInterfaceScript", (id) => id === 6021 && ["draw distance", ...viewOf(f)]);
  wrap("sendCameraReset", () => ["camera back"]);
  wrap("sendProjectile", (_from, _to, _s, _e, id) => ["projectile", id]);
  wrap("sendSoundEffect", (id, _loops, delay) => ["sound", id, delay]);
  wrap("sendHideNpcOps", (hidden) => ["ops hidden", hidden]);
}
const sentAt = (f, what, id) => f.sent.filter((row) => row[1] === what && (id === undefined || row[2] === id)).map(([tick]) => tick);
/** Continues until the chat is on a line that starts so; the tick the Continue was read on. */
async function onTo(f, line, limit = 120) {
  let read = f.tick;
  for (let i = 0; i < limit && !box(f)?.startsWith(line); i++) {
    if (box(f) !== null && chatbox(f) >= 0) { await goOn(f); read = f.tick + 1; }
    go(f);
  }
  assert.ok(box(f)?.startsWith(line), `never "${line}"; the chat: ${box(f)}`);
  return read;
}
async function meetGenerals(t) {
  const f = actor(t, { at: [2957, 3511, 0], stage: 5, attributes: { "zanik-following": true } });
  go(f, 2);
  watchScene(f);
  const wartface = h.spawn(f, WARTFACE, [2958, 3511, 0]);
  go(f);
  await send(f, { type: "npc_option", index: wartface.getIndex(), clickType: 1 });
  until(f, () => copy(f), "the generals' copy");
  return f;
}

function viewOf(f) {
  const sender = f.player.getPacketSender();
  return [sender.getVarbit(4606), sender.getVarbit(18141), sender.getVarp(5589), sender.getVarp(5588)];
}

const drawChanges = (f) => f.sent.filter(([, what]) => what === "draw distance").map((row) => row.slice(2));

test("a statement during the generals' map wait survives the cancelled meeting", async (t) => {
  const f = await meetGenerals(t);
  assert.deepEqual(viewOf(f), [1, 1, 25, 1]);
  StatementDialogue.send(f.player, "Another conversation.");
  go(f, 12);
  assert.equal(chatbox(f), 229);
  assert.equal(copy(f), null);
  assert.deepEqual(viewOf(f), [0, 0, 0, 0]);
  assert.deepEqual(drawChanges(f), [[1, 1, 25, 1], [0, 0, 0, 0]]);
  await goOn(f);
  go(f);
  assert.equal(chatbox(f), -1);
});

for (const replacement of ["bank", "statement"]) {
  test("the building map preserves a replacement " + replacement + " into the sniper fight", async (t) => {
    const f = await SCENES["the building, before its map"](t);
    go(f);
    const old = copy(f), sender = f.player.getPacketSender();
    if (replacement === "bank") f.player.getBank(0).open();
    else f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new StatementDialogue(0, "Another conversation.")));
    const owner = sender.getChatboxOwner();
    for (let tick = 0; tick < 12; tick++) {
      go(f);
      if (replacement === "bank") assert.equal(f.player.getInterfaceId(), 12);
      else {
        assert.equal(chatbox(f), 229);
        assert.equal(sender.getChatboxOwner(), owner);
      }
    }
    assert.ok(copy(f) && copy(f) !== old);
    assert.deepEqual(at(f), [2441, 5427, 0]);
    if (replacement === "bank") await send(f, { type: "interface_close" });
    else await goOn(f);
    go(f);
    assert.equal(chatbox(f), -1);
    assert.equal(f.player.getInterfaceId(), -1);
    put(f, 2441, 5417);
    go(f, 2);
    await clickLoc(f, 23531, 2442, 5417);
    until(f, () => at(f)[2] === 2, "up the ladder after the interruption");
  });
}

function forceNorth(f) {
  const { TaskManager, ForceMovementTask, ForceMovement, Location } = core;
  TaskManager.submit(new ForceMovementTask(f.player, 3, new ForceMovement(f.player.getLocation().clone(), new Location(0, 1, 0), 0, 90, 0, -1)));
}

test("the speech and flashbang release to the village even after a pending forced step", async (t) => {
  for (const speech of [true, false]) {
    const f = speech ? await meetGenerals(t) : await kidnapping(t);
    await onTo(f, speech ? "Grubfoot! Tell people" : "Quick,");
    await goOn(f);
    go(f, speech ? 5 : 2);
    assert.ok(copy(f));
    forceNorth(f);
    go(f, 22);
    assert.deepEqual([place(f), stage(f), !!copy(f)], [[2957, 3507, 0], speech ? 5 : 7, false]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
});

// Five ticks is our local delay. Live orders the first line after map readiness, with variable latency.

test("the generals: each part waits for its map, and the view fades over the way to the speech (70d t1270-1275, f46 t1256-1458)", async (t) => {
  const f = await meetGenerals(t), from = f.tick;
  assert.equal(box(f), null);
  await send(f, { type: "interface_close" });
  until(f, () => box(f), "the first line");
  assert.deepEqual([f.tick - from, box(f), sentAt(f, "camera")], [5, "Who you?", [f.tick]]);
  assert.deepEqual(f.sent.find(([, what]) => what === "camera").slice(2), [450, 232, 232]);

  const generals = Object.fromEntries(actorsOf(f, 5149, 5150, 5151).map((npc) => [npc.getId(), npc]));
  const turned = [];
  for (const [id, npc] of Object.entries(generals)) {
    const face = npc.setPositionToFace.bind(npc);
    npc.setPositionToFace = (tile) => { const to = copy(f).toSource(tile); turned.push([Number(id), to.getX(), to.getY()]); return face(tile); };
  }
  let left = await onTo(f, "Goblins listen up!");
  assert.deepEqual(turned, [[5150, 2958, 3511], [5150, 2957, 3511], [5149, 2957, 3511], [5149, 2955, 3511], [5150, 2958, 3512], [5149, 2958, 3511]]);
  assert.deepEqual(f.sent.filter(([, what, group]) => what === "mount" && group === VILLAGE_FADE.group).map(([tick, , , alpha]) => [tick - left, alpha]), [[0, 255], [8, 0]]);
  assert.equal(f.tick - left, 8);
  assert.equal(actorsOf(f, 5152, 5153).length, 2);

  await onTo(f, "The goblins scatter");
  const speech = copy(f);
  assert.equal(stage(f), 5);
  await goOn(f);
  go(f);
  left = f.tick;
  assert.equal(stage(f), 6);
  assert.ok(copy(f) !== speech, "a fresh copy");
  assert.deepEqual([at(f), box(f)], [[2441, 5427, 0], null]);
  until(f, () => box(f), "Zanik behind the other building");
  assert.deepEqual([f.tick - left, box(f).slice(0, 14)], [5, "The shots came"]);
  await onTo(f, "Okay.");
  await goOn(f);
  go(f);
  assert.deepEqual(sentAt(f, "draw distance"), [from, f.tick]);
  assert.deepEqual(drawChanges(f), [[1, 1, 25, 1], [0, 0, 0, 0]]);
  assert.equal(sentAt(f, "camera back").at(-1), f.tick);
  const floor = core.ItemOnGroundManager.ownedBy(f.player.getUsername());
  assert.deepEqual(floor.map((item) => [item.getItem().getId(), item.getItem().getAmount(), item.getDespawnDelay()]), [[837, 1, 6000], [877, 50, 6000]], "laid once");
});

async function onTheTower(t, prayer) {
  const f = actor(t, { at: [2960, 3500, 0], stage: 6 });
  watchScene(f);
  watchActs(f);
  until(f, () => copy(f), "the fight");
  put(f, 2441, 5417);
  go(f, 2);
  f.areaSounds = [];
  const play = core.Sounds.playAreaSound;
  t.after(() => { core.Sounds.playAreaSound = play; });
  core.Sounds.playAreaSound = (options) => { f.areaSounds.push([f.tick, options.soundId, options.radius]); return play.call(core.Sounds, options); };
  if (prayer) for (const name of prayer) core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler[name]);
  await clickLoc(f, 23531, 2442, 5417);
  until(f, () => at(f)[2] === 2, "up the ladder");
  return f;
}

test("the snipers: the tick after the ladder, the shots three ticks later with their hits, every ten (f46 t1507-1541)", async (t) => {
  const f = await onTheTower(t), from = f.tick;
  const snipers = actorsOf(f, 5157, 5158);
  for (const npc of snipers) watchActs(f, npc);
  f.acts.length = 0;
  const health = f.player.getHitpoints();
  go(f, 24);
  const by = (id, what) => f.acts.filter(([, who, act]) => who === id && act === what).map(([tick]) => tick - from);
  assert.deepEqual([by(5157, 6143), by(5158, 1162)], [[1, 11, 21], [1, 11, 21]]);
  assert.deepEqual([sentAt(f, "projectile", 1051), sentAt(f, "projectile", 130)].map((ticks) => ticks.map((tick) => tick - from)), [[4, 14, 24], [4, 14, 24]]);
  assert.deepEqual(f.areaSounds.filter(([, id]) => id === 155).map(([tick, , radius]) => [tick - from, radius]), [[1, 10], [11, 10], [21, 10]]);
  assert.deepEqual(f.acts.filter(([, who, act]) => who === "player" && act === f.player.getBlockAnim()).map(([tick, , , delay]) => [tick - from, delay]),
    [4, 4, 14, 14, 24, 24].map((tick) => [tick, 20]));
  const hurt = f.sent.filter(([, what, id]) => what === "sound" && id >= 518 && id <= 521);
  assert.deepEqual(hurt.map(([tick, , , delay]) => [tick - from, delay]), [4, 4, 14, 14, 24, 24].map((tick) => [tick, 20]));
  go(f);
  const lost = health - f.player.getHitpoints();
  assert.ok(lost >= 5 && lost <= 24, `six hits of 1 to 4: ${lost}`);
});

test("the snipers: a prayer against one takes its hits, with the block's sound; behind the crate nothing lands (f46 t1509-1511)", async (t) => {
  const f = await onTheTower(t, ["PROTECT_FROM_MISSILES"]);
  go(f, 5);
  assert.deepEqual(f.sent.filter(([, what, id]) => what === "sound" && id === 511).length, 1);
  await clickLoc(f, 23533, 2444, 5416, 2);
  go(f, 4);
  const health = f.player.getHitpoints();
  go(f, 20);
  assert.ok(f.player.getHitpoints() >= health, "hidden");
});

async function kidnapping(t) {
  const f = await onTheTower(t);
  for (const npc of actorsOf(f, 5157, 5158)) { npc.setHitpoints(0); core.World.getNpcs().remove(npc); }
  until(f, () => box(f) === "Sigmund!", "the kidnapping");
  return f;
}

test("the kidnapping: Sigmund and Zanik trade blows, the flashbang goes off behind an empty box, and the view returns with the map (f46 t1582-1672)", async (t) => {
  const f = await kidnapping(t), from = f.tick;
  const [zanik] = actorsOf(f, 5140), [bandit] = actorsOf(f, 5139);
  watchActs(f, zanik);
  watchActs(f, bandit);
  f.areaSounds.length = 0;
  go(f, 16);
  const by = (id, what) => f.acts.filter(([, who, act]) => who === id && act === what).map(([tick]) => tick - from);
  assert.deepEqual([by(5140, 6007), by(5139, 390)], [[1, 5, 9, 13], [3, 7, 11, 15]]);
  assert.deepEqual(f.areaSounds.filter(([, id]) => id === 24 || id === 2500).map(([tick, id]) => [tick - from, id]), [[2, 24], [3, 2500], [6, 24], [7, 2500], [10, 24], [11, 2500], [14, 24], [15, 2500]]);
  assert.equal(bandit.getHitpoints(), bandit.getDefinition().getHitpoints(), "he blocks her");
  assert.ok(zanik.getHitpoints() > 0);

  await onTo(f, "Quick,");
  assert.equal(zanik.getInteractingMobile()?.getId(), 5139);
  assert.equal(bandit.getInteractingMobile()?.getId(), 5140);
  await goOn(f);
  go(f);
  const thrown = f.tick;
  assert.deepEqual(by(5139, 4069), [thrown - from]);
  assert.equal(zanik.getInteractingMobile(), null);
  assert.equal(bandit.getInteractingMobile(), null);
  assert.deepEqual([chatbox(f), sentAt(f, "mount", 173)], [229, []]);
  go(f, 2);
  assert.deepEqual([chatbox(f), sentAt(f, "mount", 173), sentAt(f, "sound", 3578)], [231, [f.tick], [f.tick]]);
  assert.ok(zanik.isRegistered());
  assert.deepEqual(by(5140, 6008).filter((tick) => tick >= thrown - from), [thrown - from + 2]);
  assert.equal(actorsOf(f, 5160).length, 0);
  go(f, 2);
  assert.equal(actorsOf(f, 5160).length, 1, "Zanik in front of him");

  f.player.setRunning(true);
  await onTo(f, "What happen?");
  assert.deepEqual(at(f), [2446, 5420, 0], "at a run, for a player who runs");
  await onTo(f, "You rescue Chosen");
  assert.deepEqual([stage(f), count(f, MACE)], [8, 1]);
  await goOn(f);
  go(f);
  const left = f.tick;
  go(f, 3);
  assert.deepEqual(viewOf(f), [1, 1, 25, 1]);
  assert.deepEqual([place(f), f.player.getMovementQueue().isMovementBlocked()], [[2957, 3507, 0], true]);
  await send(f, { type: "interface_close" });
  go(f, 4);
  assert.deepEqual(viewOf(f), [1, 1, 25, 1]);
  go(f);
  assert.deepEqual(viewOf(f), [0, 0, 0, 0]);
  assert.deepEqual(sentAt(f, "draw distance"), [from, left + 8]);
  assert.equal(sentAt(f, "camera back").at(-1), left + 8);
  assert.deepEqual([sentAt(f, "mount", 174).at(-1) - left, sentAt(f, "ops hidden", false).at(-1) - left], [8, 8]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  go(f, 2);
  assert.deepEqual(sentAt(f, "draw distance"), [from, left + 8, left + 10]);
  assert.deepEqual(drawChanges(f), [[1, 1, 25, 1], [0, 0, 0, 0], [0, 0, 0, 0]]);
});

test("a cutscene holds Escape, a tab's click and a walk, and a logout or a real death in the fight lets go of everything", async (t) => {
  const f = await kidnapping(t);
  for (const packet of [{ type: "interface_close" }, { type: "move", worldX: 0, worldY: 0, modifierFlags: 0, run: false },
    { type: "widget_action", widgetId: 216 << 16, groupId: 216, childId: 2, slot: 0, buttonNum: 1, opId: 1 }]) {
    await send(f, packet);
    go(f, 3);
    assert.equal(box(f), "Sigmund!", packet.type);
  }
  const killed = await onTheTower(t);
  killed.player.setHitpoints(0);
  killed.player.appendDeath();
  until(killed, () => !copy(killed), "the respawn", 30);
  go(killed, 8);
  assert.deepEqual([stage(killed), killed.player.getMovementQueue().isMovementBlocked()], [6, false]);
  assert.ok(killed.player.getHitpoints() > 0);
});

// ---- the tunnel and the tracks ------------------------------------------------------------------------------------------

const GUARD = 5141, SLIMETOES = 5162, HOLE = [3171, 9569, 0];
const whereIs = (f, npc) => { const l = copy(f).toSource(npc.getLocation()); return [l.getX(), l.getY()]; };
const climb = (f, objectId) => h.PM.emitCustomEvent("ladders:climb", { player: f.player, object: new core.GameObject(objectId, f.player.getLocation().clone(), 10, 0, null), objectId, clickType: 1, handled: false });
const has = (f, who, what) => f.acts.filter(([, npc, act]) => npc === who && act === what).map(([tick]) => tick);

/** Down the hole, and the talk there read at two ticks a line. The tick of the guard's first step back is `f.ran`. */
async function intoTunnel(t) {
  const f = actor(t, { at: HOLE, stage: 9, attributes: { "received-mace": true } });
  watchActs(f);
  watchScene(f);
  climb(f, 23282);
  f.climbed = f.tick;
  until(f, () => copy(f), "the tunnel");
  f.arrived = f.tick;
  until(f, () => chatbox(f) >= 0, "the guard's line");
  f.shown = f.tick;
  f.ran = f.shown + 4;
  [f.guard] = actorsOf(f, GUARD);
  watchActs(f, f.guard);
  go(f, 3);
  for (let i = 0; i < 4; i++) { await goOn(f); go(f); }
  assert.equal(box(f), null);
  f.sergeants = actorsOf(f, MOSSFISTS, SLIMETOES);
  for (const npc of [...f.sergeants, ...actorsOf(f, GUARD).filter((npc) => npc !== f.guard)]) watchActs(f, npc);
  return f;
}
async function order(f, option) {
  const mossfists = f.sergeants.find((npc) => npc.getId() === MOSSFISTS);
  await send(f, { type: "npc_option", index: mossfists.getIndex(), clickType: 1 });
  until(f, () => pending(f), "his menu");
  await goOn(f, option);
  go(f);
  await hearOut(f);
}
const toTick = (f, tick) => go(f, tick - f.tick);
const door = (f) => { go(f); return clickLoc(f, 23378, 2399, 5542); };

test("a tunnel map wait leaves a new statement or item box usable and the ladder free", async (t) => {
  for (const group of [229, 193]) {
    const f = actor(t, { at: HOLE, stage: 9, attributes: { "received-mace": true } });
    climb(f, 23282);
    go(f, 5);
    assert.ok(copy(f));
    assert.equal(chatbox(f), -1);
    if (group === 229) f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new StatementDialogue(0, "Another conversation.")));
    else core.ItemStatementDialogue.send(f.player, core.ItemIdentifiers.CHISEL, "Another item.");
    const owner = f.player.getPacketSender().getChatboxOwner();
    go(f, 22);
    assert.equal(chatbox(f), group);
    assert.equal(f.player.getPacketSender().getChatboxOwner(), owner);
    assert.equal(f.player.getPacketSender().getVarbit(542), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    await goOn(f);
    go(f);
    assert.equal(chatbox(f), -1);
    climb(f, 23377);
    go(f, 12);
    assert.deepEqual(place(f), HOLE);
  }
});

test("the tunnel: the guard runs back, calls the other, and they find the sergeant left behind on the recorded ticks (70d t1767-1847, f46 t1806-1888)", async (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const f = await intoTunnel(t);
  assert.deepEqual([f.arrived - f.climbed, f.shown - f.arrived], [3, 5]);
  await order(f, "One of you wait here");
  put(f, 2398, 5542);
  await door(f);
  toTick(f, f.ran + 18);
  assert.deepEqual(whereIs(f, f.guard), [2409, 5536]);
  go(f);
  assert.deepEqual([whereIs(f, f.guard), has(f, GUARD, "Goblins!")], [[2410, 5536], [f.tick]]);
  assert.equal(at(f)[0], 2400, "in the side room");
  const [second] = actorsOf(f, GUARD).filter((npc) => npc !== f.guard && whereIs(f, npc)[0] === 2411);
  toTick(f, f.ran + 24);
  assert.deepEqual(whereIs(f, f.guard), [2410, 5536]);
  go(f);
  assert.deepEqual([whereIs(f, f.guard), whereIs(f, second)], [[2409, 5537], [2411, 5536]]);
  go(f, 2);
  assert.deepEqual(whereIs(f, second), [2410, 5537]);
  toTick(f, f.ran + 39);
  assert.deepEqual([whereIs(f, f.guard), has(f, GUARD, "Goblin!")], [[2398, 5538], [f.tick]], "north past the corner first");
  toTick(f, f.ran + 80);
  const since = (ticks) => ticks.map((tick) => tick - f.ran);
  assert.deepEqual(since(has(f, GUARD, "Kill it!")), [41]);
  assert.deepEqual(since(has(f, SLIMETOES, 6154)), [56, 62, 68, 74, 80]);
  assert.deepEqual(since(has(f, GUARD, 390)), [57, 58, 62, 63, 67, 68, 72, 73, 77, 78]);
  assert.deepEqual(since(has(f, GUARD, "Die goblin!")), [57], "the second, a tick before he swings (f46 t1876)");
  assert.deepEqual(since(sentAt(f, "sound", 1980)), [57, 63, 69, 75], "each of the sergeant's blows as it lands");
});

test("a joining guard calls on the first guard's swing even four ticks from his own (feb24 t6456-6460)", async (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const f = await intoTunnel(t);
  await order(f, "One of you wait here");
  put(f, 2398, 5542);
  await door(f);
  toTick(f, f.ran + 56);
  const target = f.sergeants.find((npc) => npc.getId() === SLIMETOES);
  const joining = actorsOf(f, GUARD).find((npc) => npc !== f.guard && whereIs(f, npc)[1] > 5538);
  const [x, y] = whereIs(f, target);
  joining.moveTo(copy(f).sourceTile(x, y + 4, 0));
  go(f, 12);
  const first = f.ran + 57;
  assert.deepEqual(has(f, GUARD, "Die goblin!"), [first]);
  assert.deepEqual(has(f, GUARD, 390).slice(0, 2), [first, first + 4]);
});

test("the tunnel: the door closes behind the player, later when a sergeant follows, who comes through on the next two ticks (70d t1801-1805, t1847-1849)", async (t) => {
  const f = await intoTunnel(t);
  const mossfists = f.sergeants.find((npc) => npc.getId() === MOSSFISTS);
  await order(f, "One of you wait here");
  const doors = [];
  const add = core.ObjectManager.register;
  t.after(() => { core.ObjectManager.register = add; });
  core.ObjectManager.register = (object, ...rest) => { if ([23378, 23379].includes(object.getId())) doors.push([f.tick, object.getId()]); return add.call(core.ObjectManager, object, ...rest); };
  put(f, 2398, 5542);
  await door(f);
  until(f, () => at(f)[0] === 2399, "through the door");
  const inside = f.tick;
  go(f);
  assert.deepEqual(whereIs(f, mossfists), [2398, 5542]);
  go(f);
  assert.deepEqual(whereIs(f, mossfists), [2399, 5542]);
  go(f, 4);
  assert.deepEqual(doors.map(([, id]) => id), [23379, 23378]);
  assert.equal(doors[1][0] - doors[0][0], 4);
  assert.ok(Math.abs(inside - doors[0][0]) <= 1);
  await order(f, "Wait here");
  doors.length = 0;
  await door(f);
  go(f, 6);
  assert.equal(doors[1][0] - doors[0][0], 2);
  assert.equal(whereIs(f, mossfists)[0] >= 2399, true, "he stays in the room");
});

test("the tunnel: the third guard comes for a player along the corridor, and the last one is taken on at the corner (70d t1853-1939)", async (t) => {
  t.mock.method(Math, "random", () => 0.5);
  const f = await intoTunnel(t);
  const varbit = (id) => f.player.getPacketSender().getVarbit(id);
  await order(f, "One of you wait here");
  put(f, 2400, 5542);
  toTick(f, f.ran + 75);
  put(f, 2398, 5538);
  go(f, 2);
  assert.equal(varbit(3559), 0);
  put(f, 2400, 5538);
  go(f);
  assert.equal(varbit(3559), 1);
  const from = f.tick, before = new Set(actorsOf(f, GUARD));
  go(f, 2);
  const [third] = actorsOf(f, GUARD).filter((npc) => !before.has(npc));
  assert.deepEqual(whereIs(f, third), [2412, 5527]);
  go(f);
  assert.deepEqual([f.tick - from, whereIs(f, third)], [3, [2412, 5528]]);

  put(f, 2400, 5542);
  toTick(f, from + 60);
  const [last] = actorsOf(f, GUARD).filter((npc) => whereIs(f, npc)[1] === 5527);
  const mossfists = f.sergeants.find((npc) => npc.getId() === MOSSFISTS);
  mossfists.moveTo(copy(f).sourceTile(2408, 5537, 0));
  put(f, 2410, 5537);
  go(f, 2);
  assert.deepEqual(has(f, MOSSFISTS, "Die pink human!"), []);
  put(f, 2411, 5537);
  go(f);
  const met = f.tick;
  assert.deepEqual(has(f, MOSSFISTS, "Die pink human!"), [met]);
  go(f, 8);
  assert.deepEqual([whereIs(f, mossfists), whereIs(f, last)], [[2412, 5532], [2412, 5531]]);
  assert.deepEqual(has(f, MOSSFISTS, 6154), [met + 5]);
});

const SIGMUND = [5142, 5143, 5144, 5145, 5146];
const sigmund = (f) => actorsOf(f, ...SIGMUND)[0];

/** Down the far ladder with the mace in hand, to the tick the player has their controls back. */
async function toTheTracks(t, { seen = false } = {}) {
  const f = actor(t, { at: HOLE, stage: 9, items: [MACE], attributes: { "received-mace": true, "sigmund-exposed": seen } });
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(MACE, 1));
  core.WeaponInterfaceManager?.assign?.(f.player);
  watchActs(f);
  watchScene(f);
  if (!seen) {
    climb(f, 23282);
    until(f, () => copy(f), "the tunnel");
    until(f, () => chatbox(f) >= 0, "the guard's line");
    go(f, 3);
    for (let i = 0; i < 4; i++) { await goOn(f); go(f); }
    put(f, 2413, 5527);
    climb(f, 23376);
    f.climbed = f.tick;
    until(f, () => copy(f)?.getName().includes("railway"), "the tracks");
    f.arrived = f.tick;
    until(f, () => box(f), "Sigmund's speech");
    f.shown = f.tick;
    await hearOut(f);
  } else {
    climb(f, 23282);
    until(f, () => copy(f), "the tracks");
  }
  f.free = f.tick;
  watchActs(f, sigmund(f));
  return f;
}

test("Sigmund: his speech waits for the tracks' map; he swings three ticks after it, and turns to each prayer on the swing itself (70d t1941-1984, f46 t2005-2051)", async (t) => {
  const f = await toTheTracks(t);
  assert.deepEqual([f.arrived - f.climbed, f.shown - f.arrived], [3, 5]);
  f.player.setAutoRetaliate(false);
  until(f, () => has(f, 5142, 390).length, "his first swing");
  assert.equal(has(f, 5142, 390)[0] - f.free, 3);
  assert.equal(sentAt(f, "sound", 2500).at(-1), f.tick, "his sword");
  const swings = [];
  const animate = f.player.performAnimation;
  f.player.performAnimation = (animation) => { swings.push([f.tick, animation.getId()]); return animate(animation); };
  await send(f, { type: "npc_option", index: sigmund(f).getIndex(), clickType: 2 });
  until(f, () => sigmund(f).getNpcTransformationId() === 5143 || sigmund(f).getId() === 5143, "Protect from Melee");
  const swing = swings.find(([, id]) => id !== f.player.getBlockAnim());
  assert.deepEqual([swing?.[0], has(f, 5142, "Saradomin protect me from melee!").concat(has(f, 5143, "Saradomin protect me from melee!"))], [f.tick, [f.tick]]);
  const health = sigmund(f).getHitpoints();
  go(f, 6);
  assert.equal(sigmund(f).getHitpoints(), health, "and takes nothing");
});

for (const reflect of ["handleRecoil", "handleVengeance"]) {
  test("Sigmund leaves once and the rescue works after " + reflect + " during his special line", async (t) => {
    const f = await toTheTracks(t, { seen: true });
    t.mock.method(Math, "random", () => 0.01);
    const boss = sigmund(f);
    await send(f, { type: "npc_option", index: boss.getIndex(), clickType: 2 });
    until(f, () => boss.getId() === 5143, "Protect from Melee");
    f.player.setSpecialPercentage(100);
    core.CombatSpecial.activate(f.player);
    until(f, () => box(f)?.startsWith("What's happening?"), "the special");
    boss.setHitpoints(1);
    core.CombatFactory[reflect](f.player, boss, 10);
    go(f, 42);
    assert.equal(stage(f), 10);
    assert.equal(boss.isRegistered(), false);
    assert.equal(f.acts.filter(([, , act]) => act === 691).length, 1);
    for (let i = 0; i < 12 && box(f); i++) { await goOn(f); go(f); }
    put(f, 2543, 5512);
    go(f);
    await clickLoc(f, 23284, 2542, 5512);
    until(f, () => box(f)?.includes("grand opening"), "rescue after reflection", 45);
  });
}

test("Sigmund: at the mace's special neither strikes until his line is continued, and beaten he is gone four ticks later (70d t1985-2044)", async (t) => {
  const f = await toTheTracks(t, { seen: true });
  t.mock.method(Math, "random", () => 0.01);
  watchHeads(f);
  await send(f, { type: "npc_option", index: sigmund(f).getIndex(), clickType: 2 });
  until(f, () => sigmund(f).getId() === 5143, "Protect from Melee");
  f.player.setSpecialPercentage(100);
  core.CombatSpecial.activate(f.player);
  until(f, () => box(f)?.startsWith("What's happening?"), "his prayer gone");
  assert.deepEqual([sigmund(f).getId(), f.heads.at(-1)], [5146, [5146, 598]]);
  const opened = f.tick;
  go(f, 12);
  assert.deepEqual([has(f, 5142, 390), has(f, 5146, 390)].flat().filter((tick) => tick > opened), []);
  assert.ok(box(f), "it is still up");
  await goOn(f);
  go(f);
  const on = f.tick;
  until(f, () => f.acts.some(([tick, who, act]) => who !== "player" && act === 390 && tick >= on), "his next swing", 12);
  assert.equal(f.tick - on, 3);

  const boss = sigmund(f);
  boss.setHitpoints(1);
  until(f, () => stage(f) === 10, "beaten", 60);
  const beaten = f.tick;
  assert.deepEqual([box(f).slice(0, 4), f.heads.at(-1)], ["Bah!", [5146, 615]]);
  go(f, 4);
  assert.deepEqual([boss.getId(), f.acts.filter(([, , act]) => act === 691).map(([tick]) => tick - beaten)], [716, [4]]);
  go(f, 6);
  assert.equal(boss.isRegistered(), false);
  // The rescue, and the opening once the station's map is there.
  until(f, () => !box(f) || (goOn(f), false), "his words heard", 12);
  put(f, 2543, 5512);
  go(f);
  await clickLoc(f, 23284, 2542, 5512);
  until(f, () => has(f, "player", 6209).length, "the ropes");
  const tug = f.tick;
  until(f, () => at(f)[0] === 2483, "the station", 40);
  assert.equal(f.tick - tug, 20);
  assert.equal(actorsOf(f, 5156).length, 0);
  go(f, 5);
  assert.equal(actorsOf(f, 5156, 5148).length, 2);
  assert.equal(box(f), null);
  go(f);
  assert.match(box(f), /grand opening/);
  await onTo(f, "Thank you, Ur-tag!");
  assert.ok(f.heads.some(([id, head]) => id === 5156 && head === 569));
  await goOn(f);
  go(f);
  assert.equal(stage(f), 11);
  const done = f.tick;
  until(f, () => f.player.getInterfaceId() === 153, "the scroll", 3);
  await send(f, { type: "interface_close" });
  until(f, () => !copy(f), "the real station", 6);
  assert.deepEqual([f.tick - done, place(f), f.player.getMovementQueue().isMovementBlocked()], [3, [2483, 5538, 0], true]);
  go(f, 5);
  assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), sentAt(f, "ops hidden", false).at(-1)], [false, f.tick]);
});

// ---- ways out of every scene (ours: no public recording leaves one) --------------------------------------------------

const EXITS = {
  "a real death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "being moved": (f) => teleTo(f, FAR),
  // As the world does it: their area first, then every plugin, then out of the world.
  "a logout": (f) => {
    f.player.getArea()?.leave(f.player, true);
    f.player.setArea(null);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    core.World.getPlayers().remove(f.player);
  },
};
const SCENES = {
  "the brush": async (t) => { const f = actor(t, { at: [2513, 5560, 0], stage: 2, items: [TROWEL, BRUSH, ARTEFACT], attributes: { spots: 1 } }); await useOnLoc(f, ARTEFACT, 23305, TABLE); go(f, 4); return f; },
  "Oldak's trip, on the way": async (t) => { const f = await toTheVillage(t); go(f, 6); return f; },
  "Oldak's trip, before the view returns": async (t) => { const f = await toTheVillage(t); go(f, 14); return f; },
  "the generals, before their first line": async (t) => { const f = await meetGenerals(t); go(f, 2); return f; },
  "the speech, before its map": async (t) => { const f = await meetGenerals(t); await onTo(f, "Grubfoot! Tell people"); await goOn(f); go(f, 5); return f; },
  "the building, before its map": async (t) => { const f = await meetGenerals(t); await onTo(f, "The goblins scatter"); await goOn(f); go(f, 3); return f; },
  "a sniper's shot in the air": async (t) => { const f = await onTheTower(t); go(f, 2); return f; },
  "the flashbang": async (t) => { const f = await kidnapping(t); await onTo(f, "Quick,"); await goOn(f); go(f, 2); return f; },
  "the way back to the real village": async (t) => { const f = await kidnapping(t); await onTo(f, "You rescue Chosen"); await goOn(f); go(f, 5); return f; },
  "the hole": async (t) => { const f = actor(t, { at: HOLE, stage: 9 }); watchScene(f); climb(f, 23282); go(f, 1); return f; },
  "the hole, before the tunnel's map": async (t) => { const f = actor(t, { at: HOLE, stage: 9 }); watchScene(f); climb(f, 23282); go(f, 5); return f; },
  "the tunnel": async (t) => { const f = await intoTunnel(t); go(f, 3); return f; },
  "thrown out of the tunnel": async (t) => { const f = await intoTunnel(t); put(f, 2412, 5529); until(f, () => f.messages.some(({ text }) => /thrown out/.test(text)), "caught"); go(f, 1); return f; },
  "the way up the tunnel's ladder": async (t) => { const f = await intoTunnel(t); climb(f, 23377); return f; },
  "the tracks, before the speech": async (t) => { const f = actor(t, { at: HOLE, stage: 9 }); f.player.setAttribute(KEY + "mace-special-used", true); h.quest().setStage(f.player, 10); climb(f, 23282); go(f, 5); return f; },
  "Sigmund's line after the special": async (t) => {
    const f = await toTheTracks(t, { seen: true });
    go(f, 4);
    await send(f, { type: "npc_option", index: sigmund(f).getIndex(), clickType: 2 });
    for (let i = 0; i < 200 && !box(f)?.startsWith("What's happening?"); i++) {
      f.player.setHitpoints(90);
      f.player.setSpecialPercentage(100);
      if (!f.player.isSpecialActivated()) core.CombatSpecial.activate(f.player);
      go(f);
    }
    assert.ok(box(f)?.startsWith("What's happening?"), "a special that landed");
    return f;
  },
};
test("a forced step cannot undo a tunnel exit, relocation or death but can land inside a live tunnel", async (t) => {
  for (const how of ["ladder", "move", "death", "stay"]) {
    const f = await intoTunnel(t), old = copy(f), [x, y, z] = place(f);
    forceNorth(f);
    if (how === "ladder") climb(f, 23377);
    if (how === "move") teleTo(f, FAR);
    if (how === "death") EXITS["a real death"](f);
    go(f, 22);
    assert.equal(old.contains(f.player.getLocation()), how === "stay", how);
    if (how === "stay") assert.deepEqual(place(f), [x, y + 1, z]);
    if (how === "move") assert.deepEqual(place(f), FAR);
    if (how === "ladder") assert.deepEqual(place(f), HOLE);
    if (how === "death") assert.ok(f.player.getHitpoints() > 0);
  }
});

for (const offset of [0, 1, 2]) {
  test("a copy step respects relocation on tick " + offset, async (t) => {
    const { AWAY, home } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
    for (const how of [0, 1, 2, "inside", "a real death", "a logout", "a teleport spell", "a teleport tablet"]) {
      const f = await intoTunnel(t), old = copy(f);
      const ids = core.ItemIdentifiers;
      for (const id of [ids.LUMBRIDGE_TELEPORT, ids.LAW_RUNE, ids.AIR_RUNE, ids.EARTH_RUNE]) {
        f.player.getInventory().adds(id, id === ids.LUMBRIDGE_TELEPORT ? 1 : 10);
      }
      // A forced move can block a new cast. Start the real teleport first and
      // arrange for it to land on each of the three ticks of the pending step.
      if (AWAY[how]) {
        await AWAY[how](f);
        go(f, (how === "a teleport spell" ? 3 : 4) - offset - 1);
      }
      forceNorth(f);
      go(f, offset);
      assert.ok(f.player.getForceMovement());
      if (typeof how === "number") teleTo(f, [3222, 3218, how]);
      else if (how === "inside") put(f, 2398, 5556);
      else if (EXITS[how]) EXITS[how](f);
      const destination = place(f);
      go(f);
      if (typeof how === "number" || how === "inside") assert.deepEqual(place(f), destination, String(how));
      if (AWAY[how]) assert.ok(home(f), how + " landed at " + place(f));
      go(f, 24);
      assert.equal(f.player.getForceMovement(), null);
      if (typeof how === "number" || how === "inside" || how === "a logout") assert.deepEqual(place(f), destination, String(how));
      else {
        assert.equal(old.contains(f.player.getLocation()), false, how);
        assert.ok(f.player.getHitpoints() > 0);
        assert.ok(home(f) && place(f)[2] === 0, how);
      }
    }
  });
}

for (const [scene, enter] of Object.entries(SCENES)) {
  test(`${scene}: a death, a move elsewhere or a logout lets go of the player`, async (t) => {
    for (const [how, leave] of Object.entries(EXITS)) {
      const f = await enter(t);
      const was = [stage(f), held(f)];
      leave(f);
      go(f, 30);
      const { player } = f, sender = player.getPacketSender();
      if (scene === "the way back to the real village") assert.deepEqual(viewOf(f), [0, 0, 0, 0], how);
      if (how === "being moved") assert.deepEqual(place(f), FAR, how);
      assert.equal(Boolean(copy(f)), false, how);
      assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${how}: free to walk`);
      assert.deepEqual([sender.getVarbit(542), sender.getVarbit(6719), sender.getVarbit(3558)], [0, 0, 0], `${how}: the cutscene, the minimap and hiding are over`);
      assert.equal(box(f), null, how);
      assert.deepEqual(actorsOf(f, ...SIGMUND, 5140, 5141, 5148, 5149, 5150, 5157, 5158, 5160, 5161, 5162), [], `${how}: nobody of the scene is left`);
      assert.equal(stage(f), was[0], how);
      if (how !== "a logout") {
        const views = f.sent?.filter(([, what, group]) => (what === "mount" && group === 174) || what === "view cleared") ?? [];
        assert.ok(!views.length || views.at(-1)[1] === "view cleared" || views.at(-1)[3] === 0, `${how}: the view is not left dark`);
      }
    }
  });
}

test("the generals sell no second mace to a player whose own lies in the bank (ours; Wiki: \"If the player lost the ancient mace\")", async (t) => {
  const talk = TALKS["the generals' price for a lost mace"];
  const f = actor(t, talk);
  f.player.getInventory().adds(COINS, 1000);
  f.player.getBank(0).add(new core.Item(MACE, 1), false);
  await talkTo(f, talk.npc, talk.by);
  await read(f, { picks: [/rescue Zanik/] });
  assert.deepEqual([box(f), count(f, MACE), count(f, COINS)], [null, 0, 1000]);
});

test("the tunnel: caught, the player is thrown out behind a dark view and gets up in the swamp; the ladder up takes a tick and no fade (feb24 t6464-6465)", async (t) => {
  const f = await intoTunnel(t);
  put(f, 2412, 5529);
  until(f, () => f.messages.some(({ text }) => text === "You are caught and thrown out of the tunnel."), "caught");
  const from = f.tick;
  until(f, () => !copy(f), "out");
  assert.deepEqual([f.tick - from, place(f)], [3, [3170, 3173, 0]]);
  go(f, 5);
  assert.deepEqual([sentAt(f, "mount", 174).at(-1), has(f, "player", 4191)], [f.tick, [f.tick]]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);

  const up = await intoTunnel(t);
  const views = sentAt(up, "mount", 174).length;
  climb(up, 23377);
  go(up);
  assert.deepEqual([Boolean(copy(up)), place(up)], [false, HOLE]);
  go(up, 6);
  assert.deepEqual([sentAt(up, "mount", 174).length, up.player.getMovementQueue().isMovementBlocked()], [views, false]);
});

test("completion sets Zanik and Grubfoot visibility flags, also after a login (70d t2104, f46 t2170)", (t) => {
  const f = actor(t, { at: [2745, 5353, 1], stage: 10 });
  const varbits = () => [3980, 13600].map((id) => f.player.getPacketSender().getVarbit(id));
  assert.deepEqual(varbits(), [0, 0]);
  h.quest().setStage(f.player, 11);
  assert.deepEqual(varbits(), [1, 1]);
  for (const id of [3980, 13600]) f.player.getPacketSender().sendVarbit(id, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(varbits(), [1, 1]);
  const next = h.quest("land_of_the_goblins");
  next.setStage(f.player, 2);
  assert.deepEqual(varbits(), [0, 0]);
  next.setStage(f.player, next.completionValue);
  assert.deepEqual(varbits(), [1, 0]);
});
