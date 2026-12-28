// Run after `yarn build`: node --test tests/my-arms-soil-patch.test.cjs
// My Arm's Big Adventure, preparing the soil. My Arm's own patch is loc 18867 at 2830,3695 (rsprox 243/923067, 242/920247); the herb
// patch beside it (18816 at 2826,3694) is Farming's.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "my_arms_big_adventure";
const SOIL = 18867, SOIL_AT = [2830, 3695], HERB_PATCH = 18816, HERB_AT = [2826, 3694];
const DUNG = 4601, SUPERCOMPOST = 6034, SPADE = 952;
const DONE = ["eadgars_ruse", "troll_stronghold", "jungle_potion"];

before(() => h.setup([SOIL_AT, [2863, 3590], [2855, 10052]], { definitions: true }));
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
async function use(f, itemId, objectId = SOIL, [x, y] = SOIL_AT) {
  const inventory = f.player.getInventory();
  await h.dispatch(f, { type: "item_on_object", objectId, x, y, itemId, slot: inventory.getSlotForItemId(itemId), widgetId: 149 << 16 });
  h.ticks(f, 6);
  for (let i = 0; i < 12 && h.shown(f); i++) await h.continueLine(f);
}

const MEAT = 2146;
async function rewardTalk(t, items, stage = 290) {
  const f = h.actor(t, { stage, at: [2843, 10057, 1], items, done: DONE });
  const cook = h.spawn(f, 4157, [2844, 10057, 1]);
  const { ItemOnGroundManager: ground } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const drops = () => ground.ownedBy(f.player.getUsername()).filter(g => g.getItem().getId() === MEAT);
  t.after(() => drops().forEach(g => ground.deregister(g)));
  const heads = [], moves = [], stages = [], lines = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceAnimation.bind(sender);
  t.mock.method(sender, "sendInterfaceAnimation", (uid, id) => {
    if ([217, 231].includes(uid >>> 16)) heads.push(id);
    return send(uid, id);
  });
  for (const actor of [f.player, cook]) {
    const animate = actor.performAnimation.bind(actor);
    t.mock.method(actor, "performAnimation", a => {
      moves.push([f.tick, a.getId()]);
      return animate(a);
    });
  }
  await h.talk(f, cook);
  for (let i = 0; i < 6; i++) {
    lines.push(f.player.getDialogueManager().getCurrent()?.getText?.());
    stages.push(h.stage(f));
    await h.continueLine(f);
  }
  return { f, drops, cook, heads, moves, stages, lines };
}

test("Burntmeat hands over 29 pieces after three ticks, with individual overflow drops", async t => {
  const { f, drops, cook, heads, moves, stages, lines } = await rewardTalk(t, Array(17).fill(SPADE));
  assert.equal(count(f, MEAT), 0);
  assert.deepEqual(stages, [290, 290, 300, 300, 300, 300]);
  assert.deepEqual(moves, [[f.tick, 4540], [f.tick, 4997]]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  assert.match(lines[0], /some<br>goutweed/);
  assert.match(lines[2], /his<br>little/);
  assert.match(lines[3], /if<br>you/);
  await h.continueLine(f);
  h.tick(f);
  assert.equal(h.stage(f), 300);
  assert.equal(count(f, MEAT) + drops().length, 0);
  h.tick(f);
  assert.equal(h.stage(f), 310);
  assert.equal(h.shown(f)?.text, "LOTS of burnt meat!");
  assert.equal(count(f, MEAT), 11);
  assert.equal(drops().length, 18);
  assert.ok(drops().every(g => g.getDespawnDelay() === 40));
  assert.ok(drops().every(g => g.getItem().getAmount() === 1 && g.getPosition().equals(f.player.getLocation())));
  await h.continueLine(f);
  await h.continueLine(f);
  assert.deepEqual(heads, [568, 588, 568, 568, 554, 567, 567, 571, 569]);
  await h.continueLine(f);
  await h.talk(f, cook);
  h.ticks(f, 4);
  assert.equal(count(f, MEAT) + drops().length, 29);
});

test("Burntmeat still rewards a full pack already holding meat", async t => {
  const { f, drops } = await rewardTalk(t, [MEAT, ...Array(27).fill(SPADE)], 280);
  h.ticks(f, 3);
  assert.equal(count(f, MEAT), 1);
  assert.equal(drops().length, 29);
  assert.equal(h.stage(f), 310);
});

test("walking away from Burntmeat during the handover cancels the reward", async t => {
  const { f, drops } = await rewardTalk(t, []);
  await f.connection.dispatch([{ type: "move", worldX: 2842, worldY: 10057, modifierFlags: 0, run: false }]);
  h.ticks(f, 5);
  assert.equal(count(f, MEAT) + drops().length, 0);
  assert.equal(h.stage(f), 300);
  assert.equal(h.shown(f), null);
});

const LUMP = 9901, POT = 3662;
async function dip(f) {
  await h.dispatch(f, { type: "item_on_object", objectId: POT, x: 2863, y: 3590, itemId: 1925,
    slot: f.player.getInventory().getSlotForItemId(1925), widgetId: 149 << 16 });
}

test("Death Plateau bucket search takes six ticks and keeps the bucket", async t => {
  const f = h.actor(t, { stage: 60, at: [2864, 3592, 0], items: [1925], done: DONE });
  const graphic = t.mock.method(f.player, "performGraphic");
  await dip(f);
  for (let i = 0; i < 8 && !f.messages.some(m => m.text.startsWith("You dip")); i++) h.tick(f);
  assert.equal(f.messages.find(m => m.text.startsWith("You dip"))?.text, "You dip the bucket into the pot...");
  const start = f.tick;
  assert.ok(f.animations.some(a => a.tick === start && a.id === 5015));
  assert.ok(graphic.mock.calls.some(c => c.arguments[0].getId() === 849));
  assert.ok(f.calls.some(c => c.tick === start && c.name === "sendSoundEffect" && c.args[0] === 2600));
  h.ticks(f, 5);
  assert.equal(count(f, LUMP), 0);
  h.tick(f);
  assert.equal(f.messages.at(-1).text, "... and find something lumpy.");
  assert.equal(count(f, LUMP), 1);
  assert.equal(count(f, 1925), 1);
  assert.equal(h.stage(f), 60);
  await dip(f);
  h.ticks(f, 10);
  assert.equal(count(f, LUMP), 1);
});

async function kitchen(t, stage = 60) {
  const f = h.actor(t, { stage, at: [2856, 10052, 1], items: [LUMP], done: DONE });
  const arm = h.spawn(f, 743, [2855, 10052, 1]);
  const moves = t.mock.method(arm, "performAnimation");
  const heads = t.mock.method(f.player.getPacketSender(), "sendInterfaceAnimation");
  await h.talk(f, arm);
  assert.equal(h.shown(f)?.text, "You got da goutweedy lump yet?");
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "... but it smelling like goutweed.");
  assert.equal(count(f, LUMP), 1);
  return { f, arm, moves, heads };
}

