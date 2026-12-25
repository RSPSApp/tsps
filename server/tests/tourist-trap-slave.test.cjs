// Run after `yarn build`: node --test tests/tourist-trap-slave.test.cjs
//
// The Tourist Trap: the male slave's chains, the guard who sees it, and the trade of clothes (rsprox.com c4d5249a, rev 243,
// ticks 14855-14992 and 15181-15301), over real packets with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, where, has, saidAt, until, play, walk, roll, writtenAt, NPC_HEAD, LEAVING } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const SLAVE = 4632, GUARD = 4660, SLAVE_TILE = [3303, 3028, 0], AT_SLAVE = [3302, 3028, 0], CELL = [3285, 3034, 0], RESPAWN = [3222, 3218, 0];
const ATTEMPTS = 2802, ESCAPING = 2803, BUSY = 12393;
const CLOTHES = ["DESERT_SHIRT", "DESERT_ROBE", "DESERT_BOOTS"];
const GO = "Yeah, okay, let's give it a go.", AGAIN = "Yeah, I'll give it another go.";
const RETRY = "You didn't manage to pick the lock this time, would you like another go?";
const MISS = 0.999, HIT = 0, ALARMED_HEAD = 571;
const SPOTTED = "A nearby guard spots you!";
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);

async function meet(t, options, guardAt) {
  const f = enter(t, { stage: 6, items: CLOTHES, at: AT_SLAVE, ...options });
  if (guardAt) h.spawn(f, GUARD, guardAt).getMovementCoordinator().setRadius(0);
  await h.talk(f, h.spawn(f, SLAVE, SLAVE_TILE));
  return f;
}

test("the first talk runs on from the offer into picking the lock and the trade, through stages 6, 7 and 8", async (t) => {
  const f = await meet(t, { stage: 5 });
  roll(t, HIT);
  const lines = await play(f, ["I've just arrived.", "Oh yes, that sounds interesting.", "What's that then?", "I can try to undo them for you.",
    "It's funny you should say that...", GO, "Yes, I'll trade."]);
  const stageAt = (start) => lines.find((line) => line.text.startsWith(start)).stage;
  assert.equal(stageAt("I can try to undo them for you."), 5);
  assert.equal(stageAt("Great! You did it!"), 7);
  assert.equal(stageAt("Great! You have the Desert Clothes!"), 8);
  assert.equal(stageAt("The slave gives you his dirty"), 8);
  const I = h.core.ItemIdentifiers;
  assert.deepEqual(lines.filter((line) => line.item).map((line) => line.item), [I.SLAVE_ROBE, I.SLAVE_SHIRT, I.SLAVE_BOOTS]);
  assert.deepEqual([...CLOTHES, "SLAVE_ROBE", "SLAVE_SHIRT", "SLAVE_BOOTS"].map((name) => has(f, name)), [0, 0, 0, 1, 1, 1]);
  assert.equal(varbit(f, ESCAPING), 1);
});

test("the escaping slave shows once, as the last garment's box is continued", async (t) => {
  const f = await meet(t, { stage: 7, login: true });
  await play(f, ["Yes, I'll trade."], (line) => line.text.startsWith("The slave gives you a smelly pair"));
  const sent = () => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === ESCAPING).map(({ args }) => args[1]);
  assert.deepEqual([sent(), h.stage(f)], [[], 8]);
  await h.continueLine(f);
  assert.deepEqual(sent(), [1]);
});

const slaveClothes = (f) => ["SLAVE_ROBE", "SLAVE_SHIRT", "SLAVE_BOOTS"].map((name) => has(f, name));
const desertClothes = (f) => CLOTHES.map((name) => has(f, name));
const TRADE_LINE = "Great! You have the Desert Clothes!";
const journal = (f) => h.quest().buildJournal(f.player, h.quest()).join(" ");
/** The trade up to his last line before the clothes change hands, which has just set stage 8 (tick 15276). */
async function toTradeLine(t) {
  const f = await meet(t, { stage: 7, login: true });
  await play(f, ["Yes, I'll trade."], (line) => line.text.startsWith(TRADE_LINE));
  assert.equal(h.stage(f), 8);
  return f;
}
const TRADE_SPOILT = {
  "a garment is dropped": [(f) => { f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.DESERT_BOOTS, 1); }, [1, 1, 0]],
  "the player walks off": [(f) => walk(f, [3301, 3028]), [1, 1, 1]],
  ...Object.fromEntries(Object.entries(LEAVING).filter(([how]) => how !== "dies").map(([how, leave]) => [`the player ${how}`, [leave, [1, 1, 1]]])),
};
for (const [what, [spoil, left]] of Object.entries(TRADE_SPOILT)) {
  test(`no clothes change hands when ${what} on the slave's last line before it, and the next talk trades them`, async (t) => {
    const f = await toTradeLine(t);
    await spoil(f);
    h.ticks(f, 3);
    if (what === "a garment is dropped") await play(f);
    assert.deepEqual([h.stage(f), varbit(f, ESCAPING), slaveClothes(f), desertClothes(f)], [8, 0, [0, 0, 0], left]);
    assert.doesNotMatch(journal(f), /disguised as a slave/);
    f.player.setRegistered(true);
    f.player.moveTo(new h.core.Location(...AT_SLAVE));
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 2);
    assert.equal(varbit(f, ESCAPING), 0, "nor after logging in again");
    f.player.getInventory().adds(h.core.ItemIdentifiers.DESERT_BOOTS, 1 - has(f, "DESERT_BOOTS"));
    await h.talk(f, f.npcs[0]);
    await play(f, ["Yes, I'll trade."]);
    assert.deepEqual([h.stage(f), varbit(f, ESCAPING), slaveClothes(f), desertClothes(f)], [8, 1, [1, 1, 1], [0, 0, 0]]);
    assert.match(journal(f), /disguised as a slave/);
  });
}

