// Run after `yarn build`: node --test tests/client-of-kourend-store-owners.test.cjs
//
// The five general store owners once all of them have been asked (Client of Kourend, progress 2 and on), against the
// public rsprox.com recording 68af9cfd89fc42c7ba5ec91a8eedd215 (revision 241, normal world) ticks 4870-4871: Horace.
// The heads of the greetings are also recorded in the quest's own talk (5c8ae8c829da478b939bae20312d2231 ticks 437-1228).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");

// [NPC, tile, the option that asks about the city]
const OWNERS = [
  ["HORACE", [1772, 3591, 0], "Can I ask you about Hosidius?"],
  ["LEENZ", [1806, 3723, 0], "Can I ask you about Port Piscarilius?"],
  ["JENNIFER", [1520, 3592, 0], "Can I ask you about Shayzien?"],
  ["MUNTY", [1549, 3751, 0], "Can I ask you about Lovakengj?"],
  ["REGATH", [1720, 3723, 0], "Can I ask you about Arceuus?"],
];
// The chat head of each greeting, the same in every public recording of the quest. Only Horace's is recorded in his
// ordinary talk (68af9cfd tick 4870); the others' is inferred there.
const GREETING_HEADS = { HORACE: 555, LEENZ: 568, JENNIFER: 567, MUNTY: 554, REGATH: 555 };
const DEFAULT_HEAD = 589;
const NPC_HEAD = (231 << 16) | 2;
const TRADE = /let's trade|see what you've got/i;
const ALL_CITIES = { "quest.client_of_kourend.houses": 0b11111 };

before(async () => {
  h.key = "client_of_kourend";
  await h.setup(OWNERS.map(([, [x, y]]) => [x, y]), { definitions: true });
  new ShopDefinitionLoader().load();
  ShopManager.initialize();
});
after(() => h.teardown());

/** The animations the client is sent for the NPC chat head, read from the packets. */
function sentHeads(f) {
  const like = Buffer.from(encodeWidgetSetAnimation(NPC_HEAD, 0));
  const head = like.length - 2;
  const heads = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => {
    const bytes = Buffer.from(packet);
    if (bytes.length === like.length && bytes.subarray(0, head).equals(like.subarray(0, head))) heads.push(bytes.readInt16BE(head));
    return send(packet);
  };
  return heads;
}

/** Talks to the owner up to the first menu; its options. */
async function menu(t, [name, [x, y, z]], stage) {
  const f = h.actor(t, { stage, at: [x, y - 1, z], done: ["x_marks_the_spot"], attributes: stage > 1 ? ALL_CITIES : {} });
  const heads = sentHeads(f);
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers[name], [x, y, z]));
  for (let i = 0; i < 5 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  return { f, heads, options: h.shown(f).text.split("|") };
}

test("Horace, all five asked: live's greeting head and menu", async (t) => {
  const { heads, options } = await menu(t, OWNERS[0], 2);
  assert.deepEqual(heads, [555]);
  assert.deepEqual(options, ["Who are you?", "Okay, let's trade.", "No, I'm fine."]);
});

for (const owner of OWNERS) {
  // Only Horace at progress 2 is recorded; the other owners and the later stages are inferred.
  test(`${owner[0]}: the city question is there until all five are asked, and trade opens the shop throughout`, async (t) => {
    for (const stage of [1, 2, 3, 4]) {
      const { f, options } = await menu(t, owner, stage);
      assert.equal(options.includes(owner[2]), stage === 1, `${stage}: ${options}`);
      const trade = options.find((option) => TRADE.test(option));
      assert.ok(trade, `${stage}: ${options}`);
      await h.choose(f, trade);
      for (let i = 0; i < 6 && h.shown(f); i++) await h.continueLine(f);
      assert.ok(ShopManager.getOpenShop(f.player), `${stage}: "${trade}" opens the shop`);
    }
  });
}

for (const owner of OWNERS) {
  test(`${owner[0]}: the greeting keeps its recorded head when the quest's talk ends`, async (t) => {
    for (const stage of [1, 2, 3, 4]) {
      assert.deepEqual((await menu(t, owner, stage)).heads, [GREETING_HEADS[owner[0]]], `stage ${stage}`);
    }
    // Outside the quest: Horace's ordinary talk is the recorded one, the others' stays as it was.
    for (const stage of [0, 5]) {
      const expected = owner[0] === "HORACE" ? GREETING_HEADS.HORACE : DEFAULT_HEAD;
      assert.deepEqual((await menu(t, owner, stage)).heads, [expected], `stage ${stage}`);
    }
  });
}
