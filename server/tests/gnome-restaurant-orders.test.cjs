require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send, widget, each, AWAY, CLICKS, OTHER_BOXES, readyToTeleport } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Orders = require("../plugins/minigames/gnomerestaurant/Orders.GnomeRestaurant");
const data = require("../plugins/minigames/gnomerestaurant/data/gnome-restaurant-orders.json");
const obstacle = require("../plugins/skills/agility/ObstacleRunner.Agility");
const CHAT = (162 << 16) | 568;
before(() => h.setup([[2439, 3502], [2434, 3403], [3222, 3218]], { definitions: true }));
after(h.teardown);
const sender = f => f.player.getPacketSender();
const inventory = f => f.player.getInventory();
const session = f => Orders.sessionOf(f.player);
const box = () => h.core.ItemIdentifiers.ALUFT_ALOFT_BOX;
const reply = (f, group, childIndex = -1) => send(f, { type: "dialogue_continue",
  widgetId: (group << 16) | (group === 219 ? 1 : group === 229 ? 4 : 5), childIndex });
const pick = (f, n) => reply(f, 219, n);
const check = f => send(f, { type: "inventory_action", widgetId: h.core.Inventory.INTERFACE_ID,
  itemId: box(), slot: inventory(f).getSlotForItemId(box()), option: "Check" });

