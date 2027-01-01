const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Restaurant = require("../plugins/minigames/GnomeRestaurant.plugin");
const LOCKOUTS = "gnome-restaurant:lockouts";
let core, nextIndex = 2200;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  Restaurant.register(PM.createApi("GnomeRestaurant"));
});
function actor(t) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++); p.setUsername(`restaurantqa${nextIndex}`); p.setRegistered(true);
  p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 29);
  p.getSkillManager().setMaxLevel(core.Skill.COOKING, 29);
  // Past Aluft's and Blurberry's training (#3034's gate), so orders are offered.
  p.setAttribute("gnome-restaurant:tutorial-aluft", 6);
  p.setAttribute("gnome-restaurant:tutorial-blurberry", 6);
  const c = new ClientConnection(channel); c.player = p;
  const npc = core.NPC.create(core.NpcIdentifiers.GIANNE_JNR_, new core.Location(2439, 3502, 1));
  t.after(() => { Restaurant._test.abandon({ player: p }); p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return { p, c, npc, packets };
}
function talk(f, action = "Talk-to") {
  const definition = f.npc.getCurrentDefinition(f.p);
  const clickType = definition.getActions().indexOf(action) + 1;
  assert.ok(clickType > 0, `cache menu contains ${action}`);
  const event = { player: f.p, npc: f.npc, definition, npcId: f.npc.getId(), action, clickType, handled: false };
  PM.emitNpcInteraction(event);
  assert.equal(event.handled, true);
}
async function input(f, widgetId, childIndex = 0) {
  await f.c.dispatch([{ type: "dialogue_continue", widgetId, childIndex }]);
  f.c.processTurnPackets();
}
const choose = (f, n) => input(f, MultiChatboxPrompt.OPTIONS_WIDGET_ID, n);
const line = f => f.p.getDialogueManager().getCurrent()?.getText?.();
async function continueLines(f) {
  for (let i = 0; i < 6 && line(f); i++) await input(f, (231 << 16) | 5);
}
function pending(f) {
  const current = f.p.getDialogueManager().getCurrent();
  if (current?.getOptions) return { title: current.getTitle(), options: current.getOptions() };
  return MultiChatboxPrompt.getPending(f.p);
}
async function offer(f, tier) { talk(f, `Get job (${tier})`); await continueLines(f); assert.equal(pending(f)?.title, "Take this order?"); }
async function refuse(f, tier) { await offer(f, tier); await choose(f, 2); await continueLines(f); if (pending(f)?.title === "Do you want to refuse this order") await choose(f, 2); }

test("hard refusal remains blocked after five minutes and unlocks at exactly five and a half", async t => {
  let now = 1800000000000; t.mock.method(Date, "now", () => now);
  const f = actor(t); await refuse(f, "hard");
  assert.equal(f.p.getAttribute(LOCKOUTS)?.hard, now + 330000);
  for (const elapsed of [300000, 329999]) {
    now = 1800000000000 + elapsed; f.p.closeInterruptibleInterfaces(); talk(f, "Get job (hard)");
    assert.match(line(f), /just refused a hard job/);
  }
  now = 1800000330000; f.p.closeInterruptibleInterfaces(); await offer(f, "hard");
});

test("first decline warns without locking, and taking the original order starts only its delivery timer", async t => {
  const f = actor(t); await offer(f, "hard"); await choose(f, 2);
  assert.match(line(f), /Are you sure you want to turn this order down/);
  assert.equal(f.p.getAttribute(LOCKOUTS), undefined);
  await continueLines(f);
  assert.deepEqual(pending(f), { title: "Do you want to refuse this order", options: ["I'll take this order then!", "Yes I'm sure."] });
  await choose(f, 1);
  assert.ok(Restaurant._test.sessionOf(f.p));
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.ALUFT_ALOFT_BOX), 1);
  assert.equal(f.p.getAttribute(LOCKOUTS), undefined);
});

