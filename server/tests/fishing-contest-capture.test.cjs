// Run after `yarn build`: node --test tests/fishing-contest-capture.test.cjs
//
// Fishing Contest against six public rsprox.com recordings on normal worlds, revision 243, each playing the whole quest:
// 4562c610668e49d4937365bd039b972d, 3c2b27edff574d7d80fbd9f9d85d1f32, 680ffe9f6eb74e66b30e63dae54e657b,
// 8fc558e67cb544009dd0cb5b1fbbb1ec, ec7fa7d835634213b7c09da477f02713 and 05c507c5bc7144168c29b7d8ffd5e6f5.
// Real client packets in, the server's own frames decoded out, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");

const NPC_NAME = (231 << 16) | 4;
const HEMENSTER = [2641, 3437], WOLF_MOUNTAIN = [2825, 3489];
const VARP_SMALL = 40, VARP_LARGE = 41, VARBIT = 42, SET_TEXT = 105, SET_ANIMATION = 114, CHAT = 120;

// The world writes each player's packets to the socket at the end of its tick.
const tick = h.tick;
h.tick = (f) => { tick(f); f.player.getSession().flushPackets(); };

before(async () => {
  h.key = "fishing_contest";
  await h.setup([HEMENSTER, WOLF_MOUNTAIN], { definitions: true });
});
after(h.teardown);

/** Splits what the server wrote to the socket into frames: [opcode, payload]. */
function frames(buffer) {
  const list = [];
  for (let at = 0; at < buffer.length;) {
    const opcode = buffer[at++];
    let size = SERVER_PACKET_LENGTHS[opcode];
    assert.notEqual(size, undefined, `opcode ${opcode}`);
    if (size === -1) size = buffer[at++];
    else if (size === -2) { size = buffer.readUInt16BE(at); at += 2; }
    list.push([opcode, buffer.subarray(at, at += size)]);
  }
  return list;
}

const text = (payload) => payload.toString("latin1").split("\0")[0];

/** Keeps what the client is sent, in order: { tick, kind, id, value }. */
function listen(f) {
  f.wire = [];
  const { channel } = f.player.getSession();
  channel.send = (data) => {
    for (const [opcode, p] of frames(Buffer.from(data))) {
      const add = (kind, id, value) => f.wire.push({ tick: f.tick, kind, id, value });
      if (opcode === VARP_SMALL) add("varp", p.readUInt16BE(0), p[2]);
      else if (opcode === VARP_LARGE) add("varp", p.readUInt16BE(0), p.readInt32BE(2));
      else if (opcode === VARBIT) add("varbit", p.readUInt16BE(0), p.readInt32BE(2));
      else if (opcode === SET_TEXT) add("text", p.readInt32BE(0), text(p.subarray(4)));
      else if (opcode === SET_ANIMATION) add("animation", p.readInt32BE(0), p.readInt16BE(4));
      else if (opcode === CHAT) add("chat", 0, p.toString("latin1"));
    }
    return true;
  };
}
const sent = (f, kind, id) => f.wire.filter((e) => e.kind === kind && (id === undefined || e.id === id)).map((e) => e.value);

/** A player with 20 Fishing at a stage of the quest. */
function actor(t, { stage = 0, items = [], at = [2641, 3436, 0], fishing = 20, coins = 0, attributes = {} } = {}) {
  const f = h.actor(t, { stage, items, at, attributes, done: [] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.FISHING, fishing);
  skills.setCurrentLevel(h.core.Skill.FISHING, fishing, false);
  if (coins) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, coins), false);
  h.tick(f);
  listen(f);
  return f;
}
const dwarf = (f, id) => h.spawn(f, id, [2825, 3489, 0]);
const beside = [2825, 3488, 0];
const held = (f, id) => f.player.getInventory().getAmount(id);

/** The menu picks that start the quest. */
const START = ["I was wondering what was down those stairs?", "Why not?", "If you were my friend I wouldn't mind it.",
  "Well, let's be friends!", "Yes."];

test("the chat box names the dwarf spoken to, in every talk of the quest", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  for (const [id, name] of [[N.VESTRI, "Vestri"], [N.AUSTRI, "Austri"]]) {
    for (const [stage, items, picks] of [[0, [], START], [1, [I.FISHING_PASS], []], [1, [], ["I need another competition pass."]],
      [4, [I.FISHING_TROPHY], []], [5, [], []]]) {
      const f = actor(t, { stage, items, at: beside });
      const npc = dwarf(f, id);
      await h.converse(f, () => h.talk(f, npc), picks);
      const names = sent(f, "text", NPC_NAME);
      assert.ok(names.length > 0, `${name}, stage ${stage}`);
      assert.deepEqual([...new Set(names)], [name], `stage ${stage}`);
      assert.ok(!sent(f, "chat").some((line) => line.includes("Vestri/Austri")), `chat history, stage ${stage}`);
    }
  }
});

/** Talks to a dwarf up to the box with the pass, and leaves it open. */
async function openPassBox(f, npc) {
  const picks = [...START];
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f)?.text !== "You got the Fishing Contest Pass!"; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f)?.text, "You got the Fishing Contest Pass!");
}
const startLines = (f) => sent(f, "chat").filter((line) => line.includes("You've started a new quest"));

