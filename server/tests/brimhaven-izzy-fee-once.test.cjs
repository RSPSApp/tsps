// Cap'n Izzy's fee is paid once for each visit, whichever way it is asked for.
// Run after `yarn build`: node --test tests/brimhaven-izzy-fee-once.test.cjs
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Arena = require("../plugins/minigames/BrimhavenAgilityArena.plugin")._test;

const IZZY_TILE = [2807, 3190, 0];
const BESIDE_IZZY = [2808, 3191, 0];
const PICKS = ["I'd like to use the Agility Arena, please.", "Okay, here's 200 coins."];
let coinsId;

before(async () => {
  await h.setup([[IZZY_TILE[0], IZZY_TILE[1]], [Arena.ENTRY.x, Arena.ENTRY.y]], { definitions: true });
  h.tick = h.worldTick;
  coinsId = h.core.ItemIdentifiers.COINS;
});
after(h.teardown);

/** OPNPC1 Talk-to, OPNPC3 Pay, OPLOC1, and RESUME_PAUSEBUTTON for a menu option or "Click here to continue". */
const talkTo = (npc) => [76, 0, npc.getIndex() >> 8, (npc.getIndex() + 128) & 255];
const payTo = (npc) => [34, (npc.getIndex() + 128) & 255, npc.getIndex() >> 8, 0];
const clickLoc = (id, x, y) => [96, (x + 128) & 255, x >> 8, y & 255, y >> 8, 0, id >> 8, (id + 128) & 255];
const option = (n) => [62, n >> 8, (n + 128) & 255, 0, 219, 0, 1];
const proceed = (group) => [62, 255, 127, group >> 8, group & 255, 0, { 229: 2, 193: 0 }[group] ?? 5];

async function turn(f, ...frames) {
  for (const frame of frames) await f.connection.dispatch(decodeClientPackets(Buffer.from(frame)));
  h.tick(f);
}

function customer(t, coins, save = null) {
  const f = h.actor(t, { at: BESIDE_IZZY });
  if (save) {
    save.applyToPlayer(f.player);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  } else f.player.getInventory().add(new h.core.Item(coinsId, coins), false);
  f.izzy = h.spawn(f, h.core.NpcIdentifiers.CAPN_IZZY_NO_BEARD, IZZY_TILE);
  t.after(() => Arena.clearState(f.player));
  for (let i = 0; i < 10 && (i < 1 || f.player.busy()); i++) h.tick(f);
  return f;
}

/** Asks for the arena and agrees to pay, if he asks. Stops before the turn that would answer the line `until`. */
async function askAndPay(f, until = null) {
  const queue = [...PICKS];
  await turn(f, talkTo(f.izzy));
  for (let quiet = 0, i = 0; i < 120 && quiet < 5; i++) {
    const line = h.shown(f), group = f.player.getPacketSender().getChatboxGroupId();
    if (group < 0) { quiet++; h.tick(f); continue; }
    quiet = 0;
    if (until && line?.text === until) return;
    if (line?.who !== "menu") { await turn(f, proceed(group)); continue; }
    const n = line.text.split("|").indexOf(queue.shift()) + 1;
    if (n < 1) break;
    await turn(f, option(n));
  }
}

const held = (f) => f.player.getInventory().getAmount(coinsId);

// 500 coins is what main refuses here without taking anything; with 200,000 main takes the fee again as well.
for (const coins of [500, 200_000]) {
  for (const first of ["his talk", "his Pay option"]) {
    test(`with ${coins} coins, a fee already paid by ${first} is not taken again in his talk`, async t => {
      const f = customer(t, coins);
      if (first === "his talk") await askAndPay(f);
      else { await turn(f, payTo(f.izzy)); await turn(f, proceed(193)); }
      assert.equal(Arena.hasPaid(f.player), true);
      assert.equal(held(f), coins - Arena.ENTRY_FEE);
      await askAndPay(f);
      assert.equal(Arena.hasPaid(f.player), true);
      assert.equal(held(f), coins - Arena.ENTRY_FEE, "a second 200 coins buy nothing");
    });
  }
}

const spoken = (f, from) => f.said.slice(from).map(({ text }) => text);
const HAND_OVER = "You hand Cap'n Izzy 200 coins.";
const FAIR_WIND = "May the wind be in ye sails!";

/** Ticks until the player is in the arena (or out of it). */
async function climb(f, frame, inside) {
  await turn(f, frame);
  for (let i = 0; i < 15 && Arena.isInArena(f.player) !== inside; i++) h.tick(f);
  assert.equal(Arena.isInArena(f.player), inside);
}

test("who has paid hears Izzy's last line without handing coins over", async t => {
  const f = customer(t, 500);
  await askAndPay(f);
  assert.deepEqual(spoken(f, 0).slice(-3), [PICKS[1], HAND_OVER, FAIR_WIND]);
  const from = f.said.length;
  await askAndPay(f);
  assert.deepEqual(spoken(f, from).slice(-2), [PICKS[1], FAIR_WIND]);
});

for (const order of ["the talk, then Pay", "Pay, then the talk"]) {
  test(`${order} in one tick take one fee`, async t => {
    const f = customer(t, 1_000);
    await askAndPay(f, PICKS[1]);
    assert.equal(h.shown(f)?.text, PICKS[1]);
    const frames = [proceed(f.player.getPacketSender().getChatboxGroupId()), payTo(f.izzy)];
    await turn(f, ...(order.startsWith("Pay") ? frames.reverse() : frames));
    h.ticks(f, 3);
    // Pay last: it finds the fee paid. Pay first: its box replaces the talk, whose Continue then does nothing.
    assert.equal(h.shown(f)?.text, order.startsWith("Pay") ? "You give Cap'n Izzy the 200 coin entrance fee." : FAIR_WIND);
    assert.equal(Arena.hasPaid(f.player), true);
    assert.equal(held(f), 800);
    await askAndPay(f);
    assert.equal(Arena.hasPaid(f.player), true);
    assert.equal(held(f), 800);
  });
}

test("a fee paid before a logout is not taken again after the login", async t => {
  const first = customer(t, 500);
  await askAndPay(first);
  const again = customer(t, 0, PlayerSave.fromPlayer(first.player));
  assert.equal(Arena.hasPaid(again.player), true);
  assert.equal(held(again), 300);
  await askAndPay(again);
  assert.equal(held(again), 300);
});

test("each visit to the arena costs one fee", async t => {
  const f = customer(t, 1_000);
  for (const left of [800, 600]) {
    await askAndPay(f);
    assert.equal(held(f), left);
    await askAndPay(f);
    assert.equal(held(f), left);
    if (left === 600) break;
    await climb(f, clickLoc(3617, 2809, 3194), true);
    await climb(f, clickLoc(3618, Arena.ENTRY.x, Arena.ENTRY.y), false);
    assert.equal(Arena.hasPaid(f.player), false);
    h.ticks(f, 3);
  }
});

test("who has paid and has fewer than 200 coins left keeps them, and the bank's", async t => {
  const f = customer(t, 399);
  f.player.getBank(0).add(new h.core.Item(coinsId, 5_000), false);
  await askAndPay(f);
  assert.equal(held(f), 199);
  await askAndPay(f);
  assert.equal(held(f), 199);
  assert.equal(f.player.getBank(0).getAmount(coinsId), 5_000);
  assert.equal(Arena.hasPaid(f.player), true);
});