test("closing the warning does not decline; native repeated confirmation cannot restart the penalty", async t => {
  let now = 1800000000000; t.mock.method(Date, "now", () => now);
  const f = actor(t); await offer(f, "hard"); await choose(f, 2);
  f.p.closeInterruptibleInterfaces(); await choose(f, 2);
  assert.equal(f.p.getAttribute(LOCKOUTS), undefined);
  assert.ok(Restaurant._test.sessionOf(f.p), "closing keeps the assigned job");
  Restaurant._test.advanceTime({ player: f.p, ms: 660000 });
  f.p.closeInterruptibleInterfaces();
  await refuse(f, "hard"); const deadline = f.p.getAttribute(LOCKOUTS).hard;
  now += 1000; await choose(f, 2);
  assert.equal(f.p.getAttribute(LOCKOUTS).hard, deadline);
  assert.equal(Restaurant._test.sessionOf(f.p), undefined);
});

test("tiers retain independent deadlines and saved timestamps survive a real PlayerSave restore", async t => {
  let now = 1800000000000; t.mock.method(Date, "now", () => now);
  const f = actor(t); await refuse(f, "hard");
  f.p.closeInterruptibleInterfaces(); talk(f); await input(f, (217 << 16) | 5);
  assert.equal(pending(f)?.options.length, 2, "easy and reminder remain available");
  await refuse(f, "easy");
  assert.deepEqual(f.p.getAttribute(LOCKOUTS), { hard: now + 330000, easy: now + 300000 });
  const saved = PlayerSave.fromPlayer(f.p); const g = actor(t); saved.applyToPlayer(g.p);
  now += 300000; g.p.closeInterruptibleInterfaces(); await offer(g, "easy");
  g.p.closeInterruptibleInterfaces(); talk(g, "Get job (hard)"); assert.match(line(g), /already have a delivery/);
  assert.equal(g.p.getAttribute(LOCKOUTS).hard, 1800000330000, "restore does not restart timer");
  Restaurant._test.abandon({ player: g.p });
  now += 30000; g.p.closeInterruptibleInterfaces(); await offer(g, "hard");
});

test("low Cooking, reopening an offer, and accepted-order expiry never create a refusal penalty", async t => {
  let now = 1800000000000; t.mock.method(Date, "now", () => now);
  const f = actor(t); f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 28);
  talk(f); assert.match(line(f), /level 29 Cooking/); assert.equal(f.p.getAttribute(LOCKOUTS), undefined);
  f.p.closeInterruptibleInterfaces(); f.p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 29);
  await offer(f, "hard"); const assigned = Restaurant._test.sessionOf(f.p);
  f.p.closeInterruptibleInterfaces(); talk(f, "Get job (hard)");
  assert.equal(Restaurant._test.sessionOf(f.p), assigned);
  assert.equal(f.p.getAttribute(LOCKOUTS), undefined); await choose(f, 1);
  const order = Restaurant._test.sessionOf(f.p); now = order.deadline;
  f.p.closeInterruptibleInterfaces();
  Restaurant._test.tick(); assert.equal(Restaurant._test.sessionOf(f.p), undefined);
  assert.equal(f.p.getAttribute(LOCKOUTS), undefined);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.ALUFT_ALOFT_BOX), 0);
  f.p.closeInterruptibleInterfaces(); await offer(f, "hard");
});

// Wiki (Gnome Restaurant): after declining a hard job "They can wait this out, or take and do an easy job", then come
// back for another hard one. Only a finished easy delivery ends the wait; one that runs out of time doesn't.
function handIn(f) {
  const order = Restaurant._test.sessionOf(f.p);
  f.p.getInventory().add(new core.Item(order.itemId, 1), false);
  const event = { player: f.p, itemId: order.itemId, handled: false,
    target: { getCurrentDefinition: () => ({ getName: () => order.npcName }) } };
  Restaurant._test.deliver(event);
  assert.equal(event.handled, true); assert.equal(Restaurant._test.sessionOf(f.p), undefined, "delivered");
}

test("finishing an easy job after a hard refusal lets the player take a hard job straight away", async t => {
  let now = 1800000000000; t.mock.method(Date, "now", () => now);
  const f = actor(t); await refuse(f, "hard");
  f.p.closeInterruptibleInterfaces(); await offer(f, "easy"); await choose(f, 1);
  now += 60000; handIn(f);
  assert.equal(f.p.getAttribute(LOCKOUTS)?.hard ?? 0, 0, "hard wait over");
  f.p.closeInterruptibleInterfaces(); await offer(f, "hard");
});