function cook(t, at = [2439, 3501, 1]) {
  const f = h.actor(t, { at, attributes: { "gnome-restaurant:tutorial-aluft": 6, "gnome-restaurant:tutorial-blurberry": 6 } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.COOKING, 82, false).setCurrentLevel(h.core.Skill.COOKING, 82, false);
  f.junior = h.spawn(f, h.core.NpcIdentifiers.GIANNE_JNR_, [2439, 3502, 1]);
  h.ticks(f, 2);
  t.after(() => Orders._test.abandon({ player: f.player }));
  return f;
}

function offer(f, customer = "Froono", dish = "Fruit batta") {
  const people = data.recipients.filter(r => r.tier === "easy");
  const roll = (list, name) => (list.findIndex(r => r.name === name) + 0.5) / list.length;
  const rolls = [roll(data.items.easy, dish), roll(people, customer)];
  Orders._test.offerOrder(f.player, "easy", () => rolls.shift());
}

function shown(f) {
  const current = f.player.getDialogueManager().getCurrent();
  if (current instanceof h.core.OptionDialogue) return { title: current.getTitle(), text: current.getOptions().join("|") };
  return h.shown(f);
}

async function question(f) {
  offer(f);
  await reply(f, 231);
  await reply(f, 231);
  assert.equal(shown(f)?.title, "Take this order?");
}

test("first Talk-to, explanation, ready, tier and echo precede assignment", async t => {
  const f = cook(t);
  await h.talk(f, f.junior);
  assert.match(shown(f)?.text, /welcome to Aluft Aloft/);
  await reply(f, 231);
  await pick(f, 1);
  await reply(f, 217);
  for (let i = 0; i < 3; i++) await reply(f, 231);
  assert.equal(sender(f).getVarbit(2487), 1);
  await pick(f, 4);
  await reply(f, 217);
  assert.match(shown(f)?.text, /reminder/);
  await pick(f, 1);
  assert.equal(session(f), undefined);
  await reply(f, 217);
  assert.equal(session(f)?.tier, "easy");
  assert.equal(inventory(f).getAmount(box()), 1);
});

for (const [customer, dish, who, food] of [["Rometti", "Toad batta", 6, 10], ["Dalila", "Fruit batta", 20, 9],
  ["Meegle", "Short green guy", 13, 8], ["Froono", "Fruit batta", 16, 9]]) {
  test(customer + " gets an order before confirmation and Check replaces the choice", async t => {
    const f = cook(t);
    offer(f, customer, dish);
    const job = session(f);
    assert.equal(job?.npcName, customer);
    assert.equal(inventory(f).getAmount(box()), 1);
    assert.equal(sender(f).getVarp(836), Math.floor((job.deadline - 360000) / 60000));
    assert.deepEqual([2478, 2479, 2484, 2483].map(id => sender(f).getVarbit(id)), [1, 5, who, food]);
    assert.equal(shown(f).text, customer + " wants a " + dish.toLowerCase());
    await reply(f, 231);
    await reply(f, 231);
    assert.equal(shown(f).title, "Take this order?");
    await check(f);
    assert.equal(sender(f).getSubInterfaceAt(CHAT)?.groupId, 229);
    assert.match(shown(f).text, /about 6 minutes/);
    await reply(f, 229);
    assert.match(shown(f).title, /where to find/);
    await pick(f, 1);
    assert.equal(shown(f).text, job.hint);
    await reply(f, 229);
    assert.equal(session(f), job);
  });
}

test("full inventory rejects assignment, capped retries reuse one box only through Talk-to", async t => {
  const f = cook(t), inv = inventory(f);
  inv.adds(h.core.ItemIdentifiers.LOGS, 28);
  offer(f);
  assert.equal(session(f), undefined);
  inv.deleteNumber(h.core.ItemIdentifiers.LOGS, 2);
  f.player.setAttribute("gnome-restaurant:credits", 120);
  Orders._test.getEasyJob({ player: f.player, npc: f.junior, npcId: f.junior.getId() });
  assert.equal(session(f), undefined);
  for (let i = 0; i < 2; i++) {
    const old = session(f);
    if (i) { f.player.closeInterruptibleInterfaces(); await h.talk(f, f.junior); }
    await reply(f, 231);
    await reply(f, 231);
    await pick(f, 1);
    await reply(f, 217);
    await pick(f, 1);
    await reply(f, 217);
    assert.ok(session(f));
    assert.notEqual(session(f), old);
    assert.equal(inv.getAmount(box()), 1);
  }
});

for (const capped of [false, true]) {
  test("Reminder returns to tiers for " + (capped ? "a capped worker with an order" : "a returning worker"), async t => {
    const f = cook(t);
    sender(f).sendVarbit(2487, 1);
    if (capped) {
      offer(f);
      f.player.closeInterruptibleInterfaces();
      f.player.setAttribute("gnome-restaurant:credits", 120);
    }
    const old = session(f);
    await h.talk(f, f.junior);
    if (capped) {
      await reply(f, 231);
      await reply(f, 231);
      await pick(f, 1);
    }
    await reply(f, 217);
    await pick(f, 3);
    assert.equal(shown(f)?.text, "I could do with a reminder of how this game works.");
    await reply(f, 217);
    for (const line of [/Once you are working/, /Don't take too long/, /If you complete the delivery/]) {
      assert.match(shown(f)?.text, line);
      await reply(f, 231);
    }
    await pick(f, 4);
    await reply(f, 217);
    assert.match(shown(f)?.text, /reminder/);
    assert.equal(session(f), old);
    await pick(f, 1);
    await reply(f, 217);
    assert.equal(session(f)?.tier, "easy");
    assert.notEqual(session(f), old);
    assert.equal(inventory(f).getAmount(box()), 1);
  });
}

const walk = f => send(f, { type: "move", worldX: 3227, worldY: 3218, modifierFlags: 0 });

async function walkingCook(t) {
  const f = cook(t, [3222, 3218, 0]);
  offer(f);
  f.player.closeInterruptibleInterfaces();
  await walk(f);
  assert.ok(f.player.getMovementQueue().size());
  return f;
}

test("Check keeps the queued walk and accepts Continue at arrival", async t => {
  const f = await walkingCook(t);
  await check(f);
  h.ticks(f, 9);
  assert.equal(f.player.getLocation().getX(), 3227);
  assert.equal(sender(f).getSubInterfaceAt(CHAT)?.groupId, 229);
  await reply(f, 229);
  assert.match(shown(f)?.title, /where to find/);
});

test("Check keeps the queued walk but rejects Continue after another click or replacement", async t => {
  for (const click of [true, false]) {
    const f = await walkingCook(t);
    await check(f);
    assert.equal(sender(f).getSubInterfaceAt(CHAT)?.groupId, 229);
    assert.ok(f.player.getMovementQueue().size());
    if (click) await walk(f);
    else f.player.getMovementQueue().addFirstStep(new h.core.Location(3227, 3218, 0));
    await reply(f, 229);
    assert.doesNotMatch(shown(f)?.title ?? "", /where to find/);
  }
});

const exits = {
  ...AWAY, ...CLICKS,
  force: f => f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1)),
  obstacle: f => obstacle.run({ player: f.player }, [{ wait: 2 }]),
  prayer: f => send(f, widget(541, 9)),
  quick: f => send(f, widget(541, 4)),
  emote: f => send(f, { type: "emote", index: 0, loop: false }),
  logout: f => f.player.onLogout(),
  stopCalledOff: () => h.PM.emitServerShutdown({ timestamp: Date.now() }),
  bank: f => f.player.getBank(0).open(),
  modal: f => sender(f).sendSubInterface((161 << 16) | 16, 392, 0),
  remount: f => sender(f).sendSubInterface(CHAT, 219, 0),
  creation: f => sender(f).sendCreationMenu(new h.core.CreationMenu("Other", [952], { execute() {} })),
  statement: OTHER_BOXES["a statement"],
  unwatched(f) {
    sender(f).sendInterface(392);
    f.player.setInterfaceId(-1);
  },
};

