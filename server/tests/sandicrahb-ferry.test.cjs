// Run after `yarn build`: node --test tests/sandicrahb-ferry.test.cjs
// Sandicrahb's boat between the Hosidius beach and Crabclaw Isle (plugins/world/ferries/Sandicrahb.Ferries.js).
// The free trip and the way back are rsprox 3028's (revision 231, ticks 935-940 and 1294-1298); the fares, the paid talk
// and the refusal are the Wiki's (docs/sandicrahb-ferry.md). Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Diaries = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const DiaryProgress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");

const BEACH = { id: 7483, at: [1782, 3458, 0], stand: [1782, 3459, 0] };
const ISLE = { id: 7484, at: [1779, 3418, 0], stand: [1779, 3417, 0] };
const ISLE_LANDING = [1778, 3417, 0];
const BEACH_LANDING = [1784, 3458, 0];
const COINS = 995;
const TALK_TO = 1, TRAVEL = 3;
const FADE_OVERLAY = 174, MESSAGE_BOX = 229;
const BOX_TEXT = (MESSAGE_BOX << 16) | 3;
const FADE_OUT = [0, 255, 0, 0, 50], FADE_IN = [0, 0, 0, 255, 50];
const FERRY = "Can you ferry me to that island?";
const PAY = "Ok, here's the ridiculous sum of money...";
const WHY = "Why so much? You'd get more business if you charged less.";
const FREE_TEXT = "Sandicrahb transports you to Crabclaw Isle for free thanks to your completion of the Kourend & Kebos Medium diary.";
const REFUSAL = [
  "PLAYER: I don't have that sort of money!", "Sandicrahb: Then you do not belong on my island.", "PLAYER: Fine!",
  "Sandicrahb: Bye bye bwana.",
];
/** The fare by the highest Kourend & Kebos tier complete. */
const FARES = [[null, 10000, "10,000"], ["easy", 5000, "5,000"]];
let core;

before(async () => {
  await h.setup([BEACH.at, ISLE.at]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, dock, { coins = 0, tier = null } = {}) {
  const f = h.actor(t, { at: dock.stand, done: [] });
  f.npc = h.spawn(f, dock.id, dock.at);
  const diary = Diaries.BY_KEY.get("kourend");
  for (const name of tier ? ["easy", "medium"].slice(0, tier === "easy" ? 1 : 2) : []) {
    for (const task of diary.tiers[name].tasks) DiaryProgress.completeTask(f.player, diary, task.key);
  }
  h.ticks(f, 5); // a completed tier's own message comes first
  f.player.getDialogueManager().reset();
  if (coins) f.player.getInventory().add(new core.Item(COINS, coins), false);
  f.fades = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (target, group, ...rest) => {
    if (group === FADE_OVERLAY) f.fades.push({ tick: f.tick, args: rest[1]?.postScripts?.[0]?.args });
    return mount(target, group, ...rest);
  };
  return f;
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const coinsOf = (f) => f.player.getInventory().getAmount(COINS);
const travel = async (f) => {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: TRAVEL }]);
};

/** Ticks until the fade out starts, then through the trip; what the player sees, by tick from the fade out. */
function trip(f) {
  for (let i = 0; i < 10 && !f.fades.length; i++) h.tick(f);
  assert.ok(f.fades.length, "the trip starts");
  const start = f.fades[0].tick;
  const from = at(f).join();
  const sender = f.player.getPacketSender();
  const texts = f.calls.filter(({ name, args, tick }) => name === "sendString" && args[1] === BOX_TEXT && tick === start);
  const seen = { box: texts.length ? String(texts.at(-1).args[0]).replace(/<br>/g, " ") : null };
  const boxOpen = () => sender.getChatboxGroupId() === MESSAGE_BOX;
  if (seen.box !== null) assert.ok(boxOpen() && sender.isChatboxPauseOff((MESSAGE_BOX << 16) | 4), "the box has no continue");
  for (let i = 1; i <= 8; i++) {
    h.tick(f);
    if (seen.landed === undefined && at(f).join() !== from) seen.landed = f.tick - start;
    if (seen.boxClosed === undefined && !boxOpen()) seen.boxClosed = f.tick - start;
    if (seen.overlayClosed === undefined && !sender.isSubInterfaceOpen(FADE_OVERLAY)) seen.overlayClosed = f.tick - start;
  }
  seen.fades = f.fades.map(({ tick, args }) => [tick - start, args]);
  return seen;
}
const outward = (box) => ({ box, landed: 3, boxClosed: 5, overlayClosed: 5, fades: [[0, FADE_OUT], [3, FADE_IN]] });
const paidBox = (fare) => `You pay Sandicrahb ${fare} coins and depart for Crabclaw Isle.`;