test("an easy job that runs out of time, or a hard one finished, leaves the other tier's wait in place", async t => {
  let now = 1800000000000; t.mock.method(Date, "now", () => now);
  const f = actor(t); await refuse(f, "hard");
  f.p.closeInterruptibleInterfaces(); await offer(f, "easy"); await choose(f, 1);
  now += 60000; Restaurant._test.advanceTime({ player: f.p, ms: 3600000 });
  assert.equal(Restaurant._test.sessionOf(f.p), undefined, "ran out of time");
  assert.equal(f.p.getAttribute(LOCKOUTS).hard, 1800000000000 + 330000);
  f.p.closeInterruptibleInterfaces(); talk(f, "Get job (hard)"); assert.match(line(f), /just refused a hard job/);
  const g = actor(t); await refuse(g, "easy");
  g.p.closeInterruptibleInterfaces(); await offer(g, "hard"); await choose(g, 1);
  handIn(g);
  assert.equal(g.p.getAttribute(LOCKOUTS).easy, now + 300000, "a hard delivery doesn't end the easy wait");
});

// Normal world 516, 6f37459388a94c658b8aebe41fa1d8a2 t11083-11097.
test("Meegle can order a Short green guy on an easy job", async t => {
  const f = actor(t), other = actor(t);
  const { items, recipients } = require("../plugins/minigames/gnomerestaurant/data/gnome-restaurant-orders.json");
  const customers = recipients.filter(row => row.tier === "easy");
  const drink = core.CacheDefinitions.getObjId("sgg");
  const index = items.easy.findIndex(row => row.id === drink);
  assert.ok(index >= 0, "easy orders include the player-made cocktail");
  const rolls = [(index + 0.5) / items.easy.length, (customers.findIndex(row => row.name === "Meegle") + 0.5) / customers.length];
  Restaurant._test.offerOrder(f.p, "easy", () => rolls.shift());
  assert.match(line(f), /Meegle wants a Short green guy/i);
  await continueLines(f);
  await choose(f, 1);
  const job = Restaurant._test.sessionOf(f.p);
  assert.equal(job.tier, "easy");
  assert.equal(job.itemId, drink);
  assert.equal(job.npcName, "Meegle");
  assert.equal(Restaurant._test.sessionOf(other.p), undefined);
  const inv = f.p.getInventory();
  inv.adds(core.ItemIdentifiers.PREMADE_SGG, 1);
  const target = { getCurrentDefinition: () => ({ getName: () => "Meegle" }) };
  Restaurant._test.deliver({ player: f.p, itemId: core.ItemIdentifiers.PREMADE_SGG, target });
  assert.equal(Restaurant._test.sessionOf(f.p), job);
  assert.equal(inv.getAmount(core.ItemIdentifiers.PREMADE_SGG), 1);
  assert.equal(inv.getAmount(core.ItemIdentifiers.ALUFT_ALOFT_BOX), 1);
  inv.adds(core.ItemIdentifiers.LOGS, inv.getFreeSlots() - 1);
  handIn(f);
  assert.equal(inv.getAmount(drink), 0);
  assert.equal(inv.getAmount(core.ItemIdentifiers.PREMADE_SGG), 1);
  assert.equal(Restaurant._test.creditsOf(f.p), 1);
  assert.equal(Restaurant._test.creditsOf(other.p), 0);
});

function captureFrames(t, player) {
  const frames = [];
  const session = player.getSession(), send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", packet => { frames.push(Buffer.from(packet)); return send(packet); });
  return frames;
}

function reopen(player) {
  PM.emitCustomEvent("collection-log:category-shown", { player, category: "Gnome Restaurant" });
}