function guardTests(name, open, stale, verify) {
  test(name + " rejects stale replies on movement, replacement and shutdown", async () => {
    const { TeleportType, TeleportHandler, Location } = h.core;
    const routes = { ...exits };
    for (const [key, type] of Object.entries(TeleportType)) if (type instanceof TeleportType)
      routes[key] = f => TeleportHandler.teleport(f.player, new Location(3222, 3218, 0), type, false);
    for (const [label, leave] of Object.entries(routes)) await each(async t => {
      const f = cook(t);
      if (label.includes("teleport")) readyToTeleport(f);
      if (label === "unwatched") { f.player.setPlayerBot(true); assert.ok(f.player.isUnwatchedBot()); }
      await open(f);
      await leave(f);
      const mount = sender(f).getSubInterfaceAt(CHAT);
      await stale(f);
      verify(f, label);
      if (["remount", "creation", "statement"].includes(label)) {
        assert.ok(mount);
        // Another statement owns the same 229:4 Continue, so it answers that packet itself.
        if (label === "statement" && name === "handover") assert.equal(shown(f), null);
        else assert.equal(sender(f).getSubInterfaceAt(CHAT), mount);
      }
      if (label === "bank") assert.equal(f.player.getInterfaceId(), 12);
      if (label === "stopCalledOff") { await check(f); assert.match(shown(f).text, /current customer/); }
    });
  });
  test(name + " yields to held and same-turn amount and text prompts", async () => {
    for (const held of [false, true]) for (const number of [false, true]) await each(async t => {
      const f = cook(t);
      await open(f);
      let result;
      const action = { execute(value) { result = value; } };
      if (number) {
        f.player.setEnteredAmountAction(action);
        sender(f).sendEnterAmountPrompt("Amount?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender(f).sendEnterInputPrompt("Name?");
      }
      if (held) h.tick(f);
      await send(f, number ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
      assert.equal(result, number ? 7 : "test");
      await stale(f);
      verify(f, "prompt");
      await check(f);
      assert.match(shown(f).text, /current customer/);
    });
  });
}

guardTests("take order", question, f => pick(f, 2), (f, label) => {
  assert.doesNotMatch(shown(f)?.text ?? "", /sure you want/, label);
  assert.equal(f.player.getAttribute("gnome-restaurant:lockouts"), undefined);
});

test("automatic expiry keeps the queued walk and accepts Continue at arrival", async t => {
  const f = await walkingCook(t);
  session(f).deadline = Date.now() - 1;
  Orders._test.tick();
  h.ticks(f, 9);
  assert.equal(f.player.getLocation().getX(), 3227);
  assert.equal(sender(f).getSubInterfaceAt(CHAT)?.groupId, 229);
  assert.match(shown(f)?.text, /Your delivery is too late!/);
  await reply(f, 229);
  assert.equal(shown(f), null);
});

// Tick numbers and UTC seconds from world 516. Open the bank only for
// windows that cover a scheduled check, keeping the real inventory intact.
for (const [start, seconds, warnings, end, banks] of [
  [9470, 6, [9489, 9595, 9695, 9795, 9921, 10036], 10136, [[9577, 9595], [9855, 9921], [10016, 10036]]],
  [11087, 16, [11107, 11207, 11307, 11407, 11507, 11607], 11766, [[11693, 11766]]],
  [10184, 14, [10203, 10320, 10420, 10520, 10653], 10769, [[10297, 10320], [10590, 10653], [10735, 10769]]],
]) {
  test("countdown from t" + start + " delays each due warning and expiry until the bank closes", t => {
    const f = cook(t);
    const base = 1800000000000 + seconds * 1000;
    let now = base;
    t.mock.method(Date, "now", () => now);
    offer(f);
    const notices = [];
    for (let tick = start; tick <= end; tick++) {
      now = base + (tick - start) * 600;
      if (tick === warnings[0] || banks.some(([, close]) => close === tick)) f.player.closeInterruptibleInterfaces();
      if (banks.some(([open]) => open === tick)) f.player.getBank(0).open();
      const before = f.messages.length;
      Orders._test.tick();
      for (const { text } of f.messages.slice(before)) if (text.includes("less than")) notices.push([tick, text]);
      if (tick < end) assert.ok(session(f), "still active at " + tick);
    }
    assert.deepEqual(notices, warnings.map((tick, i) => [tick, "You have less than " +
      (i === 5 ? "a minute" : (6 - i) + " minutes") + " to deliver your current Aluft Aloft Delivery."]));
    assert.equal(session(f), undefined);
    assert.equal(inventory(f).getAmount(box()), 0);
    assert.equal(sender(f).getSubInterfaceAt(CHAT).groupId, 229);
    assert.match(shown(f).text, /Your delivery is too late!/);
    assert.deepEqual([2478, 2479, 2483, 2484].map(id => sender(f).getVarbit(id)), [0, 0, 0, 0]);
  });
}

const nextNpc = f => reply(f, 231);
const nextCheck = f => reply(f, 229);
const firstChoice = f => pick(f, 1);
const secondChoice = f => pick(f, 2);
for (const [name, steps, answer, minutes = 6, tick = true] of [
  ["Check directly", [], check, 6, false],
  ["Check after a covered tick", [], check],
  ["offer hint", [], nextNpc],
  ["take order", [nextNpc, nextNpc], firstChoice],
  ["decline order", [nextNpc, nextNpc], secondChoice],
  ["confirm refusal", [nextNpc, nextNpc, secondChoice, nextNpc], secondChoice, 7],
  ["Check Continue", [check], nextCheck],
  ["location hint", [check, nextCheck], firstChoice],
]) {
  test("covered deadline expires once on " + name, async t => {
    const f = cook(t);
    let now = 1800000014000;
    t.mock.method(Date, "now", () => now);
    offer(f);
    for (const step of steps) await step(f);
    now += minutes * 60000;
    if (tick) Orders._test.tick();
    assert.ok(session(f));
    await answer(f);
    assert.equal(Orders._test.isLocked(f.player, "easy"), false);
    assert.equal(session(f), undefined);
    assert.equal(inventory(f).getAmount(box()), 0);
    assert.match(shown(f)?.text, /Your delivery is too late!/);
    await reply(f, 229);
    Orders._test.tick();
    assert.equal(sender(f).getSubInterfaceAt(CHAT), undefined);
    assert.equal(f.messages.filter(m => m.text.includes("Your delivery is too late!")).length, 1);
    offer(f);
    assert.equal(session(f)?.tier, "easy");
  });
}

test("covered deadline prevents a capped reroll on the final Continue", async t => {
  const f = cook(t);
  let now = 1800000014000;
  t.mock.method(Date, "now", () => now);
  offer(f);
  f.player.closeInterruptibleInterfaces();
  f.player.setAttribute("gnome-restaurant:credits", 120);
  await h.talk(f, f.junior);
  await reply(f, 231);
  await reply(f, 231);
  await pick(f, 1);
  await reply(f, 217);
  await pick(f, 1);
  now += 6 * 60000;
  await reply(f, 217);
  assert.equal(session(f), undefined);
  assert.equal(inventory(f).getAmount(box()), 0);
  assert.match(shown(f)?.text, /Your delivery is too late!/);
});

test("warning waits through order questions, survives called-off shutdown and ends on real logout", async t => {
  const f = cook(t);
  await question(f);
  const warnings = () => f.messages.filter(m => m.text.includes("less than"));
  Orders._test.tick();
  assert.equal(warnings().length, 0);
  exits.stopCalledOff();
  Orders._test.tick();
  assert.equal(warnings().length, 1);
  f.player.onLogout();
  for (let tick = 0; tick < 101; tick++) Orders._test.tick();
  assert.equal(session(f), undefined);
  assert.equal(warnings().length, 1);
});

test("successful run countdown warns at t12047 and t12147 without ending the job", t => {
  const f = cook(t);
  let now = 1800000040000;
  t.mock.method(Date, "now", () => now);
  offer(f);
  const notices = [];
  for (let tick = 12028; tick <= 12210; tick++, now += 600) {
    if (tick === 12047) f.player.closeInterruptibleInterfaces();
    const before = f.messages.length;
    Orders._test.tick();
    if (f.messages.slice(before).some(m => m.text.includes("Aluft Aloft Delivery"))) notices.push(tick);
  }
  assert.deepEqual(notices, [12047, 12147]);
  assert.equal(session(f)?.npcName, "Froono");
  assert.equal(sender(f).getVarbit(2478), 1);
});

test("occupied Inventory preserves the choice and confirmation clears the box", async t => {
  const f = cook(t);
  await question(f);
  assert.equal(inventory(f).getItems()[0].getId(), box());
  await send(f, widget(161, 62));
  h.tick(f);
  await pick(f, 2);
  assert.match(shown(f).text, /sure you want/);
  await reply(f, 231);
  await pick(f, 2);
  assert.equal(session(f), undefined);
  assert.equal(inventory(f).getAmount(box()), 0);
  assert.equal(sender(f).getVarbit(2478), 0);
});

async function handover(f) {
  offer(f);
  const inv = inventory(f);
  inv.adds(session(f).itemId, 1);
  f.player.closeInterruptibleInterfaces();
  f.customer = h.spawn(f, h.core.NpcIdentifiers.FROONO, [2438, 3501, 1]);
  await h.talk(f, f.customer);
  assert.equal(shown(f)?.text, "You hand over your delivery of a fruit batta to Froono");
  assert.equal(sender(f).getSubInterfaceAt(CHAT)?.groupId ?? sender(f).getChatboxGroupId(), 229);
  assert.equal(Orders.creditsOf(f.player), 0);
}

test("handover sequence plays once on valid Continue and never after interruption or lost custody", async t => {
  for (const route of ["walk", "missing box", "valid"]) {
    const f = cook(t);
    const animation = t.mock.method(f.player, "performAnimation");
    const count = () => animation.mock.calls.filter(call => call.arguments[0]?.getId?.() === 4540).length;
    await handover(f);
    assert.equal(count(), 0);
    if (route === "walk") await walk(f);
    if (route === "missing box") inventory(f).deleteNumber(box(), 1);
    await reply(f, 229);
    await reply(f, 229);
    assert.equal(count(), route === "valid" ? 1 : 0, route);
  }
});

test("Froono payout follows Continue once, with XP, tip, loot scripts, counters and credit box", async t => {
  const f = cook(t);
  const scripts = [], out = sender(f), script = out.sendClientScript.bind(out);
  out.sendClientScript = (...args) => { scripts.push(args); return script(...args); };
  f.player.setAttribute("loot-tracker:next-key", 59395);
  const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.COOKING);
  const initial = xp();
  await handover(f);
  const dish = session(f).itemId;
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(inventory(f).getAmount(dish), 1);
  assert.equal(inventory(f).getAmount(box()), 1);
  const rng = t.mock.method(Math, "random", () => 0);
  await reply(f, 229);
  assert.equal(inventory(f).getAmount(dish), 1);
  assert.equal(inventory(f).getAmount(box()), 1);
  assert.equal(Orders.creditsOf(f.player), 0);
  assert.equal(xp(), initial);
  h.tick(f);
  rng.mock.restore();
  assert.equal(shown(f)?.text, "Hee Hee Hee. It worked! Thanks mister.");
  assert.equal(inventory(f).getAmount(dish), 0);
  assert.equal(inventory(f).getAmount(box()), 0);
  assert.equal(inventory(f).getAmount(995), 2);
  assert.equal(xp() - initial, 80);
  const diary = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  assert.ok(diary.doneTasks(f.player, { key: "western" }).has("complete-a-delivery-for-the-gnome-restaurant"));
  assert.equal(session(f), undefined);
  assert.ok(f.messages.some(m => m.type === h.core.ChatType.SPAM && m.text === "Froono gives you some coins as a tip."));
  assert.deepEqual(scripts.filter(([id]) => [7197, 7198].includes(id)), [[7197, 8, 59395, 3, -1], [7198, 8, 59395, 995, 2]]);
  assert.deepEqual([11960, 2480, 2478, 2479, 2483, 2484].map(id => out.getVarbit(id)), [1, 1, 0, 0, 0, 0]);
  await reply(f, 231);
  assert.equal(shown(f)?.text, "You have one credit towards your free delivery token. You are not eligible to get gnome food delivered to you yet.");
  await reply(f, 229);
  await reply(f, 229);
  assert.equal(inventory(f).getAmount(995), 2);
  assert.equal(Orders.creditsOf(f.player), 1);
});

for (const which of ["dish", "box"]) test("handover custody of the exact " + which + " object and slot", async () => {
  for (const change of ["moved", "substituted", "gone", "changed id"]) await each(async t => {
    const f = cook(t);
    await handover(f);
    const job = session(f), inv = inventory(f);
    const id = which === "dish" ? job.itemId : box();
    const slot = inv.getSlotForItemId(id);
    inv.adds(id, 1);
    if (change === "moved") inv.swap(slot, 12);
    if (change === "substituted") inv.setItem(slot, new h.core.Item(id, 1));
    if (change === "gone") inv.deleteAtSlot(slot);
    if (change === "changed id") inv.getItems()[slot].setId(995);
    const before = inv.getItems().slice();
    await reply(f, 229);
    assert.equal(session(f), job, change);
    assert.equal(Orders.creditsOf(f.player), 0, change);
    assert.equal(sender(f).getVarbit(11960), 0, change);
    before.forEach((item, slot) => assert.equal(inv.getItems()[slot], item, change));
  });
});

guardTests("handover", handover, f => reply(f, 229), (f, label) => {
  assert.equal(Orders.creditsOf(f.player), 0, label);
  assert.equal(sender(f).getVarbit(11960), 0, label);
  assert.equal(inventory(f).getAmount(995), 0, label);
});

test("handover retry after called-off shutdown pays once", async t => {
  const f = cook(t);
  await handover(f);
  exits.stopCalledOff();
  await reply(f, 229);
  assert.equal(Orders.creditsOf(f.player), 0);
  await h.talk(f, f.customer);
  await reply(f, 229);
  h.tick(f);
  assert.equal(Orders.creditsOf(f.player), 1);
  exits.stopCalledOff();
  await reply(f, 231);
  assert.equal(shown(f), null);
});

test("handover loses custody on a bank deposit even when a duplicate remains", async t => {
  const f = cook(t);
  await handover(f);
  const job = session(f), inv = inventory(f);
  inv.adds(job.itemId, 1);
  f.player.getBank(0).open();
  h.core.Bank.deposits(f.player, job.itemId, inv.getSlotForItemId(job.itemId), 1);
  assert.equal(inv.getAmount(job.itemId), 1);
  await reply(f, 229);
  assert.equal(f.player.getInterfaceId(), 12);
  assert.equal(session(f), job);
  assert.equal(Orders.creditsOf(f.player), 0);
  assert.equal(inv.getAmount(box()), 1);
});

test("handover from three tiles walks up and another player cannot collect", async t => {
  const f = cook(t, [3222, 3218, 0]), other = cook(t);
  offer(f);
  inventory(f).adds(session(f).itemId, 1);
  f.player.closeInterruptibleInterfaces();
  const npc = h.spawn(f, h.core.NpcIdentifiers.FROONO, [3225, 3218, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 15 && !shown(f); i++) h.worldTick(f);
  assert.match(shown(f)?.text, /hand over/);
  assert.ok(f.player.getLocation().getX() > 3222);
  await reply(other, 229);
  assert.equal(Orders.creditsOf(other.player), 0);
  assert.equal(Orders.creditsOf(f.player), 0);
  await reply(f, 229);
  h.tick(f);
  assert.equal(Orders.creditsOf(f.player), 1);
});

test("handover past the deadline cancels without consuming the dish or rewarding a stale Continue", async t => {
  const f = cook(t);
  await handover(f);
  const job = session(f);
  job.deadline = Date.now() - 1;
  await reply(f, 229);
  assert.equal(session(f), undefined);
  assert.equal(inventory(f).getAmount(job.itemId), 1);
  assert.equal(inventory(f).getAmount(box()), 0);
  assert.equal(Orders.creditsOf(f.player), 0);
  assert.match(shown(f)?.text, /delivery is too late/);
});

async function startHandoff(f) {
  await handover(f);
  await reply(f, 229);
  assert.equal(Orders.creditsOf(f.player), 0);
  assert.ok(session(f));
}

guardTests("payment window", startHandoff, f => h.tick(f), (f, label) => {
  assert.equal(Orders.creditsOf(f.player), 0, label);
  assert.equal(inventory(f).getAmount(995), 0, label);
});

test("payment window rechecks custody, deadline, distance and transient holds", async () => {
  const changes = {
    dish: f => inventory(f).setItem(inventory(f).getSlotForItemId(session(f).itemId), new h.core.Item(session(f).itemId, 1)),
    box: f => inventory(f).swap(inventory(f).getSlotForItemId(box()), 17),
    customer: f => f.customer.setLocation(new h.core.Location(2430, 3501, 1)),
    time: f => { session(f).deadline = Date.now() - 1; },
    busy: f => { sender(f).sendVarbit(12393, 1); sender(f).sendVarbit(12393, 0); },
    movement: f => { f.player.getMovementQueue().setBlockMovement(true); f.player.getMovementQueue().setBlockMovement(false); },
  };
  for (const [label, change] of Object.entries(changes)) await each(async t => {
    const f = cook(t);
    await startHandoff(f);
    const job = session(f);
    change(f);
    h.ticks(f, 2);
    assert.equal(inventory(f).getAmount(job.itemId), 1, label);
    assert.equal(inventory(f).getAmount(box()), label === "time" ? 0 : 1, label);
    assert.equal(Orders.creditsOf(f.player), 0, label);
  });
});

test("payment window survives a called-off stop for a clean retry", async t => {
  const f = cook(t);
  await startHandoff(f);
  exits.stopCalledOff();
  h.tick(f);
  assert.equal(Orders.creditsOf(f.player), 0);
  await h.talk(f, f.customer);
  await reply(f, 229);
  await reply(f, 229);
  h.ticks(f, 2);
  assert.equal(Orders.creditsOf(f.player), 1);
});

test("payment window rejects a Continue queued on a replaced 229", async t => {
  const f = cook(t);
  await handover(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  Orders._test.checkBox({ player: f.player, itemId: box() });
  f.connection.processTurnPackets();
  assert.match(shown(f).text, /current customer/);
  await reply(f, 229);
  assert.match(shown(f).title, /where to find/);
});

test("payment window leaves the dish on a real World.process removal", async t => {
  const f = cook(t);
  await startHandoff(f);
  const dish = session(f).itemId;
  f.player.requestLogout();
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
  assert.equal(inventory(f).getAmount(dish), 1);
  assert.equal(Orders.creditsOf(f.player), 0);
});

const TOKEN = 9474;
const balance = "gnome-restaurant:credits";
function tokenCook(t, credits = 25) {
  const f = cook(t, [3222, 3218, 0]);
  f.player.setAttribute(balance, credits);
  inventory(f).adds(TOKEN, 1);
  t.after(() => Orders.cancelPendingDelivery({ player: f.player }));
  return f;
}

function tokenClick(f, option = "Activate") {
  return send(f, { type: "inventory_action", widgetId: h.core.Inventory.INTERFACE_ID,
    itemId: TOKEN, slot: inventory(f).getSlotForItemId(TOKEN), option });
}

test("token redemption spends the snapshot once and reuses the token slot", async t => {
  const f = tokenCook(t);
  const inv = inventory(f);
  inv.adds(952, 26);
  assert.equal(inv.getFreeSlots(), 1);
  await tokenClick(f);
  const pending = Orders.pendingDeliveries.get(f.player);
  assert.equal(pending.count, 2);
  assert.equal(inv.getAmount(TOKEN), 0);
  await send(f, widget(161, 62));
  h.ticks(f, 2);
  assert.equal(Orders.creditsOf(f.player), 25);
  h.tick(f);
  assert.equal(Orders.creditsOf(f.player), 1);
  assert.equal(sender(f).getVarbit(2480), 1);
  assert.equal(inv.getFreeSlots(), 0);
  Orders.deliverFood(f.player, pending);
  assert.equal(Orders.creditsOf(f.player), 1);
  h.tick(f);
});

test("token redemption checks the clicked object, bank and available room", async t => {
  const f = tokenCook(t), inv = inventory(f);
  const slot = inv.getSlotForItemId(TOKEN), item = inv.getItems()[slot];
  inv.setItem(slot, new h.core.Item(TOKEN, 1));
  Orders.activateToken({ player: f.player, slot, itemId: TOKEN, item });
  assert.equal(inv.getAmount(TOKEN), 1);
  f.player.getBank(0).open();
  h.core.Bank.deposits(f.player, TOKEN, slot, 1);
  assert.equal(inv.getAmount(TOKEN), 0);
  assert.equal(Orders.ensureToken(f.player), false);
  Orders.activateToken({ player: f.player, slot, itemId: TOKEN, item });
  assert.equal(Orders.pendingDeliveries.has(f.player), false);
  const full = tokenCook(t);
  inventory(full).adds(952, 27);
  await tokenClick(full);
  assert.equal(inventory(full).getAmount(TOKEN), 1);
  assert.equal(Orders.creditsOf(full.player), 25);
});

test("token redemption preserves a walk on Check and rejects a stale mounted reply", async t => {
  const f = tokenCook(t);
  await walk(f);
  await tokenClick(f, "Check");
  const destination = f.player.getMovementQueue().getDestination();
  assert.ok(destination);
  assert.match(shown(f).text, /order 2 items/);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  h.PM.emitItemAction({ player: f.player, itemId: TOKEN, item: inventory(f).getItems()[0],
    slot: 0, option: "Check", clickType: 1, handled: false });
  f.connection.processTurnPackets();
  assert.match(shown(f).text, /order 2 items/);
  assert.equal(f.player.getMovementQueue().getDestination(), destination);
  h.ticks(f, 9);
  assert.equal(f.player.getLocation().getX(), 3227);
});

test("token redemption returns one token on interruption and cannot pay after retry", async () => {
  const routes = { ...exits,
    distant: f => f.player.setLocation(new h.core.Location(3226, 3218, 0)),
    vanished: f => Orders.pendingDeliveries.get(f.player).npc.setRegistered(false),
    busy: f => { sender(f).sendVarbit(12393, 1); sender(f).sendVarbit(12393, 0); } };
  const { TeleportType, TeleportHandler, Location } = h.core;
  for (const [key, type] of Object.entries(TeleportType)) if (type instanceof TeleportType)
    routes[key] = f => TeleportHandler.teleport(f.player, new Location(3222, 3218, 0), type, false);
  for (const [label, leave] of Object.entries(routes)) await each(async t => {
    const f = tokenCook(t);
    if (label.includes("teleport")) readyToTeleport(f);
    await tokenClick(f);
    const old = Orders.pendingDeliveries.get(f.player);
    assert.ok(old, label);
    await leave(f);
    h.ticks(f, 3);
    assert.equal(Orders.pendingDeliveries.has(f.player), false, label);
    assert.equal(Orders.creditsOf(f.player), 25, label);
    if (label !== "a death") assert.equal(inventory(f).getAmount(TOKEN), 1, label);
    if (label === "stopCalledOff") {
      await tokenClick(f);
      Orders.deliverFood(f.player, old);
      assert.equal(Orders.creditsOf(f.player), 25);
      h.ticks(f, 4);
      assert.equal(Orders.creditsOf(f.player), 1);
    }
  });
});

test("token redemption retains credits if the pack fills, the balance changes or logout runs", async () => {
  for (const route of ["full", "balance", "logout", "replacement"]) await each(async t => {
    const f = tokenCook(t), inv = inventory(f);
    await tokenClick(f);
    h.ticks(f, 2);
    if (route === "full") inv.adds(952, 28);
    if (route === "balance") f.player.setAttribute(balance, 12);
    if (route === "replacement") inv.adds(TOKEN, 1);
    if (route === "logout") {
      f.player.requestLogout();
      h.core.World.process();
      assert.equal(f.player.isRegistered(), false);
    } else h.tick(f);
    assert.equal(Orders.creditsOf(f.player), route === "balance" ? 12 : 25);
    assert.equal(Orders.pendingDeliveries.has(f.player), false);
    if (route === "full") {
      assert.equal(inv.getAmount(952), 28);
      inv.deleteNumber(952, 1);
      assert.equal(Orders.ensureToken(f.player), true);
    }
    assert.equal(inv.getAmount(TOKEN), 1, route);
  });
});

test("token redemption and training reject malformed saved numbers without coercion", async t => {
  const f = tokenCook(t);
  const tutorial = require("../plugins/minigames/gnomerestaurant/Tutorial.GnomeRestaurant");
  for (const bad of [{ toString: null }, [12], true, false, 12.5, "12", -1, 121, Number.MAX_SAFE_INTEGER]) {
    f.player.setAttribute(balance, bad);
    f.player.setAttribute("gnome-restaurant:lockouts", { easy: bad });
    f.player.setAttribute("gnome-restaurant:tutorial-aluft", bad);
    assert.equal(Orders.creditsOf(f.player), 0);
    assert.equal(Orders._test.isLocked(f.player, "easy"), false);
    assert.equal(tutorial.completed(f.player), false);
    await tokenClick(f);
    assert.equal(inventory(f).getAmount(TOKEN), 1);
  }
});

test("legacy completion and unreadable awards never reissue the dough voucher", t => {
  const f = cook(t), key = "gnome-restaurant:tutorial-awards";
  const tutorial = require("../plugins/minigames/gnomerestaurant/Tutorial.GnomeRestaurant");
  f.player.setAttribute("gnome-restaurant:tutorial-aluft", "6");
  assert.equal(tutorial.completed(f.player), true);
  for (const flags of ["1024", 3072, -1, {}, "unknown"]) {
    f.player.setAttribute(key, flags);
    h.PM.emitCustomEvent("npc-dialogue:action", {
      player: f.player, definition: { getName: () => "Aluft Gianne snr." }, stepId: "HhGEdw",
    });
    assert.equal(inventory(f).getAmount(2172), 0);
    assert.equal(f.player.getAttribute(key), flags);
  }
});

test("training voucher sets 2493 with the 100 noted dough, once and only with room", t => {
  const f = cook(t), inv = inventory(f);
  const grant = () => h.PM.emitCustomEvent("npc-dialogue:action", {
    player: f.player, definition: { getName: () => "Aluft Gianne snr." }, stepId: "HhGEdw",
  });
  inv.adds(952, 28);
  grant();
  assert.equal(sender(f).getVarbit(2493), 0);
  assert.equal(inv.getAmount(2172), 0);
  inv.deleteNumber(952, 1);
  grant();
  assert.equal(sender(f).getVarbit(2493), 1);
  assert.equal(inv.getAmount(2172), 100);
  grant();
  assert.equal(inv.getAmount(2172), 100);
});

test("exact 12-credit spend omits the default and reloads as zero", async t => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const f = tokenCook(t, 12);
  assert.equal(PlayerSave.fromPlayer(f.player).attributes[balance], 12);
  await tokenClick(f);
  h.ticks(f, 3);
  assert.equal(Orders.creditsOf(f.player), 0);
  const save = PlayerSave.fromPlayer(f.player);
  assert.equal(Object.hasOwn(save.attributes, balance), false);
  const back = cook(t);
  save.applyToPlayer(back.player);
  assert.equal(Orders.creditsOf(back.player), 0);
});

test("replacement menu ignores a queued choice and accepts its own answer", async t => {
  const f = cook(t);
  await question(f);
  const first = sender(f).getSubInterfaceAt(CHAT);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
  const Talk = require("../plugins/minigames/gnomerestaurant/Talk.GnomeRestaurant");
  let selected = 0;
  Talk.menu(f.player, "Replacement", [["Yes", () => selected++], ["No", () => selected--]]);
  const next = sender(f).getSubInterfaceAt(CHAT);
  assert.notEqual(first, next);
  f.connection.processTurnPackets();
  assert.equal(selected, 0);
  assert.equal(sender(f).getSubInterfaceAt(CHAT), next);
  await pick(f, 1);
  assert.equal(selected, 1);
});

test("replacement owner receives both fresh answers on its own 219", async t => {
  const f = cook(t), owner = {};
  await question(f);
  let received = 0;
  h.PM.createApi("OtherOwner").onInterfaceActionClick(event => {
    if (event.player !== f.player || event.buttonId !== (219 << 16 | 1) ||
        sender(f).getChatboxOwner() !== owner) return;
    received++;
    event.handled = true;
  });
  sender(f).withChatboxOwner(owner, () => sender(f).sendChatboxInterface(219, true));
  await pick(f, 1);
  await pick(f, 1);
  assert.equal(received, 2);
});

test("generic replacement ignores a queued restaurant answer until a fresh click", async t => {
  const f = cook(t);
  await question(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 }]);
  let selected = 0;
  h.PM.createApi("OtherPrompt").sendMultiChatboxPrompt(f.player, "Replacement",
    "Yes", () => selected++, "No", () => selected--);
  const next = sender(f).getSubInterfaceAt(CHAT);
  f.connection.processTurnPackets();
  assert.equal(selected, 0);
  assert.equal(sender(f).getSubInterfaceAt(CHAT), next);
  await pick(f, 1);
  assert.equal(selected, 1);
});
