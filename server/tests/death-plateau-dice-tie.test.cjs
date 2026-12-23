// Run after `yarn build`: node --test tests/death-plateau-dice-tie.test.cjs
//
// Equal dice against Harold, as rsprox.com 105a3ef2f012432689795ce221c7ac21 (revision 242, normal world) shows them at
// tick 10151: 101 coins, Harold drunk, 1 and 2 against 2 and 1 (here all four dice show 1). Real packets, every
// plugin; what is checked is the bytes the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");

const DICE = 99;
const HAROLD = [2906, 3540, 1];
/** The jingles of the dice: "Bad Roll" and "Lucky Win". */
const JINGLES = [93, 94];
const DICE_TICKS = 6;
let I;
const component = (name) => h.core.CacheDefinitions.getComponentId(`death_dice:death_gamble_${name}`);

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2906, 3540]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** Bets `stake` and rolls a tie: the ticks after the Roll click on which "No winner!" is sent, and every jingle. */
async function tie(t, { drunk, stake }) {
  const f = h.actor(t, { stage: 50, at: [2906, 3539, 1], done: [] });
  f.player.setAttribute("death-plateau:harold-drunk", drunk);
  f.player.getInventory().adds(I.COINS, 1000);
  const session = f.player.getSession(), sender = f.player.getPacketSender();
  const sent = [], jingles = [];
  const send = session.sendClientPacket.bind(session), jingle = sender.sendJingle.bind(sender);
  session.sendClientPacket = (packet) => { sent.push([f.tick, Buffer.from(packet)]); return send(packet); };
  sender.sendJingle = (id, ...rest) => { jingles.push(id); return jingle(id, ...rest); };
  t.mock.method(Math, "random", () => 0);
  const harold = h.spawn(f, h.core.NpcIdentifiers.HAROLD, HAROLD);
  await h.converse(f, () => h.talk(f, harold), ["Would you like to gamble?"]);
  await h.converse(f, async () => { await f.connection.dispatch([{ type: "dialogue_amount", amount: stake }]); h.tick(f); });
  assert.equal(f.player.getInterfaceId(), DICE);
  h.ticks(f, 10);
  const rolled = f.tick + 1; // the click acts on the next tick
  await f.connection.dispatch([{ type: "widget_action", widgetId: component("roll_button"), groupId: DICE, childId: component("roll_button") & 0xffff, buttonNum: 1 }]);
  h.ticks(f, 8);
  const text = encodeWidgetSetText(component("result"), "No winner!");
  return { f, jingles, verdicts: sent.filter(([, packet]) => packet.equals(text)).map(([tick]) => tick - rolled) };
}
const coins = (f) => f.player.getInventory().getAmount(I.COINS);
const carryOn = (f) => h.converse(f, async () => {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: component("continue_button"), childIndex: -1 }]);
  h.tick(f);
});

test("a tie with a drunk Harold: \"No winner!\", no jingle, and he still pays his 100 and the IOU", async (t) => {
  const { f, jingles, verdicts } = await tie(t, { drunk: true, stake: 101 });
  assert.deepEqual(verdicts, [DICE_TICKS], "once, as the second die lies still");
  assert.deepEqual(jingles.filter((id) => JINGLES.includes(id)), []);
  const said = await carryOn(f);
  assert.ok(said.includes("Harold: Um...not enough money."), JSON.stringify(said));
  assert.deepEqual([coins(f), f.player.getInventory().getAmount(I.IOU), h.stage(f)], [1100, 1, 55]);
});

// Inferred: no public recording has a sober tie.
test("a sober tie says the same and returns the stake", async (t) => {
  const { f, jingles, verdicts } = await tie(t, { drunk: false, stake: 60 });
  assert.deepEqual(verdicts, [DICE_TICKS], "once, as the second die lies still");
  assert.deepEqual(jingles.filter((id) => JINGLES.includes(id)), []);
  assert.deepEqual(await carryOn(f), []);
  assert.deepEqual([coins(f), f.player.getInventory().getAmount(I.IOU), h.stage(f)], [1000, 0, 50]);
});