// 4562c610 t532, 3c2b27ed t4664, 8fc558e6 t2581, ec7fa7d8 t8900, 680ffe9f t3050, 05c507c5 t12862.
test("the chat says the quest has started on the tick the pass is given", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  const f = actor(t, { at: beside });
  await openPassBox(f, dwarf(f, N.VESTRI));
  assert.deepEqual([startLines(f), held(f, I.FISHING_PASS)], [[], 0]);
  f.wire.length = 0;
  await h.continueLine(f);
  assert.equal(held(f, I.FISHING_PASS), 1);
  assert.equal(startLines(f).length, 1);
  assert.match(startLines(f)[0], /You've started a new quest: <col=[0-9a-f]{6}>Fishing Contest<\/col>/);
  const order = f.wire.filter((e) => (e.kind === "varp" && e.id === 11) || e.kind === "chat").map((e) => e.kind + (e.id || ""));
  assert.deepEqual(order.slice(0, 2), ["varp11", "chat"], "after the varp, before his last line");
  while (h.shown(f)) await h.continueLine(f);
  await h.converse(f, () => h.talk(f, f.npcs[0]));
  assert.equal(startLines(f).length, 1, "once");
});

test("no start line when the box is walked away from or there is no room for the pass", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  const walked = actor(t, { at: beside });
  await openPassBox(walked, dwarf(walked, N.VESTRI));
  await walked.connection.dispatch([{ type: "move", worldX: 2825, worldY: 3486, modifierFlags: 0 }]);
  h.ticks(walked, 4);
  assert.deepEqual([startLines(walked), h.stage(walked), held(walked, I.FISHING_PASS)], [[], 0, 0]);
  const full = actor(t, { at: beside, items: Array(28).fill(I.SPADE) });
  await openPassBox(full, dwarf(full, N.VESTRI));
  await h.continueLine(full);
  assert.deepEqual([startLines(full), h.stage(full)], [[], 0]);
});

// Wiki (Fishing Contest): 10 Fishing to start, boostable: no.
test("the start asks for 10 Fishing without boosts, and a drained level does not stop it", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I, Skill } = h.core;
  for (const [base, current, starts] of [[9, 12, false], [10, 5, true], [10, 10, true], [9, 9, false]]) {
    const f = actor(t, { at: beside, fishing: base });
    f.player.getSkillManager().setCurrentLevel(Skill.FISHING, current, true);
    const npc = dwarf(f, N.VESTRI);
    const said = await h.converse(f, () => h.talk(f, npc), START);
    assert.deepEqual([h.stage(f), held(f, I.FISHING_PASS)], starts ? [1, 1] : [0, 0], `${base}, now ${current}`);
    assert.equal(said.some((line) => line.endsWith("I'd rather not, thank you.")), !starts);
  }
});

test("a cast still looks at the current Fishing level", async (t) => {
  const { ItemIdentifiers: I, Skill } = h.core;
  const f = actor(t, { stage: 3, items: [I.FISHING_ROD, I.RED_VINE_WORM], at: [2638, 3444, 0] });
  f.player.getSkillManager().setCurrentLevel(Skill.FISHING, 9, true);
  const spot = h.spawn(f, 4080, [2637, 3444, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: 1 }]);
  h.ticks(f, 6);
  assert.equal(held(f, I.RAW_GIANT_CARP), 0);
  assert.ok(sent(f, "chat").some((line) => line.includes("You need a Fishing level of at least 10 to fish here.")));
});

const GARLIC_IN_PIPE = 2051, PAID = 2052, STRANGER_MOVED = 2054;
const PIPE = { objectId: 41, x: 2638, y: 3446 };
const CONTEST = [GARLIC_IN_PIPE, PAID, STRANGER_MOVED];
/** The contest's three varbits as this client last heard them. */
const contest = (f) => CONTEST.map((id) => sent(f, "varbit", id).at(-1) ?? 0);

async function stash(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === h.core.ItemIdentifiers.GARLIC);
  await f.connection.dispatch([{ type: "item_on_object", itemId: h.core.ItemIdentifiers.GARLIC, slot, widgetId: 149 << 16, ...PIPE }]);
  for (let i = 0; i < 12 && h.shown(f)?.text !== "You stash the garlic in the pipe."; i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "You stash the garlic in the pipe.");
}
const bonzo = (f) => h.spawn(f, h.core.NpcIdentifiers.BONZO, [2641, 3437, 0]);
const ENTER = "I'll enter the competition please.";
/** Continues lines and picks `picks` until the chat box shows `last`. */
async function until(f, last, picks = []) {
  for (let i = 0; i < 60 && h.shown(f)?.text !== last; i++) {
    if (!h.shown(f)) h.tick(f);
    else if (h.shown(f).who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f)?.text, last);
}
const PAID_BOX = "You pay Bonzo 5 coins.", WILLOW = "Your fishing competition spot is beside the willow tree.";

