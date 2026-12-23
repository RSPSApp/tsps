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
const VARP_SMALL = 40, VARP_LARGE = 41, VARBIT = 42, SET_TEXT = 105, CHAT = 120;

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