test("My Arm eats the lump on Continue and only then offers the roof trip", async t => {
  const { f, moves, heads } = await kitchen(t);
  await h.continueLine(f);
  assert.equal(h.stage(f), 70);
  assert.equal(count(f, LUMP), 0);
  assert.equal(h.shown(f)?.text, "My Arm has eaten the goutweedy lump.");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  assert.ok(moves.mock.calls.some(c => c.arguments[0].getId() === 4985));
  assert.equal(f.calls.filter(c => c.tick === f.tick && c.name === "sendSoundEffect" && c.args[0] === 2393).length, 1);
  for (let i = 0; i < 16; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 70);
  assert.match(h.shown(f)?.text ?? "", /I show you/);
  assert.deepEqual(heads.mock.calls.filter(c => [217, 231].includes(c.arguments[0] >>> 16)).map(c => c.arguments[1]),
    [588, 567, 567, 588, 567, 614, 567, 562, 568, 562, 612, 554, 611, 605, 611, 606, 589, 592, 576, 593, 567]);
  await h.continueLine(f);
  assert.equal(h.stage(f), 80);
});

test("My Arm cannot eat a lump lost during the conversation", async t => {
  const { f } = await kitchen(t);
  f.player.getInventory().deleteNumber(LUMP, 1);
  await h.continueLine(f);
  assert.equal(h.stage(f), 60);
  assert.equal(h.shown(f), null);
});

test("My Arm requests the lump on the Death Plateau instruction, not the first click", async t => {
  const f = h.actor(t, { stage: 40, at: [2856, 10052, 1], done: DONE });
  const arm = h.spawn(f, 743, [2855, 10052, 1]);
  const heads = t.mock.method(f.player.getPacketSender(), "sendInterfaceAnimation");
  await h.talk(f, arm);
  for (let i = 0; i < 22 && !h.shown(f)?.text.startsWith("You go to Death Plateau"); i++) {
    assert.equal(h.stage(f), i < 5 ? 40 : 50);
    await h.continueLine(f);
  }
  assert.match(h.shown(f)?.text ?? "", /^You go to Death Plateau/);
  assert.deepEqual(heads.mock.calls.filter(c => [217, 231].includes(c.arguments[0] >>> 16)).map(c => c.arguments[1]),
    [589, 568, 554, 569, 605, 612, 606, 615, 605, 570, 588, 592, 568]);
  assert.equal(h.stage(f), 60);
});