// Varp 12 in 4562c610 (t708, t750, t932, t1003) and 8fc558e6 (t2767, t2812, t3269, t3349).
test("paying, then the garlic, the trophy and the end each change the contest's varbits on their tick", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  const f = actor(t, { stage: 1, coins: 5, items: [I.FISHING_PASS, I.GARLIC, I.FISHING_ROD, I.RED_VINE_WORM, I.RED_VINE_WORM, I.RED_VINE_WORM] });
  await h.talk(f, bonzo(f));
  await until(f, "Marvelous!", [ENTER]);
  assert.deepEqual(contest(f), [0, 0, 0]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, PAID_BOX);
  assert.deepEqual(contest(f), [0, 1, 0]);
  await until(f, WILLOW);
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(2638, 3445, 0));
  h.tick(f);
  await stash(f);
  assert.deepEqual(contest(f), [0, 1, 0], "not before Continue");
  await h.continueLine(f);
  assert.deepEqual(contest(f), [1, 1, 1]);
  await until(f, "Your fishing competition spot is now beside the pipes.");
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(2638, 3444, 0));
  h.tick(f);
  await h.converse(f, () => h.talk(f, h.spawn(f, 4080, [2637, 3444, 0])));
  for (let i = 0; i < 60 && h.stage(f) < 4; i++) { if (h.shown(f)) await h.continueLine(f); else h.tick(f); }
  assert.equal(h.stage(f), 4);
  assert.deepEqual(contest(f), [1, 0, 1]);
  while (h.shown(f)) await h.continueLine(f);
  f.player.moveTo(new h.core.Location(...beside));
  h.tick(f);
  await h.talk(f, dwarf(f, N.VESTRI));
  for (let i = 0; i < 10 && h.stage(f) < 5; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 5);
  assert.deepEqual(contest(f), [0, 0, 1]);
});

// 3c2b27ed t5073 and t5082, ec7fa7d8 t9138 and t9147, 680ffe9f t3259 and t3269, 05c507c5 t13111 and t13121.
test("garlic before paying sets its own two varbits, and Pay adds the fee's", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const f = actor(t, { stage: 1, coins: 5, items: [I.FISHING_PASS, I.GARLIC], at: [2638, 3445, 0] });
  await stash(f);
  await h.continueLine(f);
  assert.deepEqual(contest(f), [1, 0, 1]);
  f.player.moveTo(new h.core.Location(2641, 3436, 0));
  h.tick(f);
  await h.talk(f, bonzo(f), 3);
  assert.equal(h.shown(f).text, "You pay Bonzo 5 coins to enter the competition.");
  assert.deepEqual(contest(f), [1, 1, 1]);
});

test("a login restores the contest's varbits, also for a save from before the garlic was kept", async (t) => {
  const garlic = { "fishing-contest:garlic-in-pipe": true };
  for (const [stage, attributes, want] of [[0, {}, [0, 0, 0]], [1, {}, [0, 0, 0]], [1, garlic, [1, 0, 1]], [2, {}, [0, 1, 0]],
    [3, {}, [1, 1, 1]], [4, {}, [1, 0, 1]], [5, {}, [0, 0, 1]]]) {
    const f = actor(t, { stage, attributes });
    assert.deepEqual(sent(f, "varbit", PAID), []);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.tick(f);
    assert.deepEqual(contest(f), want, `stage ${stage} ${JSON.stringify(attributes)}`);
  }
});

test("two entrants: one's garlic moves the Stranger on that player's client only", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const one = actor(t, { stage: 2, items: [I.FISHING_PASS, I.GARLIC], at: [2638, 3445, 0] });
  const two = actor(t, { stage: 2, items: [I.FISHING_PASS, I.GARLIC], at: [2639, 3445, 0] });
  await stash(one);
  await stash(two);
  await h.continueLine(one);
  h.tick(two);
  assert.deepEqual([contest(one), h.stage(one)], [[1, 1, 1], 3]);
  assert.deepEqual([sent(two, "varbit", STRANGER_MOVED), h.stage(two), held(two, I.GARLIC)], [[], 2, 1]);
  await h.continueLine(two);
  assert.deepEqual([contest(two), h.stage(two)], [[1, 1, 1], 3]);
});

test("the Stranger still talks once his varbit makes him the other of his two forms", async (t) => {
  for (const [stage, form] of [[2, 4070], [3, 4071]]) {
    const f = actor(t, { stage, at: [2631, 3436, 0] });
    const npc = h.spawn(f, 6185, [2631, 3435, 0]);
    assert.equal(npc.getContentId(f.player), form);
    await h.talk(f, npc);
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["Sinister Stranger", "..."]);
  }
});

const QUEST_VARP = 11;
/** The quest's varp on this client: what was sent since `f.wire` was last emptied. */
const stages = (f) => [...new Set(sent(f, "varp", QUEST_VARP))];
const PIPES = "Your fishing competition spot is now beside the pipes.";
const GO_TO_PIPES = "Hmm. You'd better go and take the area by the pipes then.";