test("with the medium diary the trip out is free, as recorded (rsprox 3028 ticks 926-940)", async (t) => {
  const f = actor(t, BEACH, { coins: 20000, tier: "medium" });
  const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO), [FERRY]);
  assert.deepEqual(said, [
    "Sandicrahb: Good day to you bwana.",
    `MENU[Select an option]: ${FERRY}|Who are you?|Good day to you too.|That's a nice boat!`,
    `PLAYER: ${FERRY}`,
    "Sandicrahb: Of course! I won't even charge you for the privilege.",
    "MENU[Select an option]: Sure.|Never mind.",
  ]);
  await h.choose(f, "Sure.");
  const answered = f.messages.length;
  await h.continueLine(f);
  assert.deepEqual(trip(f), outward(FREE_TEXT));
  assert.deepEqual(at(f), ISLE_LANDING);
  assert.equal(coinsOf(f), 20000);
  assert.deepEqual(f.messages.slice(answered).filter(({ text, type }) => type === undefined && text !== FREE_TEXT && !/music track/.test(text)), []);
});

test("the way back is free and has no box, as recorded (rsprox 3028 ticks 1291-1298)", async (t) => {
  const f = actor(t, ISLE);
  const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO));
  assert.deepEqual(said, [
    "Sandicrahb: Shall I return you to the beach?",
    "MENU[Select an option]: Yes please, I'm done here.|Actually, I've not quite finished yet, I'll stay.",
  ]);
  await h.choose(f, "Yes please, I'm done here.");
  await h.continueLine(f);
  const { boxClosed, ...seen } = trip(f);
  assert.deepEqual(seen, { box: null, landed: 2, overlayClosed: 4, fades: [[0, FADE_OUT], [2, FADE_IN]] });
  assert.deepEqual(at(f), BEACH_LANDING);
});

test("his menu comes back without the option just chosen (rsprox 3028 ticks 452 and 657)", async (t) => {
  for (const [pick, left] of [["That's a nice boat!", `${FERRY}|Who are you?|Good day to you too.`],
    ["Who are you?", `${FERRY}|Good day to you too.|That's a nice boat!`]]) {
    const f = actor(t, BEACH);
    const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO), [pick]);
    assert.equal(said.at(-1), `MENU[Select an option]: ${left}`);
  }
});