test("legacy stage 70 lump and interrupted meal can finish without a second item", async t => {
  const { f, arm } = await kitchen(t, 70);
  await h.continueLine(f);
  assert.equal(count(f, LUMP), 0);
  await f.connection.dispatch([{ type: "move", worldX: 2857, worldY: 10052, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  await h.talk(f, arm);
  assert.match(h.shown(f)?.text ?? "", /^You done good/);
  for (let i = 0; i < 24 && h.stage(f) === 70; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 80);
  assert.equal(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 2393).length, 1);
});

for (const interruption of ["full", "lose bucket", "walk"]) {
  test("Death Plateau bucket search stops on " + interruption, async t => {
    const items = interruption === "full" ? [1925, ...Array(27).fill(SPADE)] : [1925];
    const f = h.actor(t, { stage: 60, at: [2864, 3592, 0], items, done: DONE });
    await dip(f);
    h.ticks(f, 2);
    if (interruption === "lose bucket") f.player.getInventory().deleteNumber(1925, 1);
    if (interruption === "walk") await f.connection.dispatch([{ type: "move", worldX: 2865, worldY: 3592, modifierFlags: 0, run: false }]);
    h.ticks(f, 8);
    assert.equal(count(f, LUMP), 0);
    assert.equal(h.stage(f), 60);
  });
}

test("three dungs and seven supercomposts on My Arm's patch treat it", async (t) => {
  const items = [SPADE, ...Array(3).fill(DUNG), ...Array(7).fill(SUPERCOMPOST)];
  const f = h.actor(t, { stage: 110, at: [2829, 3697, 0], items, done: DONE });
  for (let i = 0; i < 3; i++) await use(f, DUNG);
  assert.equal(count(f, DUNG), 0);
  assert.equal(h.stage(f), 110);
  for (let i = 0; i < 7; i++) await use(f, SUPERCOMPOST);
  assert.equal(count(f, SUPERCOMPOST), 0);
  assert.equal(h.stage(f), 120);
});

test("the herb patch next to it takes nothing for the quest", async (t) => {
  const f = h.actor(t, { stage: 110, at: [2828, 3697, 0], items: [SPADE, DUNG], done: DONE });
  await use(f, DUNG, HERB_PATCH, HERB_AT);
  assert.equal(count(f, DUNG), 1);
  assert.equal(h.stage(f), 110);
});

const HEAD = 5348, HANDLE = 5347, RAKE = 5341;
for (const [source, target, spare] of [[HANDLE, HEAD, false], [HEAD, HANDLE, false], [HANDLE, HEAD, true]]) {
  test(`repairing My Arm's rake once (source ${source}, spare rake ${spare})`, async (t) => {
    const items = spare ? [HEAD, HANDLE, RAKE] : [HEAD, HANDLE];
    const f = h.actor(t, { stage: 240, at: [2829, 3696, 0], items, done: DONE });
    const useParts = {
      type: "inventory_use_on", itemId: source, slot: items.indexOf(source),
      target: { kind: "inventory", itemId: target, slot: items.indexOf(target) },
    };
    await h.dispatch(f, useParts);
    assert.deepEqual([count(f, HEAD), count(f, HANDLE), count(f, RAKE)], [0, 0, spare ? 2 : 1]);
    const repaired = f.tick;
    await h.dispatch(f, useParts); // stale slots after the repair
    assert.equal(count(f, RAKE), spare ? 2 : 1);
    assert.equal(h.stage(f), 240);
    const lines = f.messages.filter(m => m.text === "You reattach the rake head to the handle.");
    const sounds = f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 2287);
    assert.deepEqual({
      lines: lines.map(m => [m.tick, m.type]),
      sounds: sounds.map(c => [c.tick, ...c.args.slice(0, 3)]),
    }, { lines: [[repaired, 105]], sounds: [[repaired, 2287, 1, 0]] });
  });
}

// Rev 243, eb4e408053f84799a9a0ba42c756d1dd, ticks 14203–14269.
// Check the result of each hand-in, not the duration of My Arm's cutscenes.
const PATCH = "my-arms-big-adventure:fake-patch", TOOLS = "my-arms-big-adventure:tools-given";
const DIBBER = 5343, BUCKET = 1925, ULTRACOMPOST = 21483;
async function handOver(f, slot, arm = h.spawn(f, 8411, [2829, 3695, 0])) {
  await h.dispatch(f, {
    type: "inventory_use_on", slot, itemId: f.player.getInventory().getItems()[slot].getId(),
    target: { kind: "npc", id: arm.getIndex() },
  });
  h.ticks(f, 3);
  return arm;
}

test("My Arm returns the repaired rake when the patch is raked", async t => {
  const f = h.actor(t, { stage: 240, at: [2829, 3696, 0], items: [RAKE], done: DONE,
    attributes: { "my-arms-big-adventure:rake-joke": true, [PATCH]: 2 } });
  await handOver(f, 0);
  assert.equal(f.player.getAttribute(PATCH), 6);
  assert.equal(count(f, RAKE), 1);
  assert.ok(!f.player.getAttribute(TOOLS));
  assert.ok(!f.messages.some(m => m.text.includes("My Arm rakes")));
  h.ticks(f, 16);
  assert.ok(!f.animations.some(a => a.id === 5006), "no sequence for an unowned stand-in");
  assert.ok(!f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 2442));
});

for (const compost of [SUPERCOMPOST, ULTRACOMPOST]) {
  test(`My Arm returns an empty bucket in the offered slot even with a full backpack (${compost})`, async t => {
    const items = [compost, compost, ...Array(26).fill(SPADE)];
    const f = h.actor(t, { stage: 240, at: [2829, 3696, 0], items, done: DONE, attributes: { [PATCH]: 6 } });
    const arm = await handOver(f, 1);
    assert.equal(f.player.getAttribute(PATCH), 7);
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 2).map(item => item.getId()), [compost, BUCKET]);
    assert.ok(!f.messages.some(m => m.text.includes("My Arm mixes")));
    await handOver(f, 0, arm);
    assert.equal(count(f, compost), 1, "no second dose on the treated patch");
    assert.equal(count(f, BUCKET), 1);
  });
}

test("My Arm returns the dibber after planting without recording another tool debt", async t => {
  const f = h.actor(t, { stage: 240, at: [2829, 3696, 0], items: [DIBBER], done: DONE,
    attributes: { "my-arms-big-adventure:tubers-given": true, [PATCH]: 8, [TOOLS]: 1 } });
  await handOver(f, 0);
  assert.equal(f.player.getAttribute(PATCH), 9);
  assert.equal(count(f, DIBBER), 1);
  assert.equal(f.player.getAttribute(TOOLS), 1, "keep a rake owed by an older save");
});