// 4562c610 t708 (paid) to t722 (the box), 8fc558e6 t2767 to t2787: varp 11 goes from 1 to 2 with the box.
// Pay without the garlic is in no public recording: ours takes the same walk and box.
test("the quest's varp turns 2 with the willow box, by Talk-to and by Pay", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  for (const [option, box] of [[1, PAID_BOX], [3, "You pay Bonzo 5 coins to enter the competition."]]) {
    const f = actor(t, { stage: 1, coins: 5, items: [I.FISHING_PASS] });
    await h.talk(f, bonzo(f), option);
    await until(f, box, [ENTER]);
    assert.deepEqual([stages(f), held(f, I.COINS)], [[1], 0], "paid");
    for (let i = 0; i < 6 && h.shown(f); i++) await h.continueLine(f);
    const closed = f.tick;
    await until(f, WILLOW);
    assert.equal(f.tick - closed, 10, "ten ticks after his last line closes, as t2777 to t2787");
    assert.deepEqual(stages(f), [1, 2]);
    assert.equal(f.wire.findLast((e) => e.kind === "varp" && e.id === QUEST_VARP).tick, f.tick, "on the box's tick");
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(h.shown(f), null);
  }
});

// 3c2b27ed t5118, 680ffe9f t3302, ec7fa7d8 t9198, 05c507c5 t13160: from 1 straight to 3 with Bonzo's line.
test("with the garlic in the pipe already the varp goes from 1 to 3, on Bonzo's line about the pipes", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  for (const option of [1, 3]) {
    const f = actor(t, { stage: 1, coins: 5, items: [I.FISHING_PASS], attributes: { "fishing-contest:garlic-in-pipe": true } });
    await h.talk(f, bonzo(f), option);
    await until(f, GO_TO_PIPES, [ENTER]);
    assert.deepEqual(stages(f), [1, 3]);
    assert.equal(f.wire.findLast((e) => e.kind === "varp" && e.id === QUEST_VARP).tick, f.tick);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, PIPES);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(h.shown(f), null, "no willow box after it");
  }
});

test("walking off before the willow box keeps the fee, and the next step with Bonzo or at the willow brings the varp to 2", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const next = {
    talk: (f) => h.talk(f, f.npcs[0]),
    pay: (f) => h.talk(f, f.npcs[0], 3),
    async bait(f) {
      f.player.moveTo(new h.core.Location(2630, 3436, 0));
      h.tick(f);
      const spot = h.spawn(f, 4079, [2630, 3435, 0]);
      await f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: 1 }]);
      h.ticks(f, 5);
      assert.equal(held(f, I.RAW_SARDINE), 1);
    },
  };
  for (const [way, act] of Object.entries(next)) {
    const f = actor(t, { stage: 1, coins: 10, items: [I.FISHING_PASS, I.FISHING_ROD, I.RED_VINE_WORM] });
    await h.talk(f, bonzo(f));
    await until(f, PAID_BOX, [ENTER]);
    await h.continueLine(f);
    await f.connection.dispatch([{ type: "move", worldX: 2640, worldY: 3434, modifierFlags: 0 }]);
    h.ticks(f, 14);
    assert.deepEqual([stages(f), h.shown(f), held(f, I.COINS)], [[1], null, 5], way);
    await act(f);
    h.tick(f);
    assert.deepEqual([stages(f), held(f, I.COINS)], [[1, 2], 5], way);
  }
});

// The four garlic-first recordings never send 2. Leaving before the pipes line is in none of them.
test("with the garlic in first, leaving before Bonzo's line about the pipes never brings the varp to 2", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const between = {
    nothing: () => {},
    talk: (f) => h.converse(f, () => h.talk(f, f.npcs[0])),
    async bait(f) {
      f.player.moveTo(new h.core.Location(2630, 3436, 0));
      h.tick(f);
      const spot = h.spawn(f, 4079, [2630, 3435, 0]);
      await f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: 1 }]);
      h.ticks(f, 5);
      assert.equal(held(f, I.RAW_SARDINE), 1);
      f.player.moveTo(new h.core.Location(2641, 3436, 0));
      h.tick(f);
    },
    login: (f) => h.QuestRuntime.sendQuestVarps({ player: f.player }),
  };
  for (const option of [1, 3]) for (const [way, act] of Object.entries(between)) {
    const f = actor(t, { stage: 1, coins: 10, items: [I.FISHING_PASS, I.GARLIC, I.FISHING_ROD, I.RED_VINE_WORM], at: [2638, 3445, 0] });
    await stash(f);
    await h.continueLine(f);
    f.player.moveTo(new h.core.Location(2641, 3436, 0));
    h.tick(f);
    await h.talk(f, bonzo(f), option);
    await until(f, option === 1 ? PAID_BOX : "You pay Bonzo 5 coins to enter the competition.", [ENTER]);
    await h.continueLine(f);
    await f.connection.dispatch([{ type: "move", worldX: 2640, worldY: 3434, modifierFlags: 0 }]);
    h.ticks(f, 14);
    assert.deepEqual([stages(f), h.shown(f), held(f, I.COINS), contest(f)], [[1], null, 5, [1, 1, 1]], way);
    await act(f);
    h.tick(f);
    assert.deepEqual(stages(f), [1], `${way}, option ${option}`);
    await h.talk(f, f.npcs[0], 3);
    await until(f, GO_TO_PIPES);
    assert.deepEqual([stages(f), h.stage(f), held(f, I.COINS)], [[1, 3], 3, 5], `${way}, option ${option}`);
  }
});

