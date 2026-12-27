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
  for (; read < boxes && (box(f) || pending(f)); read++) {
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
    for (const picks = [...talk.picks]; box(f) || pending(f);) {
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
  for (const [method, of] of [["performAnimation", (a) => a.getId()], ["performGraphic", (g) => g.getId()], ["forceChat", (text) => text]]) {
    const original = mobile[method].bind(mobile);
    mobile[method] = (what, ...rest) => { f.acts.push([f.tick, who, of(what), what.getDelay?.() ?? 0]); return original(what, ...rest); };
  }
}

test("Zanik is the player's follower as she says she comes along (70d t998, f46 t942)", async (t) => {
  const talk = TALKS["Tegdak and the last two finds"], f = await begin(t, talk);
  for (let i = 0; i < 40 && !box(f).startsWith("It's covered in symbols"); i++) { await goOn(f); go(f); }
  assert.equal(follower(f), undefined);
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
  while (!box(f).startsWith("Thanks Oldak!")) { await goOn(f); go(f); }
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
  while (box(f)) { heard.push(box(f)); await goOn(f); go(f); }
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
  "the sergeants": [[SLIMETOES_HEAD, 554], [0, 588], [MOSSFISTS_HEAD, 588], [SLIMETOES_HEAD, 589], [MOSSFISTS_HEAD, 588], [SLIMETOES_HEAD, 589], [MOSSFISTS_HEAD, 589]], // f46 t1755-1777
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