// Rev 243 eb4e408053f84799a9a0ba42c756d1dd, offsets from the first hand-off.
function roofScene(t, item, patch) {
  const f = h.actor(t, { stage: 240, at: [2829, 3694, 0], items: [item], done: DONE,
    attributes: { "my-arms-big-adventure:rake-joke": true, "my-arms-big-adventure:tubers-given": patch === 8, [PATCH]: patch } });
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
  assert.ok(arm, "My Arm spawned for this player on the roof");
  const moves = [];
  const animate = arm.performAnimation.bind(arm);
  t.mock.method(arm, "performAnimation", animation => {
    moves.push([f.tick, animation.getId(), arm.getContentId(f.player)]);
    animate(animation);
  });
  return { f, arm, moves };
}

for (const [item, patch, work, sound, offsets, end] of [
  [RAKE, 2, 5001, 2442, [4, 6, 8], 15],
  [SUPERCOMPOST, 6, 4994, 2427, [3], 10],
  [DIBBER, 8, 4993, 2432, [5], 13],
]) {
  test(`My Arm performs the recorded work and returns item ${item}`, async t => {
    const { f, arm, moves } = roofScene(t, item, patch);
    const forms = [];
    const transform = arm.setNpcTransformationId.bind(arm);
    t.mock.method(arm, "setNpcTransformationId", id => {
      transform(id);
      forms.push([f.tick, arm.getId(), arm.getContentId(f.player)]);
      return arm;
    });
    await handOver(f, 0, arm);
    h.ticks(f, end);
    const start = moves[0]?.[0];
    assert.ok(start, "hand-off animation");
    const [equip, unequip, type, model] = item === RAKE ? [3, 14, 752, 752]
      : item === SUPERCOMPOST ? [2, 10, 751, 751] : [3, 13, 8418, 750];
    assert.deepEqual(forms.map(([tick, id, resolved]) => [tick - start, id, resolved]),
      [[equip, type, model], [unequip, 8411, 8411]]);
    assert.deepEqual(moves.map(([, , resolved]) => resolved), [8411, ...offsets.map(() => model), 8411]);
    assert.deepEqual(moves.map(([tick, id]) => [tick - start, id]),
      [[0, 4999], ...offsets.map(offset => [offset, work]), [end, 4999]]);
    assert.deepEqual(f.animations.filter(a => a.id === 5006).map(a => a.tick - start), [0, end]);
    assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect").map(c => [c.tick - start, ...c.args.slice(0, 3)]),
      offsets.map(offset => [offset, sound, 1, 0]));
  });
}

for (const interruption of ["walk", "replacement", "logout", "stage"]) {
  test(`My Arm's remaining rake cues stop on ${interruption}`, async t => {
    const { f, arm, moves } = roofScene(t, RAKE, 2);
    await handOver(f, 0, arm);
    assert.deepEqual(moves.map(([, id]) => id), [4999]);
    assert.equal(arm.getId(), 752);
    if (interruption === "walk") f.player.getMovementQueue().walkToReset();
    if (interruption === "replacement") f.player.performAnimation(new h.core.Animation(830));
    if (interruption === "logout") h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    if (interruption === "stage") h.quest().setStage(f.player, 250);
    h.ticks(f, 16);
    assert.equal(arm.getId(), 8411);
    assert.deepEqual(moves.map(([, id]) => id), [4999]);
    assert.equal(f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 2442), false);
    assert.equal(count(f, RAKE), 1);
  });
}

test("the first hardy gout tuber hand-off plays once with no return exchange", async t => {
  const { f, arm, moves } = roofScene(t, 9902, 7);
  const inventory = f.player.getInventory();
  inventory.add(new h.core.Item(9902, 1), true);
  await handOver(f, 0, arm);
  assert.equal(count(f, 9902), 1);
  assert.equal(f.player.getAttribute("my-arms-big-adventure:tubers-given"), true);
  await handOver(f, inventory.getSlotForItemId(9902), arm);
  h.ticks(f, 16);
  assert.equal(count(f, 9902), 1);
  assert.deepEqual(moves.map(([, id]) => id), [4999]);
  assert.deepEqual(f.animations.filter(a => a.id === 5006).map(a => a.tick), [moves[0][0]]);
});

for (const [item, patch, form] of [[SUPERCOMPOST, 6, 751], [DIBBER, 8, 8418]]) {
  test(`a route reset removes My Arm's equipped form ${form} immediately`, async t => {
    const { f, arm, moves } = roofScene(t, item, patch);
    await handOver(f, 0, arm);
    assert.equal(arm.getId(), form);
    f.player.getMovementQueue().walkToReset();
    assert.equal(arm.getId(), 8411);
    h.ticks(f, 14);
    assert.equal(moves.filter(([, id]) => id === 4999).length, 1, "no late return pose");
    assert.equal(count(f, item === SUPERCOMPOST ? BUCKET : DIBBER), 1);
  });
}

test("cancelling the rake action leaves another transformation alone", async t => {
  const { f, arm } = roofScene(t, RAKE, 2);
  await handOver(f, 0, arm);
  assert.equal(arm.getId(), 752);
  arm.setNpcTransformationId(742);
  h.ticks(f, 16);
  assert.equal(arm.getId(), 742);
});