test("a login keeps the varp at 1 between the fee and the box; a save that never had the wait stays at 2", async (t) => {
  for (const [attributes, want] of [[{ "fishing-contest:spot-pending": true }, 1], [{}, 2]]) {
    const f = actor(t, { stage: 2, attributes });
    h.QuestRuntime.sendQuestVarps({ player: f.player });
    h.tick(f);
    assert.deepEqual(sent(f, "varp", QUEST_VARP).at(-1), want);
  }
  const garlic = actor(t, { stage: 2, attributes: { "fishing-contest:spot-pending": true }, items: [h.core.ItemIdentifiers.GARLIC], at: [2638, 3445, 0] });
  await stash(garlic);
  await h.continueLine(garlic);
  assert.deepEqual([stages(garlic).at(-1), h.stage(garlic)], [3, 3]);
});

test("the wait for the willow box lets go of a player who teleports, dies, logs out, walks off or has tasks cancelled", async (t) => {
  const { ItemIdentifiers: I, NPC, TaskManager, TeleportHandler, TeleportType, Location } = h.core;
  const ways = {
    teleport: (f) => TeleportHandler.teleport(f.player, new Location(3222, 3218, 0), TeleportType.NORMAL, false),
    moved: (f) => f.player.moveTo(new Location(3222, 3218, 0)),
    death: (f) => f.player.setHitpoints(0),
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 2640, worldY: 3434, modifierFlags: 0 }]),
    cancelled: (f) => { TaskManager.cancelTasks(f.player.getIndex()); TaskManager.cancelTasks(f.player); },
    logout: (f) => h.core.World.getPlayers().remove(f.player),
  };
  let walked;
  for (const option of [1, 3]) for (const [way, leave] of Object.entries(ways)) for (const after of [1, 8]) {
    const f = actor(t, { stage: 1, coins: 5, items: [I.FISHING_PASS] });
    await h.talk(f, bonzo(f), option);
    for (let i = 0; i < 20 && !(h.stage(f) === 2 && !h.shown(f)); i++) {
      if (h.shown(f)?.who === "menu") await h.choose(f, ENTER);
      else await h.continueLine(f);
    }
    h.ticks(f, after);
    await leave(f);
    h.ticks(f, 15);
    const where = `${way}, option ${option}, tick ${after}`;
    assert.notEqual(h.shown(f)?.text, WILLOW, where);
    if (way === "cancelled") {
      // Nothing is left to end the pause, but no chat box is open and the next click ends it.
      await ways.walk(f);
      h.ticks(f, 5);
      assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], walked, where);
    }
    if (way === "walk") walked = [f.player.getLocation().getX(), f.player.getLocation().getY()];
    assert.equal(f.player.getDialogueManager().isActive(), false, where);
    assert.equal(stages(f).at(-1), 1, where);
    if (way === "death") f.player.setHitpoints(10);
    assert.equal(f.player.busy(), false, where);
    if (!["walk", "cancelled"].includes(way)) assert.equal(NPC.ownedBy(f.player).filter((n) => n.getId() === 6185).length, 0, where);
  }
});

test("the wait for the willow box is saved with the player", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const saved = (attributes) => PlayerSave.fromPlayer(actor(t, { stage: 2, attributes }).player).attributes["fishing-contest:spot-pending"];
  assert.deepEqual([saved({ "fishing-contest:spot-pending": true }), saved({})], [true, undefined]);
});

const MORRIS_ASKS = "Competition pass please.", WHITEFISH = "I need to catch a Hemenster Whitefish.";
const LEAVES = [[48, 3441], [47, 3442]];
const clickGate = (f, [objectId, y]) => h.clickObject(f, objectId, [2642, y]);
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

// Wiki, Transcript:Morris, "Entering the gate". The question and the menu are in rsprox.net 1441 (t33547-33549) and 1694 (t1458-1476);
// neither of these two answers is picked in a public recording.
test("without a pass Morris asks for it at the gate, and neither answer opens it", async (t) => {
  for (const leaf of LEAVES) for (const stage of [0, 1, 4, 5]) for (const [pick, reply] of [
    ["I don't have one of them.", "Oh well. I can't let you past then."],
    ["What do I need that for?", "This is the entrance to the Hemenster fishing competition. It's a high class competition. Invitation only."],
  ]) {
    const f = actor(t, { stage, at: [2644, leaf[1], 0] });
    const said = await h.converse(f, () => clickGate(f, leaf), [pick]);
    assert.deepEqual(said, [`Morris: ${MORRIS_ASKS}`, "MENU[Select an option]: I don't have one of them.|What do I need that for?",
      `PLAYER: ${pick}`, `Morris: ${reply}`], `stage ${stage}`);
    assert.deepEqual(tile(f), [2643, leaf[1]]);
    assert.ok(!sent(f, "chat").some((line) => line.includes("You need")));
  }
});

const GOBLINS_KEYS = 34, GOBLINS_DONE = 56, PASSED = 2053;
const goblins = (bits, stage = GOBLINS_KEYS) => ({ "land-of-the-goblins:migration": 3, "quest.land_of_the_goblins.stage": stage, "quest.land_of_the_goblins.bits": bits });
const KNOWS_WHITEFISH = 1 << 14;