test("a player who walks off between the garments has all three, and the slave stays as he was", async (t) => {
  const f = await meet(t, { stage: 7, login: true });
  await play(f, ["Yes, I'll trade."], (line) => line.text.startsWith("The slave gives you his dirty"));
  await walk(f, [3301, 3028]);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), varbit(f, ESCAPING), slaveClothes(f), desertClothes(f)], [8, 0, [1, 1, 1], [0, 0, 0]]);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f, ESCAPING), 0, "nor after logging in again");
});

test("three failures are counted and offered again; the fourth try always works", async (t) => {
  const f = await meet(t);
  roll(t, MISS);
  const lines = await play(f, [GO, AGAIN, AGAIN, AGAIN], (line) => line.text.startsWith("Great! You did it!"));
  assert.equal(lines.filter((line) => line.text === RETRY).length, 3);
  assert.deepEqual([varbit(f, ATTEMPTS), h.stage(f)], [3, 7]);
});

test("the failures are remembered after logging in again", async (t) => {
  const f = await meet(t);
  roll(t, MISS);
  await play(f, [GO, "I'll try something different instead."]);
  assert.equal(f.player.getAttribute("the-tourist-trap:picklock-attempts"), 1);
});

test("a guard who sees a failure: three lines that move on by themselves, then the search and the cell", async (t) => {
  const f = await meet(t, {}, [3300, 3028, 0]);
  roll(t, MISS);
  await play(f, [GO], (line) => /^You use some/.test(line.text));
  await h.continueLine(f);
  for (const cry of ["Oh oh!", "Oi, what are you two doing?"]) {
    until(f, () => writtenAt(f, cry) >= 0, 20);
    assert.equal(f.heads[NPC_HEAD], ALARMED_HEAD, cry);
    f.heads[NPC_HEAD] = undefined;
  }
  until(f, () => saidAt(f, "The guards search you!") >= 0, 20);
  const box = writtenAt(f, SPOTTED);
  assert.deepEqual([writtenAt(f, "Oh oh!") - box, writtenAt(f, "Oi, what are you two doing?") - box], [3, 7]);
  const search = saidAt(f, "The guards search you!");
  assert.equal(search - box, 11);
  until(f, () => where(f)[0] === CELL[0], 10);
  assert.equal(saidAt(f, "You are roughed up by the guards and manhandled into a cell.") - search, 4);
  assert.equal(f.tick - search, 8);
  assert.deepEqual([where(f), h.stage(f), varbit(f, BUSY)], [CELL, 6, 0]);
});

test("the recorded first try was seen from four tiles, and a guard further off sees nothing", async (t) => {
  const f = await meet(t, {}, [3297, 3028, 0]);
  roll(t, MISS);
  const lines = await play(f, [GO]);
  assert.equal(lines.at(-1).text, RETRY);
  assert.equal(saidAt(f, "The guards search you!"), -1);
});

for (const [how, leave] of Object.entries(LEAVING)) {
  for (const ticks of [1, 4, 9, 13, 17]) {
    test(`a player who ${how} ${ticks} ticks into being caught is let go, and not put in the cell`, async (t) => {
      const f = await meet(t, {}, [3300, 3028, 0]);
      roll(t, MISS);
      await play(f, [GO], (line) => /^You use some/.test(line.text));
      await h.continueLine(f);
      until(f, () => writtenAt(f, SPOTTED) >= 0, 4);
      h.ticks(f, ticks);
      leave(f);
      const at = where(f);
      h.ticks(f, 24);
      assert.deepEqual(where(f), how === "dies" ? RESPAWN : at);
      assert.deepEqual([varbit(f, BUSY), f.player.getPacketSender().getChatboxGroupId()], [0, -1]);
      if (how !== "dies") {
        f.player.moveTo(new h.core.Location(3222, 3218, 0));
        h.tick(f);
        await walk(f, [3223, 3218]);
        h.ticks(f, 3);
        assert.deepEqual(where(f), [3223, 3218, 0], "the player can walk again");
      }
    });
  }
}

test("the trade does not begin when a garment is dropped before it is agreed", async (t) => {
  const f = await meet(t);
  roll(t, HIT);
  await play(f, [GO], (line) => line.text.startsWith("Great! You did it!"));
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.DESERT_BOOTS, 1);
  await play(f, ["Yes, I'll trade."]);
  assert.deepEqual([h.stage(f), has(f, "SLAVE_ROBE"), has(f, "DESERT_SHIRT")], [7, 0, 1]);
});