// Rev 243 eb4e408053f84799a9a0ba42c756d1dd, 14176–14186.
for (const interrupt of [false, true]) {
  test(`first rake breaks once and lands privately beside the patch (interrupt=${interrupt})`, async t => {
    const { ItemOnGroundManager: ground } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
    const f = h.actor(t, { stage: 240, at: [2829, 3694, 0], items: [SPADE, RAKE, ...Array(26).fill(SPADE)], done: DONE,
      attributes: { [PATCH]: 2 } });
    h.tick(f);
    const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
    const tile = new h.core.Location(2829, 3696, 0);
    const head = () => ground.getVisibleGroundItem(f.player, HEAD, tile);
    const { encodeProjectiles } = require("../dist/net/protocol/ClientProtocol");
    const flight = encodeProjectiles([{
      projectileId: 840,
      source: { x: 2829, y: 3695, level: 0 }, target: { x: 2829, y: 3696, level: 0 },
      sourceHeight: 60, endHeight: 0, slope: 3, startPos: 0, startCycleOffset: 0, endCycleOffset: 60,
    }]);
    const shots = [];
    const session = f.player.getSession();
    const send = session.sendClientPacket.bind(session);
    t.mock.method(session, "sendClientPacket", frame => {
      if (frame.equals(flight)) shots.push(f.tick);
      return send(frame);
    });
    const effects = [];
    for (const method of ["performAnimation", "performGraphic", "setNpcTransformationId"]) {
      const original = arm[method].bind(arm);
      t.mock.method(arm, method, (value, ...args) => {
        effects.push([f.tick, value.getId?.() ?? value]);
        return original(value, ...args);
      });
    }
    await handOver(f, 1, arm);
    assert.equal(arm.getId(), 752);
    const start = effects[0][0];
    assert.equal(count(f, RAKE), 0);
    assert.equal(f.player.getInventory().getItems()[1].getId(), HANDLE);
    assert.equal(head(), null);
    if (interrupt) f.player.getMovementQueue().walkToReset();
    h.ticks(f, 3);
    if (!interrupt) assert.equal(head(), null);
    h.tick(f);
    const pile = head();
    assert.ok(pile);
    t.after(() => ground.deregister(pile));
    assert.equal(pile.getOwner(), f.player.getUsername());
    assert.equal(pile.getgoesGlobal(), false);
    assert.equal(pile.despawnDelay, 200);
    h.ticks(f, 6);
    assert.equal(arm.getId(), 8411);
    assert.equal(count(f, HANDLE), 1);
    assert.equal(count(f, SPADE), 27);
    assert.ok(!f.messages.some(m => m.text.includes("breaks the rake")));
    assert.deepEqual(effects.map(([tick,id]) => [tick-start,id]), interrupt
      ? [[0,4999],[3,752],[3,-1]] : [[0,4999],[3,752],[4,-1],[4,846],[4,4998],[10,847],[10,4999]]);
    assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 2311)
      .map(c => [c.tick-start,...c.args.slice(0,3)]), interrupt ? [] : [[5,2311,1,0]]);
    assert.deepEqual(shots.map(tick => tick - start), interrupt ? [] : [5]);
  });
}

// Normal worlds 464 and 621, rev 243, ticks 11773–11867 and 5279–5357 respectively.
const MANUAL = 9903;
async function roofTalk(t, stage, items) {
  const f = h.actor(t, { stage, at: [2834, 3696, 0], done: DONE, items });
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
  const heads = t.mock.method(f.player.getPacketSender(), "sendInterfaceAnimation");
  await h.talk(f, arm);
  return { f, arm, expressions: () => heads.mock.calls.filter(c => [217, 231].includes(c.arguments[0] >>> 16)).map(c => c.arguments[1]) };
}

test("roof manual: offer, delivery, Read and soil instructions follow the two recorded conversations", async t => {
  const { f, arm, expressions } = await roofTalk(t, 80, [DUNG, DUNG, DUNG]);
  const lines = [];
  for (let i = 0; i < 12; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText());
    assert.equal(h.stage(f), i < 8 ? 80 : 90);
    assert.equal(count(f, MANUAL), i < 9 ? 0 : 1);
    await h.continueLine(f);
  }
  assert.deepEqual(expressions(), [568, 554, 569, 614, 592, 562, 568, 554, 568, 554, 555, 562]);
  assert.deepEqual(lines.map(line => line.split("<br>").length), [2, 1, 3, 1, 1, 1, 2, 1, 2, 1, 2, 1]);
  assert.match(lines[10], /yuh\?<br>Perhaps .* up mountain\.$/);
  await h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(MANUAL),
    itemId: MANUAL, widgetId: 149 << 16, option: "Read", optionIndex: 2 });
  assert.equal(h.stage(f), 100);
  assert.equal(f.player.getInterfaceId(), 680, "the book is open");
  f.player.getPacketSender().sendInterfaceRemoval();
  await h.talk(f, arm);
  for (let i = 0; i < 8; i++) {
    assert.equal(h.stage(f), i < 3 ? 100 : 110);
    const text = f.player.getDialogueManager().getCurrent().getText();
    if (i === 3) assert.equal(text, "There's a useful section about preparing soil for<br>growing crops. For a mountain area, it says we need to<br>mix three buckets of camel dung and seven buckets of<br>supercompost into the soil.");
    if (i === 6) assert.match(text, /smellin'<br>like/);
    await h.continueLine(f);
  }
  assert.deepEqual(expressions().slice(12), [562, 588, 567, 557, 575, 575, 568, 610]);
  assert.equal(count(f, MANUAL), 1);
});

test("roof manual: leaving before the instructions keeps the soil locked", async t => {
  const { f } = await roofTalk(t, 100, [MANUAL, DUNG, SPADE]);
  await h.continueLine(f);
  await f.connection.dispatch([{ type: "move", worldX: 2835, worldY: 3696, modifierFlags: 0, run: false }]);
  h.ticks(f, 4);
  assert.equal(h.stage(f), 100);
  assert.equal(h.shown(f), null);
});