// rsprox.net 1694 t1458-1480: the three answers, varbit 2053 on with his last line and off as the gate opens, on the tick that line
// closes. 1441 t33549: the same three answers with Land of the Goblins complete. Going in after that quest is in no public recording.
test("a player Aggie told about the whitefish is let in without the pass, during her quest and after it, and only that player", async (t) => {
  for (const leaf of LEAVES) for (const stage of [GOBLINS_KEYS, GOBLINS_DONE]) {
    const f = actor(t, { stage: 5, at: [2643, leaf[1], 0], attributes: goblins(KNOWS_WHITEFISH, stage) });
    await clickGate(f, leaf);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, `I don't have one of them.|What do I need that for?|${WHITEFISH}`);
    await h.choose(f, WHITEFISH);
    assert.deepEqual([h.shown(f).text, sent(f, "varbit", PASSED)], [WHITEFISH, []]);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "Whitefish, eh? Okay, since you've won the competition before, I'll let you in.");
    assert.deepEqual([sent(f, "varbit", PASSED), tile(f)], [[1], [2643, leaf[1]]]);
    await h.continueLine(f);
    assert.deepEqual([sent(f, "varbit", PASSED), h.shown(f), tile(f)], [[1, 0], null, [2642, leaf[1]]], `stage ${stage}`);
  }
  const untold = actor(t, { stage: 5, at: [2643, 3441, 0], attributes: goblins(0) });
  await clickGate(untold, LEAVES[0]);
  await h.continueLine(untold);
  assert.ok(!h.shown(untold).text.includes(WHITEFISH));
});

test("walking away from Morris's whitefish answer leaves the gate shut", async (t) => {
  const f = actor(t, { stage: 5, at: [2643, 3441, 0], attributes: goblins(KNOWS_WHITEFISH) });
  await clickGate(f, LEAVES[0]);
  await h.continueLine(f);
  await h.choose(f, WHITEFISH);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /Whitefish, eh/);
  await f.connection.dispatch([{ type: "move", worldX: 2646, worldY: 3441, modifierFlags: 0 }]);
  h.ticks(f, 8);
  assert.deepEqual([tile(f)[0] > 2643, h.shown(f)], [true, null]);
});

// rsprox.net 1441 t33554-33557: two lines and nothing after them.
test("Talk-to without a pass: Morris says what he is there for", async (t) => {
  const f = actor(t, { stage: 1, at: [2644, 3440, 0] });
  const morris = h.spawn(f, h.core.NpcIdentifiers.MORRIS, [2643, 3440, 0]);
  assert.deepEqual(await h.converse(f, () => h.talk(f, morris)), ["PLAYER: What are you sitting around here for?",
    "Morris: I'm making sure only those with a competition pass enter the fishing contest."]);
});

test("with the pass the gate still asks, sees it and lets the player through", async (t) => {
  const f = actor(t, { stage: 1, at: [2643, 3441, 0], items: [h.core.ItemIdentifiers.FISHING_PASS] });
  await h.converse(f, () => clickGate(f, LEAVES[0]));
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [2642, 3441]);
});

// Wiki, Transcript:Bonzo, "Pay option". No public recording that could be read shows it.
test("Bonzo's Pay after the win says so in the chat and takes nothing", async (t) => {
  for (const [stage, line] of [[4, "You've already won the Fishing Competition and don't need to enter again."],
    [5, "You've already won the Fishing Competition and don't need to enter again."], [2, "You've already paid, you don't need to pay me again!"]]) {
    const f = actor(t, { stage, coins: 10 });
    await h.converse(f, () => h.talk(f, bonzo(f), 3));
    assert.ok(sent(f, "chat").some((text) => text.includes(line)), `stage ${stage}`);
    assert.deepEqual([held(f, h.core.ItemIdentifiers.COINS), h.stage(f)], [10, stage]);
  }
});

// Wiki, Transcript:Fishing Contest, "Searching the pipe after stuffing garlic in it". Not in any public recording that could be read.
test("the player says the garlic is in the pipe already, and a second clove is kept", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  for (const act of [(f) => h.clickObject(f, PIPE.objectId, [PIPE.x, PIPE.y]),
    (f) => h.dispatch(f, { type: "item_on_object", itemId: I.GARLIC, slot: 0, widgetId: 149 << 16, ...PIPE })]) {
    const f = actor(t, { stage: 3, items: [I.GARLIC], at: [2638, 3445, 0] });
    assert.deepEqual(await h.converse(f, () => act(f)), ["PLAYER: I shoved some garlic up here."]);
    assert.equal(held(f, I.GARLIC), 1);
  }
});

