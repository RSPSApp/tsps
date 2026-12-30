const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const protocol = require("../dist/net/protocol/ClientProtocol");

const MENU = 187, ROW = (MENU << 16) | 3, COINS = 995;
const labels = "Arceuus|Farming Guild|Hosidius South|Hosidius West|Kingstown|Kourend Woodland|Lovakengj|Mount Quidamortem|Northern Tundras|Port Piscarilius|Shayzien East|Shayzien West|(Cancel)";
const pick = (childIndex) => ({ type: "dialogue_continue", widgetId: ROW, childIndex });
const cart = { type: "object_option", id: 28835, x: 1218, y: 3738, clickType: 1 };

before(async () => {
  h.key = "the_forsaken_tower";
  h.tick = h.worldTick;
  await h.setup([[1218, 3738], [1590, 3621]], { definitions: true });
});
after(() => h.teardown());

function traveller(t, free, at) {
  const f = h.actor(t, { at, stage: free ? h.quest().completionValue : 0 });
  f.player.getInventory().adds(COINS, 40);
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  const session = f.player.getSession(), send = session.sendClientPacket;
  f.frames = [];
  t.mock.method(session, "sendClientPacket", function(frame) {
    f.frames.push(Buffer.from(frame));
    return send.call(this, frame);
  });
  return f;
}

async function open(f, click) {
  f.frames.length = 0;
  await f.connection.dispatch([click]);
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== MENU; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), MENU);
}

function menu(f, title) {
  const expected = [
    protocol.encodeRunClientScript(2524, [-1, -1]),
    protocol.encodeRunClientScript(217, [title, labels, 1]),
    protocol.encodeWidgetSetFlagsRangeV2(ROW, 0, 512, 1, 0),
  ];
  let index = -1;
  for (const frame of expected) {
    index = f.frames.findIndex((sent, i) => i > index && sent.equals(frame));
    assert.ok(index >= 0, title + " missing menu packet " + frame.toString("hex"));
  }
}

// Revision 243, fbaa54ea t44 and 9405d683 t6378 (187), f50eb361 t9997 (paid title).
for (const free of [false, true]) test("Lovakengj Travel shows " + (free ? "Free" : "20 coins") + " and Cancel", async (t) => {
  const f = traveller(t, free, [1218, 3737, 0]);
  await open(f, cart);
  const title = free ? "Minecart rides: Free" : "Minecart rides: 20 coins";
  menu(f, title);
  const at = f.player.getLocation().clone();
  await f.connection.dispatch([pick(12), pick(0)]);
  h.ticks(f, 6);
  assert.notEqual(f.player.getInterfaceId(), MENU);
  assert.ok(f.player.getLocation().equals(at));
  assert.equal(f.player.getInventory().getAmount(COINS), 40);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  await open(f, cart);
  menu(f, title);
  assert.equal(f.player.getInventory().getItems()[0].getId(), COINS);
  await f.connection.dispatch([{ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 }]);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), MENU);
  await f.connection.dispatch([pick(0)]);
  h.ticks(f, 6);
  assert.ok(!f.player.getLocation().equals(at));
  assert.equal(f.player.getInventory().getAmount(COINS), free ? 40 : 20);
});

const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const MAIN = (161 << 16) | 16, CHAT = (162 << 16) | 568;
const start = [1218, 3737, 0];

async function stale(f) {
  await f.connection.dispatch([pick(0)]);
  h.ticks(f, 6);
  assert.equal(f.player.getInventory().getAmount(COINS), 40);
  assert.ok(f.player.getLocation().equals(new h.core.Location(...start)));
  assert.notEqual(f.player.getInterfaceId(), MENU);
}

async function retry(f) {
  await open(f, cart);
  await f.connection.dispatch([pick(0)]);
  h.ticks(f, 6);
  assert.equal(f.player.getInventory().getAmount(COINS), 20);
}

for (const amount of [true, false]) for (const held of [true, false]) {
  test("A " + (held ? "held " : "same-turn ") + (amount ? "amount" : "text") + " reply retires Travel", async (t) => {
    const f = traveller(t, false, start), p = f.player, sender = p.getPacketSender();
    await open(f, cart);
    const replies = [], action = { execute(...args) { replies.push(args); } };
    if (amount) {
      p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Name?");
    }
    if (held) h.tick(f);
    assert.ok(sender.hasInputPrompt());
    const answer = amount ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "test" };
    await f.connection.dispatch([answer, pick(0)]);
    h.tick(f);
    assert.equal(replies.length, 1);
    assert.ok(replies[0].includes(amount ? 4 : "test"));
    await stale(f);
    await retry(f);
  });
}

for (const cover of ["creation", "direct", "modal 0", "modal 3", "dialogue", "same tile"]) {
  test("An old Travel pick cannot displace " + cover, async (t) => {
    const f = traveller(t, false, start), p = f.player, sender = p.getPacketSender();
    await open(f, cart);
    let target = CHAT;
    if (cover === "creation") sender.sendCreationMenu(new CreationMenu("Make?", [995], { execute() {} }));
    if (cover === "direct") sender.sendSubInterface(CHAT, 270, 0);
    if (cover.startsWith("modal")) {
      target = MAIN;
      sender.sendSubInterface(MAIN, 94, Number(cover.at(-1)));
    }
    if (cover === "dialogue") {
      p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another conversation.")));
    }
    if (cover === "same tile") p.moveTo(p.getLocation().clone());
    const mount = sender.getSubInterfaceAt(target);
    if (cover !== "same tile") assert.ok(mount);
    h.tick(f);
    await stale(f);
    assert.equal(sender.getSubInterfaceAt(target), mount);
    if (cover === "creation") assert.ok(p.getCreationMenu());
    p.closeInterruptibleInterfaces();
    await retry(f);
  });
}
