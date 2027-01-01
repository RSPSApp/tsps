const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { widget, send } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Gambles = require("../plugins/minigames/barbarianassault/Gambles.BarbarianAssault");
const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");
const Tutorial = require("../plugins/minigames/barbarianassault/Tutorial.BarbarianAssault");
const { ROLE, ROLES } = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");

before(() => h.setup([[2536, 3575]], { definitions: true }));
after(h.teardown);

async function shop(t) {
  // Normal world 662, t908, at the end of the approach to Connad.
  const f = h.actor(t, { at: [2536, 3575, 0] });
  f.player.setAttribute(Tutorial.ATTRIBUTE, Tutorial.SKIPPED);
  Points.setPoints(f.player, ROLE.ATTACKER, 500);
  const npc = h.spawn(f, 1656, [2537, 3576, 0]);
  h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: npc.getDefinition().getActions().indexOf("Get-rewards") + 1 }]);
  for (let i = 0; i < 8 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 491);
  await send(f, widget(491, 3, { slot: 0, itemId: -1 }));
  return f;
}

test("Get-rewards grants a role upgrade, then a teleport on the spot cancels the next purchase", async t => {
  const f = await shop(t);
  const accept = () => send(f, widget(491, 8, { slot: -1, itemId: -1 }));
  await accept();
  assert.equal(Points.level(f.player, ROLE.ATTACKER), 2);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
  f.player.setTeleporting(true);
  f.player.setTeleporting(false);
  h.tick(f);
  await accept();
  assert.equal(Points.level(f.player, ROLE.ATTACKER), 2);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
  assert.equal(f.player.getInterfaceId(), -1);
});

test("a walk cancels a queued reward purchase", async t => {
  const f = await shop(t);
  await f.connection.dispatch([{ type: "move", worldX: 2535, worldY: 3574, modifierFlags: 0 }, widget(491, 8, { slot: -1, itemId: -1 })]);
  h.tick(f);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 500);
  assert.notEqual(f.player.getInterfaceId(), 491);
});

// The client's own bytes, for windows a player can open while walking up, talking or choosing.
const WINDOWS = {
  "All Settings": [134, () => "1700740020ffffffff"],
  "equipment stats": [84, () => "1701830001ffffffff"],
  "items kept on death": [4, () => "1701830005ffffffff"],
  "the XP drops setup": [137, () => `19${h.core.CacheDefinitions.getComponentId("orbs:xp_drops").toString(16).padStart(8, "0")}ffffffff`],
};
const ACCEPT = "1701eb0008ffffffff";
const row = number => `1701eb0003${(number - 1).toString(16).padStart(4, "0")}ffff`;
const proceed = group => `3eff7f${((group << 16) | 5).toString(16).padStart(8, "0")}`;
const choose = choice => `3e00${(choice + 128).toString(16)}00db0001`;

/** One turn with the packets the client sent in it. */
async function bytes(f, ...frames) {
  for (const frame of frames) await f.connection.dispatch(decodeClientPackets(Buffer.from(frame, "hex")));
  h.tick(f);
}

const chatbox = f => f.player.getPacketSender().getChatboxGroupId();

async function approach(t, option, at = [2536, 3575, 0]) {
  const f = h.actor(t, { at });
  f.player.setAttribute(Tutorial.ATTRIBUTE, Tutorial.SKIPPED);
  Points.setWave(f.player, 3);
  for (const role of ROLES) Points.setPoints(f.player, role, 500);
  const npc = h.spawn(f, 1656, [2537, 3576, 0]);
  h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: npc.getDefinition().getActions().indexOf(option) + 1 }]);
  h.tick(f);
  return f;
}

/** Through Connad's menu to the line `text`. */
async function talk(t, text) {
  const f = await approach(t, "Talk-to");
  for (let i = 0; i < 20 && h.shown(f)?.text !== text; i++) {
    const menu = h.MultiChatboxPrompt.getPending(f.player);
    if (menu) await bytes(f, choose(menu.options.indexOf("Can I trade some of my points?") + 1));
    else if (chatbox(f) >= 0) await bytes(f, proceed(chatbox(f)));
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, text);
  return f;
}

test("All Settings opened on the way to Connad does not keep the shop shut", async t => {
  const f = await approach(t, "Get-rewards", [2530, 3570, 0]);
  await bytes(f, WINDOWS["All Settings"][1]());
  assert.equal(f.player.getInterfaceId(), 134);
  for (let i = 0; i < 12 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 491);
  await bytes(f, row(1));
  await bytes(f, ACCEPT);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
});