test("roof manual: walking away on the offer leaves one book to collect on retry", async t => {
  const { f, arm } = await roofTalk(t, 80, [DUNG, DUNG, DUNG]);
  for (let i = 0; i < 8; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 90);
  await f.connection.dispatch([{ type: "move", worldX: 2835, worldY: 3696, modifierFlags: 0, run: false }]);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, MANUAL), 0);
  await h.talk(f, arm);
  for (let i = 0; i < 9; i++) await h.continueLine(f);
  assert.equal(count(f, MANUAL), 1);
  assert.equal(h.stage(f), 90);
});

test("roof manual: a full bag stops the handover and a retry gives one book", async t => {
  const { f, arm } = await roofTalk(t, 80, [DUNG, ...Array(27).fill(SPADE)]);
  for (let i = 0; i < 9; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 90);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, MANUAL), 0);
  f.player.getInventory().deleteNumber(SPADE, 1);
  await h.talk(f, arm);
  for (let i = 0; i < 9; i++) await h.continueLine(f);
  assert.equal(count(f, MANUAL), 1);
  assert.equal(h.stage(f), 90);
});

// Normal world 464, rev 243 eb4e408053f84799a9a0ba42c756d1dd, 14831–14919.
test("My Arm returns the spade by the thanks line and eats during the tasting line", async t => {
  const f = h.actor(t, { stage: 270, at: [2829, 3696, 0], done: DONE,
    items: [...Array(5).fill(RAKE), SPADE, ...Array(22).fill(RAKE)], attributes: { [TOOLS]: 1 } });
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
  const moves = [];
  const animate = arm.performAnimation.bind(arm);
  t.mock.method(arm, "performAnimation", a => {
    moves.push([f.tick, a.getId()]);
    return animate(a);
  });
  const heads = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceAnimation.bind(sender);
  t.mock.method(sender, "sendInterfaceAnimation", (uid, id) => {
    if ([217, 231].includes(uid >>> 16)) heads.push(id);
    return send(uid, id);
  });
  const effects = [];
  for (const [obj, method] of [[arm, "forceChat"], [arm, "performGraphic"], [sender, "sendJingle"]]) {
    const original = obj[method].bind(obj);
    t.mock.method(obj, method, (value, ...args) => {
      effects.push([f.tick, method, value.getId?.() ?? value, ...args]);
      return original(value, ...args);
    });
  }
  const xp = [];
  const skills = f.player.getSkillManager(), add = skills.addExperiences.bind(skills);
  t.mock.method(skills, "addExperiences", (skill, amount, ...args) => { xp.push([f.tick, amount]); return add(skill, amount, ...args); });
  await handOver(f, 5, arm);
  assert.equal(h.stage(f), 270);
  assert.equal(count(f, SPADE), 0, "My Arm has it from the notice on");
  const start = moves[0][0];
  assert.equal(f.tick - start, 3);
  assert.ok(f.messages.some(m => m.tick === start + 3 && m.text === "As My Arm harvests his crop, you gain Farming XP."));
  h.tick(f);
  assert.equal(h.stage(f), 280);
  h.ticks(f, 43);
  assert.equal(f.player.getAttribute(PATCH), 15);
  h.tick(f);
  assert.equal(f.player.getAttribute(PATCH), 6);
  h.ticks(f, 7);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, SPADE), 0);
  h.tick(f);
  assert.deepEqual(xp, Array.from({ length: 11 }, (_, i) => [start + 8 + i * 4, 45]), "243/974863 ticks 14840-14880");
  const picks = Array.from({ length: 11 }, (_, i) => start + 4 + i * 4);
  assert.deepEqual(moves, [[start, 4999], ...picks.map(tick => [tick, 4992]), [start + 53, 4999]]);
  assert.deepEqual(f.animations.filter(a => a.id === 5006).map(a => a.tick), [start, start + 53]);
  assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 3204)
    .map(c => [c.tick, ...c.args.slice(1, 3)]), picks.map(tick => [tick, 1, 0]));
  assert.deepEqual(effects, [
    [start + 40, "forceChat", "W00t - farming level!"],
    [start + 40, "performGraphic", 199],
    [start + 40, "sendJingle", 11, 6510],
  ]);
  assert.equal(f.messages.filter(m => m.text === "Congratulations! My Arm just advanced a Farming level.").length, 1);
  moves.length = 0;
  assert.match(h.shown(f)?.text ?? "", /^T'ank/);
  assert.equal(f.player.getInventory().getItems()[5]?.getId(), SPADE);
  assert.equal(f.player.getAttribute(TOOLS), 1, "keep older rake debt only");
  const lines = [];
  for (let i = 0; i < 9; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText());
    if (i === 7) assert.equal(h.stage(f), 290);
    if (i === 3) assert.deepEqual(moves, [[f.tick, 4985]]);
    await h.continueLine(f);
  }
  assert.deepEqual(heads.slice(-9), [568, 567, 567, 567, 571, 610, 614, 570, 588]);
  assert.equal(lines[0], "T'ank you so much for all da help!<br>Burntmeat gonna be very pleased.");
  assert.equal(lines[3], "Yup, dis is goutweed. It lovverley.");
  assert.equal(lines[7], "You gotta go back to kitchen an' tell Burntmeat da<br>good news. Maybe he give you nice reward for all da<br>hard work you bin doin' for us. But if he not give you<br>anyfing good, you come back an' see My Arm.");
  assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 2393)
    .map(c => [c.tick, ...c.args.slice(0, 3)]), [[moves[0][0], 2393, 1, 0]]);
  assert.equal(count(f, SPADE), 1);
  assert.equal(count(f, RAKE), 27);
});

