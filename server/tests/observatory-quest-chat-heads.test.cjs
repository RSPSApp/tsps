// Run after `yarn build`: node --test tests/observatory-quest-chat-heads.test.cjs
//
// The chat heads of the Observatory's professor and assistant, as seven public rsprox.com recordings and rsprox.net 2597,
// all on normal worlds, show them (docs/quests/observatory-quest/README.md). Real packets, every plugin, the real transcripts;
// each head is read from the bytes the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const TRAILS = "Talk about Treasure Trails.";
/** The animation in a widget-animation packet for `uid`, or null: what surrounds its two bytes must match the encoder's. */
function headIn(packet, uid) {
  const bytes = Buffer.from(packet), animation = bytes.length >= 2 ? bytes.readInt16BE(bytes.length - 2) : -1;
  return Buffer.from(encodeWidgetSetAnimation(uid, animation)).equals(bytes) ? animation : null;
}
const RECEPTION = [6403, 2440, 3189, 0], UPSTAIRS = [6404, 2437, 3163, 1], ASSISTANT = [5365, 2443, 3189, 0];
const TOPIC = "Talk about the Observatory quest.";
const SIGN = "quest.observatory_quest.constellation", VIEWED = "quest.observatory_quest.viewed";
let I;

/** [talk, npc, stage, items, picks, attributes, the heads of its lines in order]; the recording and ticks above each. */
const TALKS = () => [
  // a9b6455537984b13a826b1e85179f995 t4411-4578
  ["the start", RECEPTION, 0, [], [TOPIC, "An Observatory?", "Yes."], {},
    [588, 588, 569, 588, 567, 554, 568, 568, 588, 614, 554, 589, 589, 615, 575, 611, 588, 588, 611, 588, 616, 588, 614, 13967, 588, 554, 567, 567,
      568, 590, 589, 567, 567]],
  // 6fda120df59944eb819955286a075c63 t502-526, t539-587, t601-642, t1304-1340, t1370-1400
  ["the planks", RECEPTION, 1, [I.PLANK, I.PLANK, I.PLANK], [TOPIC], {}, [588, 567, 567, 554, 567, 567, 567, 588]],
  ["the bronze bar", RECEPTION, 2, [I.BRONZE_BAR], [TOPIC], {}, [588, 567, 567, 567, 588, 614, 567, 567, 567, 567, 588, 571, 588, 589, 588]],
  ["the glass", RECEPTION, 3, [I.MOLTEN_GLASS], [TOPIC], {}, [588, 588, 567, 567, 588, 588, 588, 611, 567, 568, 588]],
  ["the mould", RECEPTION, 4, [I.LENS_MOULD], [TOPIC], {}, [588, 554, 568, 555, 567, 590, 571, 593, 575, 568]],
  ["the lens", RECEPTION, 5, [I.LENS_MOULD, I.OBSERVATORY_LENS], [TOPIC], {}, [588, 554, 567, 567, 568, 567, 569, 588]],
  // 76224f498a3f477ba7cd59ff7be580f8 t13400-13412, t13436-13490
  ["the professor upstairs", UPSTAIRS, 6, [], [TOPIC], {}, [567, 588, 568]],
  ["Cancer", UPSTAIRS, 6, [], [TOPIC, "~ next ~", "~ next ~", "Cancer"], { [SIGN]: "Cancer", [VIEWED]: true },
    [567, 588, 569, 588, 588, 567, 605, 567, 568, 568, 568]],
  // 36c98a27a4b94de0876a59342c1129e2 t9539-9589; 3feb9315596347b8b5c75fbf3080178d t18926-18974; 2a59f747c2a14bbb8db78e853b8a30cb t1891-1920
  ["Taurus", UPSTAIRS, 6, [], [TOPIC, "~ next ~", "~ next ~", "Taurus"], { [SIGN]: "Taurus", [VIEWED]: true },
    [567, 588, 569, 588, 588, 567, 605, 567, 567, 568, 568]],
  ["Pisces", UPSTAIRS, 6, [], [TOPIC, "~ next ~", "~ next ~", "~ next ~", "Pisces"], { [SIGN]: "Pisces", [VIEWED]: true },
    [567, 588, 569, 588, 588, 567, 605, 567, 567, 568, 568]],
  ["Scorpio", UPSTAIRS, 6, [], [TOPIC, "Scorpio"], { [SIGN]: "Scorpio", [VIEWED]: true }, [567, 588, 569, 588, 588, 567, 605, 567, 567, 568, 568]],
  // 36c98a27a4b94de0876a59342c1129e2 t9618-9623
  ["after the quest", UPSTAIRS, 7, [], [TOPIC], {}, [567, 568]],
  // rsprox.net 2597 (revision 229) t2442-2460
  ["Treasure Trails", UPSTAIRS, 7, [], [TRAILS], {}, [567, 567, 554, 568, 590, 590, 589, 569, 588, 570, 567, 575]],
];

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2440, 3189], [2437, 3163]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function meet(t, [id, x, y, z], stage, items, attributes = {}, name = null) {
  const f = h.actor(t, { stage, items, at: [x, y + 1, z], done: [], attributes });
  if (name) f.player.getDisplayName = () => name;
  const npc = h.spawn(f, id, [x, y, z]);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.heads = {};
  session.sendClientPacket = (packet) => {
    for (const uid of [NPC_HEAD, PLAYER_HEAD]) {
      const animation = headIn(packet, uid);
      if (animation !== null) f.heads[uid] = animation;
    }
    return send(packet);
  };
  return { f, npc };
}