for (const [tier, other, field, credits] of [["easy", "hard", 11960, 1], ["hard", "easy", 11961, 3]]) {
  const key = "gnome-restaurant:" + tier + "-deliveries";
  test(tier + " deliveries retain totals above the 16-bit display limit", async t => {
    const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
    let f = actor(t);
    f.p.setAttribute(key, 65534);
    f.p.setAttribute("gnome-restaurant:" + other + "-deliveries", 37);
    reopen(f.p);
    assert.equal(f.p.getPacketSender().getVarbit(field), 65534);
    const expected = tier === "easy" ? (37 << 16) | 65535 : (65535 << 16) | 37;
    function checkDisplay(player, frames) {
      assert.equal(player.getPacketSender().getVarp(838), expected);
      assert.equal(frames.filter(frame => frame.equals(encodeVarbit(field, 65535))).length, 1);
    }
    let frames = captureFrames(t, f.p);
    for (const total of [65535, 65536]) {
      await offer(f, tier);
      await choose(f, 1);
      frames.length = 0;
      handIn(f);
      checkDisplay(f.p, frames);
      const save = PlayerSave.fromPlayer(f.p);
      f = actor(t);
      save.applyToPlayer(f.p);
      assert.equal(f.p.getAttribute(key), total);
      frames = captureFrames(t, f.p);
      reopen(f.p);
      checkDisplay(f.p, frames);
    }
  });

  test(tier + " deliveries pay once with malformed or missing saved counts", async t => {
    const events = t.mock.method(PM, "emitCustomEvent");
    const errors = t.mock.method(console, "error");
    for (const raw of [[8], true, {}, { toString: null }, 1.5, "8", -1, NaN, Number.MAX_SAFE_INTEGER + 1, undefined, Number.MAX_SAFE_INTEGER]) {
      const save = PlayerSave.fromPlayer(actor(t).p);
      if (raw === undefined || Number.isNaN(raw)) delete save.attributes[key];
      else save.attributes[key] = raw;
      const f = actor(t);
      save.applyToPlayer(f.p);
      // NaN cannot pass through JSON, so exercise it directly on the loaded player.
      if (Number.isNaN(raw)) f.p.setAttribute(key, raw);
      const ceiling = raw === Number.MAX_SAFE_INTEGER;
      reopen(f.p);
      assert.equal(f.p.getPacketSender().getVarbit(field), ceiling ? 65535 : 0);
      await offer(f, tier);
      await choose(f, 1);
      handIn(f);
      assert.equal(Restaurant._test.creditsOf(f.p), credits);
      const delivered = events.mock.calls.filter(({ arguments: [name, event] }) =>
        name === "gnome-restaurant:delivered" && event.player === f.p && event.tier === tier);
      assert.equal(delivered.length, 1);
      assert.equal(f.p.getPacketSender().getVarbit(field), ceiling ? 65535 : 1);
      const restored = actor(t);
      PlayerSave.fromPlayer(f.p).applyToPlayer(restored.p);
      assert.equal(restored.p.getAttribute(key), ceiling ? Number.MAX_SAFE_INTEGER : 1);
      reopen(restored.p);
      assert.equal(restored.p.getPacketSender().getVarbit(field), ceiling ? 65535 : 1);
      assert.equal(errors.mock.callCount(), 0);
    }
  });
}

// The two counters share varp 838. Only the completed tier changes (world 516, t12216).
test("delivery sends the updated collection count before the log opens", async t => {
  const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
  const easy = actor(t), hard = actor(t);
  for (const [f, tier, changed, untouched] of [[easy, "easy", 11960, 11961], [hard, "hard", 11961, 11960]]) {
    f.p.setAttribute("gnome-restaurant:" + tier + "-deliveries", 6);
    const sender = f.p.getPacketSender();
    sender.sendVarbit(untouched, 3);
    const frames = captureFrames(t, f.p);
    await offer(f, tier);
    await choose(f, 1);
    const job = Restaurant._test.sessionOf(f.p);
    assert.equal(sender.getVarbit(changed), 0);
    handIn(f);
    assert.equal(sender.getVarbit(changed), 7);
    assert.equal(sender.getVarbit(untouched), 3);
    assert.equal(frames.filter(frame => frame.equals(encodeVarbit(changed, 7))).length, 1);
    assert.equal(frames.some(frame => frame.equals(encodeVarbit(untouched, 0))), false);
    assert.equal(Restaurant._test.sessionOf(f.p), undefined);
    assert.equal(f.p.getAttribute("gnome-restaurant:" + job.tier + "-deliveries"), 7);
    const restored = actor(t);
    PlayerSave.fromPlayer(f.p).applyToPlayer(restored.p);
    assert.equal(restored.p.getAttribute("gnome-restaurant:" + tier + "-deliveries"), 7);
  }
  assert.equal(easy.p.getPacketSender().getVarbit(11961), 3);
});