test("walking away before tasting keeps the spade and cancels the eating cue", async t => {
  const f = h.actor(t, { stage: 270, at: [2829, 3696, 0], items: [SPADE], done: DONE });
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
  await handOver(f, 0, arm);
  h.ticks(f, 53);
  assert.equal(h.stage(f), 280);
  await f.connection.dispatch([{ type: "move", worldX: 2828, worldY: 3696, modifierFlags: 0, run: false }]);
  h.ticks(f, 15);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, SPADE), 1);
  assert.ok(!f.player.getAttribute(TOOLS));
  assert.ok(!f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 2393));
});

for (const action of ["logout before the crop", "move", "logout", "repeat", "replace"]) {
  test(`My Arm harvest interruption: ${action}`, async t => {
    const f = h.actor(t, { stage: 270, at: [2829, 3696, 0], items: [SPADE], done: DONE, attributes: { [PATCH]: 15 } });
    h.tick(f);
    const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
    const awards = [];
    const skills = f.player.getSkillManager();
    const add = skills.addExperiences.bind(skills);
    t.mock.method(skills, "addExperiences", (skill, xp, ...args) => {
      if (skill === h.core.Skill.FARMING) awards.push(xp);
      return add(skill, xp, ...args);
    });
    await handOver(f, 0, arm);
    assert.deepEqual(awards, []);
    if (action === "logout before the crop") {
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    } else {
      h.tick(f);
      assert.equal(h.stage(f), 280);
      assert.equal(f.player.getAttribute(PATCH), 15);
      if (action === "move") {
        await f.connection.dispatch([{ type: "move", worldX: 2828, worldY: 3696, modifierFlags: 0 }]);
      } else if (action === "logout") {
        h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      } else if (action === "repeat") {
        f.player.getInventory().add(new h.core.Item(SPADE, 1), false);
        await handOver(f, 0, arm);
      } else {
        arm.performAnimation(new h.core.Animation(4985));
      }
    }
    h.ticks(f, 60);
    const committed = action !== "logout before the crop";
    assert.equal(awards.reduce((sum, xp) => sum + xp, 0), committed ? 495 : 0);
    assert.equal(h.stage(f), committed ? 280 : 270);
    assert.equal(f.player.getAttribute(PATCH), committed ? 6 : 15);
    assert.equal(count(f, SPADE), action === "repeat" ? 2 : 1);
    assert.ok(!f.player.getAttribute(TOOLS));
    assert.equal(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 3204).length, committed ? 1 : 0);
    assert.ok(!h.shown(f)?.text.startsWith("T'ank"));
  });
}

test("a player saved in the middle of the harvest gets the spade and the rest of the XP at the next login", (t) => {
  const f = h.actor(t, { stage: 280, at: [2829, 3696, 0], items: Array(28).fill(RAKE), done: DONE,
    attributes: { [PATCH]: 15, [TOOLS]: 5, "my-arms-big-adventure:picks-owed": 4 } });
  const before = f.player.getSkillManager().getExperience(h.core.Skill.FARMING);
  const { ItemOnGroundManager: ground } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const dropped = () => ground.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === SPADE);
  t.after(() => dropped().forEach((g) => ground.deregister(g)));
  for (let i = 0; i < 2; i++) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.FARMING) - before, 180);
  assert.equal(dropped().length, 1, "a full pack leaves it at their feet, once");
  assert.equal(f.player.getAttribute(TOOLS), 1);
});

test("the crop is ripe as the Giant Roc dies (rsprox 243/974863 tick 14680)", (t) => {
  const f = h.actor(t, { stage: 260, at: [2829, 3696, 0], done: DONE, attributes: { [PATCH]: 13 } });
  h.PM.emitNpcDeath({ npc: h.spawn(f, 763, [2828, 3690, 0]), npcId: 763, killer: f.player });
  assert.equal(f.player.getAttribute(PATCH), 15);
  assert.equal(f.player.getPacketSender().getVarbit(2799), 15);
});

for (const item of [SUPERCOMPOST, ULTRACOMPOST, DIBBER, 9902]) {
  test(`a harvested patch cannot restart planting with item ${item}`, async t => {
    const f = h.actor(t, { stage: 280, at: [2829, 3696, 0], items: [item], done: DONE,
      attributes: { [PATCH]: 6, "my-arms-big-adventure:tubers-given": item !== 9902 } });
    h.tick(f);
    const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
    await handOver(f, 0, arm);
    assert.equal(f.player.getAttribute(PATCH), 6);
    assert.equal(count(f, item), 1);
    assert.equal(h.stage(f), 280);
  });
}

async function hearSecret(t) {
  const f = h.actor(t, { stage: 310, at: [2829, 3697, 0], done: DONE });
  h.tick(f);
  const arm = h.core.NPC.ownedBy(f.player).find(n => n.getId() === 8411);
  const sender = f.player.getPacketSender();
  const model = t.mock.method(sender, "sendItemOnInterfaces");
  const labels = t.mock.method(sender, "sendString");
  const heads = t.mock.method(sender, "sendInterfaceAnimation");
  const awards = t.mock.method(f.player.getSkillManager(), "addExperiences");
  const graphics = t.mock.method(f.player, "performGraphic");
  const speech = t.mock.method(f.player, "forceChat");
  const jingle = t.mock.method(sender, "sendJingle");
  const lines = [];
  await h.talk(f, arm);
  assert.equal(h.shown(f)?.text, "Did Burntmeat give you nice reward?");
  for (let i = 0; i < 5; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText());
    await h.continueLine(f);
  }
  return { f, sender, model, labels, heads, awards, graphics, speech, jingle, lines, arm };
}