for (const [name, [group, frame]] of Object.entries(WINDOWS)) {
  test(`the trade talk goes on to a purchase with ${name} open`, async t => {
    for (const line of ["Can I trade some of my points?", "Of course."]) {
      const f = await talk(t, line);
      await bytes(f, frame());
      h.tick(f);
      assert.equal(f.player.getInterfaceId(), group);
      for (let i = 0; i < 2 && chatbox(f) >= 0; i++) await bytes(f, proceed(chatbox(f)));
      assert.equal(f.player.getInterfaceId(), 491, line);
      await bytes(f, row(11));
      await bytes(f, ACCEPT);
      assert.equal(f.player.getInventory().getAmount(10552), 1);
      for (const role of ROLES) assert.equal(Points.points(f.player, role), 400);
    }
  });

  test(`the gamble question takes its answer with ${name} open, once`, async t => {
    const f = await approach(t, "Get-rewards");
    for (let i = 0; i < 4 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
    await bytes(f, row(14));
    await bytes(f, ACCEPT);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getTitle(), Gambles.PROMPT);
    await bytes(f, frame());
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), group);
    await bytes(f, choose(2), choose(2));
    assert.deepEqual(ROLES.map(role => Points.points(f.player, role)), ROLES.map(role => role === ROLE.DEFENDER ? 300 : 500));
    assert.equal(Points.gambleCount(f.player, "low"), 1);
    assert.ok(f.player.getInventory().getFreeSlots() < 28, "the prize arrived");
  });
}

test("a message box or an amount prompt over the open shop leaves it usable", async t => {
  for (const cover of [
    f => h.core.StatementDialogue.send(f.player, "An unrelated line."),
    f => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("Amount"); },
    f => f.player.getPacketSender().sendVarbit(12393, 1),
  ]) {
    const f = await approach(t, "Get-rewards");
    for (let i = 0; i < 4 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
    await bytes(f, row(1));
    cover(f);
    h.tick(f);
    await bytes(f, ACCEPT);
    assert.equal(f.player.getInterfaceId(), 491);
    assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
  }
});

// Op 2 of an item in the pack: Swing on the toy horsey, Read on the dossier. Both hold the player for some ticks.
const HOLDS = { "a swung toy": 716, "a dossier": 9589 };
const op2 = (slot, id) => `1900950000${slot.toString(16).padStart(4, "0")}${id.toString(16).padStart(4, "0")}`;

async function held(f, id) {
  f.player.getInventory().adds(id, 1);
  await bytes(f, op2(f.player.getInventory().getSlotForItemId(id), id));
  assert.ok(f.player.getMovementQueue().isMovementBlocked(), "the item holds the player");
}

for (const [name, id] of Object.entries(HOLDS)) {
  test(`${name} that holds the player leaves the open shop usable`, async t => {
    const f = await approach(t, "Get-rewards");
    for (let i = 0; i < 4 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
    await held(f, id);
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), 491);
    await bytes(f, row(1));
    await bytes(f, ACCEPT);
    for (let i = 0; i < 8 && Points.points(f.player, ROLE.ATTACKER) === 500; i++) h.tick(f);
    assert.equal(Points.points(f.player, ROLE.ATTACKER), 300);
    assert.equal(f.player.getInterfaceId(), 491);
  });
}

test("a toy swung in front of the open shop still leads to the gamble question and its prize", async t => {
  const f = await approach(t, "Get-rewards");
  for (let i = 0; i < 4 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
  await held(f, HOLDS["a swung toy"]);
  await bytes(f, row(14), ACCEPT);
  for (let i = 0; i < 8 && !h.MultiChatboxPrompt.getPending(f.player) && chatbox(f) < 0; i++) h.tick(f);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getTitle(), Gambles.PROMPT);
  await bytes(f, choose(2));
  assert.equal(Points.points(f.player, ROLE.DEFENDER), 300);
  assert.equal(Points.gambleCount(f.player, "low"), 1);
});

test("All Settings opened in place of the shop ends the visit: a late Accept spends nothing", async t => {
  const f = await approach(t, "Get-rewards");
  for (let i = 0; i < 4 && f.player.getInterfaceId() !== 491; i++) h.tick(f);
  await bytes(f, row(1));
  await bytes(f, WINDOWS["All Settings"][1](), ACCEPT);
  assert.equal(f.player.getInterfaceId(), 134);
  assert.equal(Points.points(f.player, ROLE.ATTACKER), 500);
});