// Wiki, Transcript:Fishing Contest, "Using the gate mid-competition". Not in any public recording that could be read.
const LEAVE = "Yes I'll compete again another day.", STAY = "Actually I'll go back and catch some more.";
test("Bonzo asks a competitor at the gate whether they are leaving, and only Yes opens it", async (t) => {
  for (const leaf of LEAVES) for (const stage of [2, 3]) for (const [pick, reply, x] of [
    [LEAVE, "Ok, I'll see you again.", 2643], [STAY, "Good luck!", 2642],
  ]) {
    const f = actor(t, { stage, at: [2641, leaf[1], 0] });
    const said = await h.converse(f, () => clickGate(f, leaf), [pick]);
    assert.deepEqual(said, ["Bonzo: So you're calling it quits here for now?", `MENU[Select an option]: ${LEAVE}|${STAY}`,
      `PLAYER: ${pick}`, `Bonzo: ${reply}`]);
    h.ticks(f, 3);
    assert.deepEqual([tile(f), h.stage(f)], [[x, leaf[1]], stage]);
  }
});

test("before paying and after the win the way out asks nothing", async (t) => {
  for (const stage of [1, 4, 5]) {
    const f = actor(t, { stage, at: [2642, 3441, 0] });
    await h.dispatch(f, { type: "object_option", id: 48, x: 2642, y: 3441, clickType: 1 });
    h.ticks(f, 3);
    assert.deepEqual([tile(f), h.shown(f)], [[2643, 3441], null], `stage ${stage}`);
  }
});

test("walking off, teleporting or being moved while Bonzo asks leaves the gate shut", async (t) => {
  const { TeleportHandler, TeleportType, Location } = h.core;
  for (const [way, leave] of Object.entries({
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 2640, worldY: 3441, modifierFlags: 0 }]),
    teleport: (f) => TeleportHandler.teleport(f.player, new Location(3222, 3218, 0), TeleportType.NORMAL, false),
    moved: (f) => f.player.moveTo(new Location(3222, 3218, 0)),
  })) {
    const f = actor(t, { stage: 3, at: [2642, 3441, 0] });
    await clickGate(f, LEAVES[0]);
    await h.continueLine(f);
    await h.choose(f, LEAVE);
    await h.continueLine(f);
    assert.equal(h.shown(f).text, "Ok, I'll see you again.");
    await leave(f);
    if (h.shown(f)) await h.continueLine(f);
    h.ticks(f, 8);
    assert.notDeepEqual(tile(f), [2643, 3441], way);
    assert.equal(h.shown(f), null, way);
  }
});

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2, DEFAULT_HEAD = 589;
// All six recordings agree on every line, for example 4562c610 t460-534, t669-763, t789-932 and t989-1018, and 3c2b27ed t5160.
// From rsprox.net: Morris's last two and the answers to them (1694 t1478-1479, 1441 t33554-33556), and the dwarves' talk after the
// quest (Austri 3250 t4671-4673, Vestri 3251 t1252-1254).
const RECORDED = {
  Vestri: [
    [614, "Hmmph. What do you want?"],
    [614, "You can't go down there!"],
    [590, "This is the home of the Mountain Dwarves. How would you like it if I wanted to take a shortcut through your home?"],
    [588, "Yes, but I don't even know you."],
    [589, "I don't make friends easily. People need to earn my trust first."],
    [588, "My, we are the persistent one aren't we?"],
    [590, "Well, there's a certain gold artefact we're after. We dwarves are big fans of gold! This artefact is the first prize at the Hemenster fishing competition."],
    [568, "Fortunately we have acquired a pass to enter that competition..."],
    [610, "Unfortunately Dwarves don't make good fishermen."],
    [568, "Okay. I entrust you with our competition pass. Don't forget to take some gold with you for the entrance fee."],
    [567, "Go to Hemenster and do us proud!"],
    [575, "Have you won yet?"],
    [568, "Well done! That's brilliant! Do you have the trophy with you?"],
    [568, "Oh! It's even more shiny and gold than I thought possible..."],
    [568, "You've done us proud. Thank you. I think we can now trust you enough to let you in..."],
    [569, "Why the tunnel of course! You may now come and go freely, avoiding the wolves and dangers of the cold, high mountain. You could even stop in for a beer or two!"],
    [568, "Welcome, oh great Fishing Champion! Feel free to pop by and use our tunnel any time."],
  ],
  Morris: [
    [588, "Competition pass please."],
    [568, "Move on through. Talk to Bonzo to enter the competition."],
    [589, "Whitefish, eh? Okay, since you've won the competition before, I'll let you in."],
    [589, "I'm making sure only those with a competition pass enter the fishing contest."],
  ],
  Bonzo: [
    [567, "Roll up, roll up!"],
    [567, "Enter the great Hemenster fishing competition!"],
    [567, "Only 5gp entrance fee!"],
    [567, "Marvelous!"],
    [567, "Ok, we've got all the fishermen! It's time to roll!"],
    [590, "Ok, nearly everyone is in their place already. You fish in the spot by the willow tree, and the Sinister Stranger, you fish by the pipes."],
    [576, "Hmm. You'd better go and take the area by the pipes then."],
    [568, "Okay folks, time's up! Let's see who caught the biggest fish!"],
    [567, "So how are you doing so far?"],
    [588, "Well, we'll just wait till time is up."],
    [569, "We have a new winner! The heroic-looking person who was fishing by the pipes has caught the biggest carp I've seen since Grandpa Jack used to compete!"],
  ],
  "Sinister Stranger": [[615, "Arrgh! WHAT is that GHASTLY smell??? I think I will move over here instead..."]],
  PLAYER: [
    [588, "I was just wondering what was down those stairs?"],
    [588, "Why not?"],
    [567, "If you were my friend I wouldn't mind."],
    [567, "Well, let's be friends!"],
    [575, "And how am I meant to do that?"],
    [567, "Fortunately I'm alright at fishing!"],
    [588, "I'll enter the competition please."],
    [567, "I have this big fish."],
    [575, "Is it enough to win?"],
    [567, "Yes I have!"],
    [567, "Yep, I have it right here!"],
    [554, "In where?"],
    [567, "Excellent. That will come in most handy."],
    [588, "I need to catch a Hemenster Whitefish."],
    [575, "What are you sitting around here for?"],
    [567, "Thank you, I think I'll stop by for a beer one day."],
  ],
};
const recordedHead = (who, line) => RECORDED[who]?.find(([, text]) => text === line)?.[0];