for (const [tier, fare, words] of FARES) {
  const name = tier ? `with the ${tier} diary` : "without a diary tier";
  const ask = (f) => h.converse(f, () => h.talk(f, f.npc, TALK_TO), [FERRY]);

  test(`${name} the trip costs ${words} coins, on Talk-to and on Travel`, async (t) => {
    const f = actor(t, BEACH, { coins: fare, tier });
    const said = await ask(f);
    assert.equal(said.at(-2), `Sandicrahb: Most certainly, but my services come at a price... of ${words} coins`);
    assert.equal(said.at(-1), `MENU[Select an option]: ${PAY}|Never mind.|${WHY}`);
    await h.choose(f, PAY);
    assert.equal(coinsOf(f), fare, "not before his answer is continued");
    await h.continueLine(f);
    assert.equal(coinsOf(f), 0);
    assert.deepEqual(trip(f), outward(paidBox(words)));
    assert.deepEqual(at(f), ISLE_LANDING);

    const g = actor(t, BEACH, { coins: fare + 1, tier });
    await travel(g);
    assert.deepEqual(trip(g), outward(paidBox(words)));
    assert.deepEqual(at(g), ISLE_LANDING);
    assert.equal(coinsOf(g), 1, "one fare");
  });

  test(`${name} one coin short of ${words} he refuses, on Talk-to and on Travel`, async (t) => {
    const f = actor(t, BEACH, { coins: fare - 1, tier });
    assert.deepEqual((await ask(f)).slice(-4), REFUSAL);
    const g = actor(t, BEACH, { coins: fare - 1, tier });
    assert.deepEqual(await h.converse(g, () => travel(g)), REFUSAL);
    for (const each of [f, g]) {
      h.ticks(each, 6);
      assert.deepEqual(each.fades, []);
      assert.deepEqual(at(each), BEACH.stand);
      assert.equal(coinsOf(each), fare - 1);
    }
  });

  test(`${name} "Why so much?" leads back to the fare or to his farewell`, async (t) => {
    const f = actor(t, BEACH, { coins: fare, tier });
    const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO), [FERRY, WHY]);
    assert.equal(said.at(-1), `MENU[Select an option]: ${FERRY}|That's too much for me.`);
    const again = await h.converse(f, () => h.choose(f, FERRY));
    assert.equal(again.at(-1), `MENU[Select an option]: ${PAY}|Never mind.|${WHY}`);
    const g = actor(t, BEACH, { coins: fare, tier });
    const refused = await h.converse(g, () => h.talk(g, g.npc, TALK_TO), [FERRY, WHY, "That's too much for me."]);
    assert.deepEqual(refused.slice(-4), ["PLAYER: That's too much for me.", ...REFUSAL.slice(1)]);
    assert.equal(coinsOf(g), fare);
  });
}

test("coins dropped after his menu opened get the refusal, and nothing is taken", async (t) => {
  const f = actor(t, BEACH, { coins: 10000 });
  await h.converse(f, () => h.talk(f, f.npc, TALK_TO), [FERRY]);
  await h.choose(f, PAY);
  f.player.getInventory().deleteNumber(COINS, 1);
  assert.deepEqual((await h.converse(f, () => h.continueLine(f))).slice(-4), REFUSAL);
  assert.equal(coinsOf(f), 9999);
  assert.deepEqual(f.fades, []);
});

test("Travel with the medium diary and Travel on the isle are free", async (t) => {
  const f = actor(t, BEACH, { coins: 10000, tier: "medium" });
  await travel(f);
  assert.deepEqual(trip(f), outward(FREE_TEXT));
  assert.equal(coinsOf(f), 10000);
  const g = actor(t, ISLE, { coins: 10000 });
  await travel(g);
  assert.equal(trip(g).landed, 2);
  assert.deepEqual(at(g), BEACH_LANDING);
  assert.equal(coinsOf(g), 10000);
});

test("a destination the player may not go to takes no fare", async (t) => {
  const f = actor(t, BEACH, { coins: 10000 });
  t.mock.method(core.TeleportHandler, "destinationAllowed", () => false);
  await travel(f);
  h.ticks(f, 8);
  assert.equal(coinsOf(f), 10000);
  assert.deepEqual(at(f), BEACH.stand);
});

test("a second click on Travel during the trip takes no second fare", async (t) => {
  const f = actor(t, BEACH, { coins: 20000 });
  await travel(f);
  for (let i = 0; i < 10 && !f.fades.length; i++) h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: TRAVEL }]);
  h.ticks(f, 8);
  assert.equal(coinsOf(f), 10000);
  assert.deepEqual(at(f), ISLE_LANDING);
});