/** Plays a talk until its picks run out; the head the client was sent with each spoken line, and its words. */
async function heads(f, npc, picks) {
  const seen = [], answers = [...picks];
  await h.talk(f, npc);
  for (let i = 0, idle = 0; i < 90 && idle < 6; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!answers.length) break;
      await h.choose(f, answers.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}

test("every recorded talk with the professor has its recorded heads", async (t) => {
  for (const [name, npc, stage, items, picks, attributes, expected] of TALKS()) {
    const at = meet(t, npc, stage, items, attributes);
    const seen = await heads(at.f, at.npc, picks);
    assert.deepEqual(seen.map(([head]) => head), expected, `${name}: ${JSON.stringify(seen)}`);
  }
});

// a9b6455537984b13a826b1e85179f995 t4762-4818, 76224f498a3f477ba7cd59ff7be580f8 t12582-12627, 077a870d54774c10ab03f6426de8bc2b t9449-9488
test("the assistant about the mould: three of his four openings are recorded, \"Might I have a word?\" is not", async (t) => {
  const OPENINGS = [[554, 588], [DEFAULT_HEAD, DEFAULT_HEAD], [588, 554], [554, 554]];
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const [index, opening] of OPENINGS.entries()) {
    const { f, npc } = meet(t, ASSISTANT, 4, []);
    Math.random = () => (index + 0.5) / OPENINGS.length;
    const seen = await heads(f, npc, []);
    Math.random = random;
    assert.deepEqual(seen.map(([head]) => head), [...opening, 554, 590, 554, 590, 588, 588, 589, 588], JSON.stringify(seen));
  }
});

// 077a870d54774c10ab03f6426de8bc2b t9318: 589, its player's name wraps the line to two; the other five recordings have 588 on one.
test("a line with the player's name has the animation of the lines it wraps to", async (t) => {
  for (const [name, expected] of [["Al", 588], ["WWWWWWWWWWWW", 589]]) {
    const { f, npc } = meet(t, RECEPTION, 1, [I.PLANK, I.PLANK, I.PLANK], {}, name);
    const seen = await heads(f, npc, [TOPIC]);
    assert.deepEqual(seen.at(-1), [expected, `Okay, okay, ask me if you need any help, ${name}.`]);
  }
});

test("a line no public recording shows keeps the default head", async (t) => {
  const { f, npc } = meet(t, RECEPTION, 1, []);
  const seen = await heads(f, npc, [TOPIC]);
  assert.deepEqual(seen.slice(-2), [[DEFAULT_HEAD, "Sorry, not yet. Three planks was it?"], [DEFAULT_HEAD, "It was indeed."]]);
});

// The words are rsprox.net 2597's, t2442-2460; "How do these work again?" repeats some of them, which is inferred.
test("the Treasure Trails talk: his words and the chart, and the same heads when he explains it again", async (t) => {
  const { f, npc } = meet(t, UPSTAIRS, 7, []);
  const seen = await heads(f, npc, [TRAILS]);
  assert.deepEqual([seen[1][1], seen[2][1], seen[9][1].endsWith("I've"), seen[10][1], seen[11][1]],
    ["Welcome back! How can I help you today?", "Can you teach me to solve treasure trail clues?", true, "got plenty of charts myself, here have one.", "Thanks, I'll see you later."]);
  assert.equal(f.player.getInventory().getAmount(I.CHART), 1);
  const again = await heads(f, npc, [TRAILS, "How do these work again?"]);
  const first = new Map(seen.map(([head, text]) => [text, head]));
  const repeated = again.filter(([, text]) => first.has(text));
  assert.ok(repeated.length >= 6, JSON.stringify(again));
  for (const [head, text] of repeated) assert.equal(head, first.get(text), text);
});