/** Plays on, noting each line's head as the client was told it: [who, head, line]. Closes the reward scroll when it is up. */
async function heads(f, start, picks = []) {
  const seen = [], left = [...picks];
  await start();
  for (let idle = 0, i = 0; i < 200 && idle < 16; i++) {
    const line = h.shown(f);
    if (f.player.getInterfaceId() === 153) {
      await f.connection.dispatch([{ type: "widget_action", widgetId: (153 << 16) | 16, groupId: 153, childId: 16, buttonNum: 1 }]);
      h.tick(f);
      continue;
    }
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    f.player.getSession().flushPackets();
    if (line.who === "PLAYER") seen.push([line.who, sent(f, "animation", PLAYER_HEAD).at(-1), line.text]);
    else if (line.npcId !== undefined) seen.push([line.who, sent(f, "animation", NPC_HEAD).at(-1), line.text]);
    await h.continueLine(f);
  }
  return seen;
}

test("every recorded line has its recorded head, from either dwarf", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  const all = [];
  const play = async (options, talk, picks) => {
    const f = actor(t, options);
    const lines = await heads(f, () => talk(f), picks);
    assert.ok(lines.length > 0);
    all.push(...lines);
    return lines;
  };
  for (const id of [N.VESTRI, N.AUSTRI]) {
    for (const [options, picks] of [[{ stage: 0 }, START], [{ stage: 4, items: [I.FISHING_TROPHY] }, []], [{ stage: 5 }, []]]) {
      const lines = await play({ ...options, at: beside }, (f) => h.talk(f, dwarf(f, id)), picks);
      // Austri: the same lines and heads under his own name.
      for (const line of lines) if (line[0] === "Austri") line[0] = "Vestri";
    }
  }
  await play({ stage: 1, items: [I.FISHING_PASS], at: [2643, 3441, 0] }, (f) => clickGate(f, LEAVES[0]));
  await play({ stage: 5, at: [2643, 3441, 0], attributes: goblins(KNOWS_WHITEFISH) }, (f) => clickGate(f, LEAVES[0]), [WHITEFISH]);
  await play({ stage: 5, at: [2644, 3440, 0] }, (f) => h.talk(f, h.spawn(f, N.MORRIS, [2643, 3440, 0])));
  await play({ stage: 1, coins: 5, items: [I.FISHING_PASS] }, (f) => h.talk(f, bonzo(f)), [ENTER]);
  await play({ stage: 1, coins: 5, attributes: { "fishing-contest:garlic-in-pipe": true } }, (f) => h.talk(f, bonzo(f), 3));
  await play({ stage: 3, items: [I.RAW_GIANT_CARP] }, (f) => h.talk(f, bonzo(f)), ["I have this big fish. Is it enough to win?"]);
  await play({ stage: 3, items: [I.FISHING_ROD, ...Array(3).fill(I.RED_VINE_WORM)], at: [2638, 3444, 0] }, async (f) => {
    await h.talk(f, h.spawn(f, 4080, [2637, 3444, 0]));
  });
  for (const [who, head, line] of all) assert.equal(head, recordedHead(who, line), `${who}: ${line}`);
  for (const [who, lines] of Object.entries(RECORDED)) {
    for (const [, line] of lines) assert.ok(all.some((seen) => seen[0] === who && seen[2] === line), `${who} says: ${line}`);
  }
});

test("a line no recording shows keeps the default head, and other pages keep theirs", async (t) => {
  const { NpcIdentifiers: N, ItemIdentifiers: I } = h.core;
  const f = actor(t, { stage: 1, items: [I.FISHING_PASS], at: beside });
  assert.deepEqual(await heads(f, () => h.talk(f, dwarf(f, N.VESTRI))), [["Vestri", 575, "Have you won yet?"],
    ["PLAYER", DEFAULT_HEAD, "No, not yet."], ["Vestri", DEFAULT_HEAD, "Well don't give up! Maybe old Jack can give you a few tips."]]);
  const head = (page) => {
    const request = { player: f.player, npcId: N.HANS, step: { player: "Yes I have!" }, text: "Yes I have!", playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.deepEqual([head("Fishing Contest"), head("Hans")], [567, undefined]);
});