test("My Arm's herb secret awards XP on the final line and opens the scroll on Continue", async t => {
  const { f, sender, model, labels, heads, awards, graphics, speech, jingle, lines } = await hearSecret(t);
  const start = f.tick;
  assert.equal(sender.getChatboxGroupId(), 229);
  assert.deepEqual(lines.map(line => line.split("<br>").length), [1, 2, 3, 2, 2]);
  h.ticks(f, 5);
  assert.equal(sender.getChatboxGroupId(), -1);
  h.ticks(f, 2);
  assert.ok(f.animations.some(a => a.tick === start + 7 && a.id === 4276));
  assert.ok(graphics.mock.calls.some(c => c.arguments[0].getId() === 712));
  assert.ok(speech.mock.calls.some(c => c.arguments[0] === "Aha!"));
  assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 98)
    .map(c => [c.tick - start, ...c.args.slice(0, 3)]), [[7, 98, 2, 0]]);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 310);
  assert.equal(awards.mock.callCount(), 0);
  h.tick(f);
  assert.equal(h.stage(f), 320);
  assert.match(h.shown(f)?.text ?? "", /^Now you know more/);
  assert.deepEqual(heads.mock.calls.filter(c => [217, 231].includes(c.arguments[0] >>> 16)).map(c => c.arguments[1]), [567, 615, 612, 593, 568, 569]);
  assert.deepEqual(awards.mock.calls.map(c => c.arguments.slice(0, 2)), [[h.core.Skill.HERBLORE, 10000], [h.core.Skill.FARMING, 5000]]);
  // t15112–15119: even a level-up must leave the last speech in place until Continue.
  h.ticks(f, 7);
  assert.match(h.shown(f)?.text ?? "", /^Now you know more/);
  assert.notEqual(f.player.getInterfaceId(), 153);
  await h.continueLine(f);
  assert.equal(f.player.getInterfaceId(), 153);
  assert.equal(sender.getChatboxGroupId(), 983);
  assert.ok(jingle.mock.calls.some(c => c.arguments[0] === 152));
  assert.ok(model.mock.calls.some(c => c.arguments[0] === ((153 << 16) | 5) && c.arguments[1] === 3261 && c.arguments[2] === 400));
  for (const [child, line] of [[4, "You have tolerated My Arm's Big Adventure!"], [9, "1 Quest Point"],
    [10, "10,000 Herblore XP"], [11, "5,000 Farming XP"], [12, "A Disease-Free Herb Patch"]]) {
    assert.ok(labels.mock.calls.some(c => c.arguments[1] === ((153 << 16) | child) && c.arguments[0] === line), line);
  }
  assert.equal(awards.mock.callCount(), 2);
});

test("walking away during My Arm's herb secret cancels the lesson", async t => {
  const { f, awards } = await hearSecret(t);
  await f.connection.dispatch([{ type: "move", worldX: 2828, worldY: 3697, modifierFlags: 0, run: false }]);
  h.ticks(f, 12);
  assert.equal(h.stage(f), 310);
  assert.equal(awards.mock.callCount(), 0);
  assert.equal(h.shown(f), null);
  assert.ok(!f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 98));
});

test("interrupting My Arm's final line cannot award the herb secret twice", async t => {
  const { f, arm, awards, jingle } = await hearSecret(t);
  h.ticks(f, 10);
  assert.equal(h.stage(f), 320);
  await f.connection.dispatch([{ type: "move", worldX: 2828, worldY: 3697, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  await h.talk(f, arm);
  for (let i = 0; i < 12 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 12);
  assert.equal(awards.mock.callCount(), 2);
  assert.ok(!jingle.mock.calls.some(c => c.arguments[0] === 152));
});

test("farming manual: Read opens the whole book, six spreads with three chapter links, also outside the quest", async t => {
  const f = h.actor(t, { stage: 0, at: [2834, 3696, 0], done: DONE, items: [MANUAL] });
  await h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(MANUAL),
    itemId: MANUAL, widgetId: 149 << 16, option: "Read", optionIndex: 2 });
  assert.equal(h.stage(f), 0);
  assert.equal(f.player.getInterfaceId(), 680);
  const shown = (child) => f.calls.findLast(c => c.name === "sendString" && c.args[1] === ((680 << 16) | child))?.args[0];
  const press = (child) => require("../dist/plugins/PluginManager").PluginManager.emitInterfaceActionClick({ player: f.player, buttonId: (680 << 16) | child, action: 1, handled: false });
  // rsprox 243/974863 tick 11828: the title, the contents and the first page's lines.
  assert.deepEqual([6, 10, 11, 45, 79, 80, 81, 61, 63, 75].map(shown), ["Farmer Gricoller's Farming Manual", "1", "2",
    "<col=000080>Contents<col=000000>", "1. Basics", "2. Disease", "3. Soil preparation",
    "<col=000080>Basics", "<col=000000>The aim of Farming is to", "dibber. The soil may first"]);
  press(81);
  assert.deepEqual([shown(10), shown(45)], ["9", "<col=000080>Soil preparation"]);
  press(110);
  assert.deepEqual([shown(11), shown(48), shown(49)], ["12", "<col=800000>Mountain", "Mix 3 buckets of dung and"]);
});