test("travel and logout cannot count an unfinished delivery", async t => {
  const f = actor(t), p = f.p;
  p.setAttribute("bot-skip-persistence", true);
  await offer(f, "easy");
  await choose(f, 1);
  const job = Restaurant._test.sessionOf(p);
  const inv = p.getInventory(), box = core.ItemIdentifiers.ALUFT_ALOFT_BOX;
  const slot = inv.getSlotForItemId(box), item = inv.getItems()[slot];
  assert.equal(item.getId(), box);
  p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(1, 0), 0, 60, 0, 819));
  Restaurant._test.tick();
  p.setForceMovement(null);
  p.moveTo(new core.Location(2434, 3403, 1));
  Restaurant._test.tick();
  assert.equal(Restaurant._test.sessionOf(p), job);
  assert.equal(inv.getItems()[slot], item);
  p.onLogout();
  assert.equal(Restaurant._test.sessionOf(p), undefined);
  assert.equal(inv.getAmount(box), 0);
  assert.equal(p.getPacketSender().getVarbit(11960), 0);
  const restored = actor(t);
  PlayerSave.fromPlayer(p).applyToPlayer(restored.p);
  assert.equal(restored.p.getInventory().getAmount(box), 0);
  assert.equal(restored.p.getAttribute("gnome-restaurant:easy-deliveries") ?? 0, 0);
});

for (const [rejected, duration, kept] of [["easy", 300000, "hard"], ["hard", 330000, "easy"]]) {
  test("saved refusal discards rejected " + rejected + " without changing " + kept, t => {
    let now = 1800000000000;
    t.mock.method(Date, "now", () => now);
    const { isLocked } = Restaurant._test;
    const { p } = actor(t);
    const deadline = now + 120000;
    p.setAttribute(LOCKOUTS, Object.freeze({ [rejected]: now + duration + 60000, [kept]: deadline }));
    assert.equal(isLocked(p, rejected), false);
    assert.equal(isLocked(p, kept), true);
    const saved = PlayerSave.fromPlayer(p);
    now += 60000;
    assert.equal(isLocked(p, rejected), false, "rejected deadline entered the allowed window");
    assert.deepEqual(saved.attributes[LOCKOUTS], { [kept]: deadline });
    assert.equal(isLocked(p, kept), true);
    const back = actor(t).p;
    PlayerSave.fromPlayer(p).applyToPlayer(back);
    assert.deepEqual(back.getAttribute(LOCKOUTS), { [kept]: deadline });
    assert.equal(isLocked(back, rejected), false);
    assert.equal(isLocked(back, kept), true);
    now = deadline;
    assert.equal(isLocked(back, kept), false);
    assert.equal(back.getAttribute(LOCKOUTS), undefined);
  });
}

test("saved refusal drops two rejected deadlines and malformed or expired values", t => {
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const { isLocked } = Restaurant._test;
  const { p } = actor(t);
  for (const value of [{ easy: now + 360000, hard: now + 390000 }, "invalid", [], null,
    { easy: now, hard: now - 1 }, { easy: now + 0.5, hard: String(now + 1000) }, { easy: -1, hard: 0 }]) {
    now = 1800000000000;
    p.setAttribute(LOCKOUTS, value);
    assert.equal(isLocked(p, "easy"), false);
    assert.equal(isLocked(p, "hard"), false);
    assert.equal(p.getAttribute(LOCKOUTS), undefined);
    now += 60000;
    const saved = PlayerSave.fromPlayer(p);
    assert.equal(Object.hasOwn(saved.attributes, LOCKOUTS), false);
    const back = actor(t).p;
    saved.applyToPlayer(back);
    assert.equal(isLocked(back, "easy"), false);
    assert.equal(isLocked(back, "hard"), false);
    assert.equal(back.getAttribute(LOCKOUTS), undefined);
  }
});

test("saved refusal is checked on login even if the first order comes later", t => {
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const { p } = actor(t);
  p.setAttribute(LOCKOUTS, { easy: now + 360000, hard: now + 330000 });
  const back = actor(t).p;
  PlayerSave.fromPlayer(p).applyToPlayer(back);
  PM.emitPlayerLogin({ player: back, username: back.getUsername() });
  now += 60000;
  assert.equal(Restaurant._test.isLocked(back, "easy"), false);
  assert.equal(Restaurant._test.isLocked(back, "hard"), true);
});
