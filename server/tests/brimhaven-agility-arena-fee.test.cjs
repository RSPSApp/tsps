// Run after `yarn build`: node --test tests/brimhaven-agility-arena-fee.test.cjs
// Cap'n Izzy's 200-coin fee in his talk, beside the 99,000 coins of the Agility cape he also sells, and the line a tag
// sends: the client's own bytes, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Arena = require("../plugins/minigames/BrimhavenAgilityArena.plugin")._test;

const IZZY_TILE = [2807, 3190, 0];
const BESIDE_IZZY = [2808, 3191, 0];
const USE_ARENA = "I'd like to use the Agility Arena, please.";
const PAY = "Okay, here's 200 coins.";
const BUY_CAPE = "Is it true you sell Skillcapes of Agility?";
const REFUSED = ["PLAYER: I don't have the money on me at the moment.", "Parrot: *squawk*", "Cap'n Izzy No-Beard: No coins, no entrance!"];
const FEE = 200;
const CAPE_PRICE = 99_000;
let ids;

before(async () => {
  await h.setup([[IZZY_TILE[0], IZZY_TILE[1]], [Arena.ENTRY.x, Arena.ENTRY.y], [2783, 9545]], { definitions: true });
  h.tick = h.worldTick;
  ids = h.core.ItemIdentifiers;
});
after(h.teardown);

const short = (value) => [(value >> 8) & 255, value & 255];
/** OPNPC1. */
const talkTo = (npc) => Buffer.from([76, 0, npc.getIndex() >> 8, (npc.getIndex() + 128) & 255]).toString("hex");
/** OPLOC1. */
const clickLoc = (id, x, y) => Buffer.from([96, (x + 128) & 255, x >> 8, y & 255, y >> 8, 0, id >> 8, (id + 128) & 255]).toString("hex");
/** RESUME_PAUSEBUTTON: option n (1 is the first) of the menu, or "Click here to continue" in a chatbox group, without a slot. */
const option = (n) => Buffer.from([62, n >> 8, (n + 128) & 255, 0, 219, 0, 1]).toString("hex");
const proceed = (group) => Buffer.from([62, 255, 127, ...short(group), 0, { 229: 2, 193: 0 }[group] ?? 5]).toString("hex");

/** One turn with the packets the client sent in it. */
async function turn(f, ...frames) {
  for (const frame of frames) await f.connection.dispatch(decodeClientPackets(Buffer.from(frame, "hex")));
  h.tick(f);
}

const agilityCape = () => h.core.CacheDefinitions.getObjId("skillcape_agility");
const held = (f, id = ids.COINS) => f.player.getInventory().getAmount(id);

function customer(t, { coins = 0, banked = 0, agility = 1, cape = false, fill = false } = {}) {
  const f = h.actor(t, { at: BESIDE_IZZY });
  const skills = f.player.getSkillManager(), { AGILITY } = h.core.Skill;
  skills.setMaxLevel(AGILITY, agility).setCurrentLevel(AGILITY, agility, false);
  const pack = f.player.getInventory();
  if (coins) pack.add(new h.core.Item(ids.COINS, coins), false);
  if (cape) pack.add(new h.core.Item(agilityCape(), 1), false);
  while (fill && pack.getFreeSlots() > 0) pack.add(new h.core.Item(ids.BUCKET, 1), false);
  if (banked) f.player.getBank(0).add(new h.core.Item(ids.COINS, banked), false);
  f.izzy = h.spawn(f, h.core.NpcIdentifiers.CAPN_IZZY_NO_BEARD, IZZY_TILE);
  t.after(() => Arena.clearState(f.player));
  for (let i = 0; i < 10 && (i < 1 || f.player.busy()); i++) h.tick(f);
  return f;
}

/** Talks to Izzy with these picks, each packet sent `times` times in its tick. Returns what was said after the first pick. */
async function talk(f, picks, times = 1) {
  const queue = [...picks], again = (frame) => turn(f, ...Array(times).fill(frame));
  let from = 0;
  await again(talkTo(f.izzy));
  for (let quiet = 0, i = 0; i < 120 && quiet < 5; i++) {
    const line = h.shown(f);
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (group < 0) { quiet++; h.tick(f); continue; }
    quiet = 0;
    if (line?.who !== "menu") { await again(proceed(group)); continue; }
    if (!queue.length) break;
    const n = line.text.split("|").indexOf(queue[0]) + 1;
    assert.ok(n > 0, `"${queue[0]}" in ${line.text}`);
    if (queue.shift() === picks[0]) from = f.said.length;
    await again(option(n));
  }
  return f.said.slice(from).map(({ who, text }) => `${who}: ${text}`);
}

const CUSTOMERS = [
  ["a new player", {}],
  ["a player with 99 Agility", { agility: 99 }],
  ["a player with the Agility cape", { agility: 99, cape: true }],
];

for (const [who, kind] of CUSTOMERS) {
  for (const coins of [FEE, CAPE_PRICE - 1, CAPE_PRICE]) {
    test(`${who} with ${coins} coins pays Izzy's fee`, async t => {
      const f = customer(t, { ...kind, coins });
      const said = await talk(f, [USE_ARENA, PAY]);
      assert.ok(!said.includes(REFUSED[0]), said.join("\n"));
      assert.equal(held(f), coins - FEE);
      assert.equal(Arena.hasPaid(f.player), true);
    });
  }
  test(`${who} with ${FEE - 1} coins is refused`, async t => {
    const f = customer(t, { ...kind, coins: FEE - 1 });
    assert.deepEqual((await talk(f, [USE_ARENA])).slice(-3), REFUSED);
    assert.equal(held(f), FEE - 1);
    assert.equal(Arena.hasPaid(f.player), false);
  });
}

test("coins in the bank alone do not pay the fee", async t => {
  const f = customer(t, { banked: CAPE_PRICE });
  assert.deepEqual((await talk(f, [USE_ARENA])).slice(-3), REFUSED);
  assert.equal(Arena.hasPaid(f.player), false);
});

test("a full pack pays the fee, and every click sent twice in its tick pays it once", async t => {
  for (const coins of [FEE, 500]) {
    const f = customer(t, { coins, fill: true });
    await talk(f, [USE_ARENA, PAY], 2);
    assert.equal(held(f), coins - FEE);
    assert.equal(Arena.hasPaid(f.player), true);
  }
});

test("the cape still costs 99,000 coins", async t => {
  for (const [coins, sold] of [[CAPE_PRICE - 1, 0], [CAPE_PRICE, 1]]) {
    const f = customer(t, { agility: 99, coins });
    const said = await talk(f, [BUY_CAPE, "Certainly, here you go."]);
    assert.equal(said.includes("PLAYER: But, unfortunately, I don't have enough money with me."), !sold, said.join("\n"));
    assert.equal(held(f, agilityCape()), sold);
    assert.equal(held(f), sold ? 0 : coins);
  }
});

// rsprox ece29d84 (rev 243), a run of two tiles: clicked in tick 475, there at 476, and at 477 the count is a game message,
// the ticket's line a spam one, and the item box opens with its own line.
test("a tag sends the total ticket count as a game message on the tick of the ticket", async t => {
  const f = h.actor(t, { at: [2785, 9544, 3] });
  t.after(() => Arena.clearState(f.player));
  Arena.stateOf(f.player);
  f.player.setRunning(true);
  for (let i = 0; i < 10 && (i < 1 || f.player.busy()); i++) h.tick(f);
  const { cycle, DISPENSER_TILES } = Arena;
  cycle.active = DISPENSER_TILES.find(({ x, y }) => x === 2783 && y === 9546);
  cycle.nextAt = cycle.tick + 100;
  f.messages.length = 0;
  await turn(f, clickLoc(3608, 2783, 9546));
  const arrived = f.tick, at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [2783, 9545]);
  h.ticks(f, 3);
  const { SPAM, MESBOX } = h.core.ChatType;
  const channel = { [SPAM]: "spam", [MESBOX]: "mesbox", undefined: "game" };
  const ticket = "You have received an Agility Arena Ticket and Brimhaven Voucher!";
  const lines = f.messages.filter(({ text }) => text === ticket || /lap count|Ticket count/i.test(text));
  assert.deepEqual(lines.map(({ tick, text, type }) => [tick - arrived, channel[type], text]), [
    [1, "game", "Your Agility Arena Total Ticket count is: <col=ff0000>1</col>."],
    [1, "spam", ticket],
    [1, "mesbox", ticket],
  ]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 193);
});
