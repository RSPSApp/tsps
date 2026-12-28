// Run after `yarn build`: node --test tests/gotr-lost-items.test.cjs
//
// Apprentice Felix's lost Tarnished locket and Lost bag, the Lost bag's Inspect letter,
// colour memory across dyeing/reverting/destruction, and Destroy on a free-to-play world dropping
// the bag and Amulet of the Eye on the floor instead of destroying them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const { StatementDialogue } = require("../dist/game/model/dialogues/entries/impl/StatementDialogue");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const Shared = require("../plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift");
const Records = require("../plugins/minigames/guardiansoftherift/Records.GuardiansOfTheRift");
const LostItems = require("../plugins/minigames/guardiansoftherift/LostItems.GuardiansOfTheRift");
const Amulet = require("../plugins/minigames/guardiansoftherift/Amulet.GuardiansOfTheRift");

const LOCKET = 26910;
const BAGS = [26912, 26984, 26986, 26988];
const AMULETS = [26914, 26990, 26992, 26994];
const INSPECT = [
  "To whomever reads this,",
  "I hope that this bag finds a home someday. It was a custom order for a client, but due to some unforeseen circumstances and a grave mistake on my part, they never received it.",
  "As the years have gone on, it has weighed heavily on my mind. I've put too much work into this for it to simply sit on a shelf and be admired by me alone, so instead I intend to conjure a portal and thrust it in. It will then be cleared from my mind and left for fate to decide what becomes of it.",
  "If someone is reading this, I hope that the bag brings you great fortune and success.",
  "A wistful tailor.",
].join("<br><br>");

let core;
const hooks = { actions: new Map(), genericActions: [], conditions: [], custom: new Map(), persisted: new Map() };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const api = {
    core,
    persistAttribute: (key, value) => hooks.persisted.set(key, value),
    onItemAction: (name, actions) => {
      if (typeof name === "function") hooks.genericActions.push(name);
      else {
        const current = hooks.actions.get(name) ?? {};
        hooks.actions.set(name, { ...current, ...actions });
      }
    },
    onNpcDialogueCondition: (handler) => hooks.conditions.push(handler),
    onCustomEvent: (name, handler) => hooks.custom.set(name, [...(hooks.custom.get(name) ?? []), handler]),
    onItemOnNpc: (handler) => hooks.custom.set("item-on-npc", [...(hooks.custom.get("item-on-npc") ?? []), handler]),
    onPlayerLogin: (handler) => hooks.custom.set("player-login", [...(hooks.custom.get("player-login") ?? []), handler]),
    emitCustomEvent(name, payload) {
      if (name === "quest:is-complete") payload.complete = payload.key === "temple_of_the_eye" && payload.player.questDone === true;
      for (const handler of hooks.custom.get(name) ?? []) handler(payload);
    },
  };
  Shared.bind(api);
  LostItems.attach(api);
  Amulet.attach(api);
});

function player() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(8200 + Math.floor(Math.random() * 900));
  p.setUsername("lostqa");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.questDone = true;
  p.needsPlacement = false;
  return p;
}

function emit(name, payload) {
  if (name === "quest:is-complete") payload.complete = payload.key === "temple_of_the_eye" && payload.player.questDone === true;
  for (const handler of hooks.custom.get(name) ?? []) handler(payload);
}

function condition(p, text, stepId, pages = [{ page: "Apprentice Felix" }]) {
  const event = { player: p, npcId: core.CacheDefinitions.getNpcId("gotr_reward_trader"), pages, text, stepId };
  for (const handler of hooks.conditions) {
    const answer = handler(event);
    if (answer !== null && answer !== undefined) return answer;
  }
  return null;
}

function felixAction(p, stepId, pages = [{ page: "Apprentice Felix" }]) {
  const event = { player: p, kind: "message", stepId, pages, handled: false };
  emit("npc-dialogue:action", event);
  return event;
}

test("Lost bag Inspect shows the letter inside in a statement box", () => {
  const inspect = hooks.actions.get("Lost bag")?.Inspect;
  assert.equal(typeof inspect, "function");
  const p = player();
  assert.equal(inspect({ player: p, itemId: BAGS[0] }), true);
  const box = p.getDialogueManager().getCurrent();
  assert.ok(box instanceof StatementDialogue);
  assert.equal(box.getText(), INSPECT);
  assert.match(box.getText(), /A wistful tailor\.$/);
  assert.equal(LostItems.INSPECT_TEXT, INSPECT);
});

test("Felix answers the lost locket only after finding it before exchanging it, and the lost bag once found", () => {
  const p = player();
  assert.equal(condition(p, "If the player lost an item:"), false, "nothing lost before finding anything");
  Records.setSetting(p, "gotr_locket_obtained", 1);
  assert.equal(condition(p, "If the player lost an item:"), true, "lost locket offers the lost-item topic");
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), true);
  assert.equal(condition(p, "If the player lost the Lost bag:"), false);
  p.getInventory().adds(LOCKET, 1);
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), false, "holding the locket is not losing it");
  p.getInventory().deleteNumber(LOCKET, 1);
  Records.setSetting(p, "gotr_amulet_of_the_eye_obtained", 1);
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), false, "the Guide replaces the Amulet, not Felix");
  assert.equal(condition(p, "If the player lost an item:"), false);
  Records.setSetting(p, "gotr_bag_obtained", 1);
  assert.equal(condition(p, "If the player lost an item:"), true);
  assert.equal(condition(p, "If the player lost the Lost bag:"), true);
  p.getBank(0).setItem(0, new Item(BAGS[2], 1));
  assert.equal(condition(p, "If the player lost the Lost bag:"), false, "a banked bag is not lost");
  p.getBank(0).deleteAtSlot(0, 1);
  assert.equal(condition(p, "If the player lost the Lost bag:"), true);
});

test("Felix does not hand out a second locket or bag while the first is in a grave, Death's Office or an item retrieval service, but replaces a dropped one", (t) => {
  const p = player();
  Records.setSetting(p, "gotr_locket_obtained", 1);
  Records.setSetting(p, "gotr_bag_obtained", 1);
  const stateHandlers = hooks.custom.get("gravestones:state") ?? [];
  const retrievalHandlers = hooks.custom.get("item-retrieval:items") ?? [];
  const stored = { grave: null, office: [] };
  const kept = [];
  hooks.custom.set("gravestones:state", [
    ...stateHandlers,
    (payload) => {
      if (payload.player !== p) return;
      payload.grave = stored.grave;
      payload.office = stored.office;
    },
  ]);
  hooks.custom.set("item-retrieval:items", [
    ...retrievalHandlers,
    (payload) => {
      if (payload.player === p) payload.items = kept;
    },
  ]);
  t.after(() => {
    hooks.custom.set("gravestones:state", stateHandlers);
    hooks.custom.set("item-retrieval:items", retrievalHandlers);
  });

  stored.grave = { items: [{ id: LOCKET, amount: 1 }, { id: BAGS[1], amount: 1 }] };
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), false, "a locket in the grave is not lost");
  assert.equal(condition(p, "If the player lost the Lost bag:"), false, "a bag in the grave is not lost");
  assert.equal(LostItems._test.bagIdFor(p), BAGS[1], "a bag in the grave still gives its colour");
  const staleLocket = felixAction(p, "aojaYk");
  assert.equal(staleLocket.end, true);
  assert.equal(p.getInventory().getAmount(LOCKET), 0, "no second locket while the grave holds one");
  const staleBag = felixAction(p, "UCw88t");
  assert.equal(staleBag.end, true);
  assert.equal(p.getInventory().getAmount(BAGS[1]), 0, "no second bag while the grave holds one");

  stored.grave = null;
  stored.office = [{ id: LOCKET, amount: 1 }, { id: BAGS[2], amount: 1 }];
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), false, "a locket at Death's Office is not lost");
  assert.equal(condition(p, "If the player lost the Lost bag:"), false, "a bag at Death's Office is not lost");

  stored.office = [];
  kept.push({ itemId: LOCKET, amount: 1 }, { itemId: BAGS[3], amount: 1 });
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), false, "a locket with an item retrieval service is not lost");
  assert.equal(condition(p, "If the player lost the Lost bag:"), false, "a bag with an item retrieval service is not lost");

  kept.length = 0;
  assert.equal(condition(p, "If the player lost an item:"), true, "one dropped on the ground can be requested again");
  assert.equal(condition(p, "If the player lost the Tarnished locket:"), true);
  assert.equal(condition(p, "If the player lost the Lost bag:"), true);
});

test("Felix gives the locket and the remembered-coloured bag, and refuses when full or ineligible", () => {
  const p = player();
  Records.setSetting(p, "gotr_locket_obtained", 1);
  const giveLocket = felixAction(p, "aojaYk");
  assert.equal(giveLocket.handled, true);
  assert.equal(p.getInventory().getAmount(LOCKET), 1);
  assert.deepEqual(giveLocket.box, { items: [LOCKET] });
  const again = felixAction(p, "aojaYk");
  assert.equal(again.end, true);
  assert.equal(p.getInventory().getAmount(LOCKET), 1, "no duplicate from a stale claim");

  Records.setSetting(p, "gotr_bag_obtained", 1);
  LostItems._test.rememberColour(p, BAGS[3]);
  const given = felixAction(p, "UCw88t");
  assert.equal(given.handled, true);
  assert.equal(p.getInventory().getAmount(BAGS[3]), 1, "blue bag kept its colour");
  assert.equal(p.getInventory().getAmount(BAGS[0]), 0);
  assert.deepEqual(given.box, { items: [BAGS[3]] });

  const full = player();
  Records.setSetting(full, "gotr_locket_obtained", 1);
  for (let slot = 0; slot < 28; slot++) full.getInventory().setItem(slot, new Item(995, 1));
  assert.equal(condition(full, "If the player has no inventory space:", "sqmccR"), true);
  assert.equal(condition(player(), "If the player has no inventory space:", "sqmccR"), false);
  const denied = felixAction(full, "aojaYk");
  assert.equal(denied.end, true);
  assert.equal(full.getInventory().getAmount(LOCKET), 0);

  const duplicate = player();
  Records.setSetting(duplicate, "gotr_bag_obtained", 1);
  duplicate.getInventory().adds(BAGS[0], 1);
  const ineligible = felixAction(duplicate, "UCw88t");
  assert.equal(ineligible.end, true);
  assert.equal(duplicate.getInventory().getAmount(BAGS[0]), 1);

  const outside = player();
  Records.setSetting(outside, "gotr_locket_obtained", 1);
  const other = felixAction(outside, "aojaYk", [{ page: "Other NPC" }]);
  assert.equal(other.handled, false);
  assert.equal(outside.getInventory().getAmount(LOCKET), 0);
  const byId = { player: outside, npcId: core.CacheDefinitions.getNpcId("gotr_reward_trader"), kind: "message", stepId: "aojaYk", pages: [], handled: false };
  emit("npc-dialogue:action", byId);
  assert.equal(outside.getInventory().getAmount(LOCKET), 1, "the Felix NPC id is enough without pages");
});

test("dye, revert and destroy events keep the bag and Amulet of the Eye colours for reclaiming", () => {
  const p = player();
  Records.setSetting(p, "gotr_bag_obtained", 1);
  emit("ornament-kits:applied", { player: p, result: BAGS[1] });
  assert.equal(LostItems._test.bagIdFor(p), BAGS[1]);
  emit("destroy-item:destroyed", { player: p, itemId: BAGS[2] });
  assert.equal(LostItems._test.bagIdFor(p), BAGS[2]);
  const reclaimed = felixAction(p, "UCw88t");
  assert.equal(reclaimed.handled, true);
  assert.equal(p.getInventory().getAmount(BAGS[2]), 1);
  emit("ornament-kits:reverted", { player: p, result: BAGS[0] });
  assert.equal(LostItems._test.bagIdFor(p), BAGS[0]);

  const q = player();
  Records.setSetting(q, "gotr_amulet_of_the_eye_obtained", 1);
  emit("ornament-kits:applied", { player: q, result: AMULETS[1] });
  const guideEvent = (stepId) => ({ player: q, kind: "message", stepId, pages: [{ page: "Lumbridge Guide" }], handled: false });
  const given = guideEvent("z2W5bj");
  emit("npc-dialogue:action", given);
  assert.equal(q.getInventory().getAmount(AMULETS[1]), 1, "reclaimed amulet keeps its applied dye");
  q.getInventory().resetItems();
  emit("destroy-item:destroyed", { player: q, itemId: AMULETS[3] });
  const again = guideEvent("z2W5bj");
  emit("npc-dialogue:action", again);
  assert.equal(q.getInventory().getAmount(AMULETS[3]), 1, "reclaimed amulet keeps the colour it was destroyed in");
  q.getInventory().resetItems();
  emit("ornament-kits:reverted", { player: q, result: AMULETS[0] });
  const plain = guideEvent("z2W5bj");
  emit("npc-dialogue:action", plain);
  assert.equal(q.getInventory().getAmount(AMULETS[0]), 1, "reverting resets the colour to plain");
});

test("Destroy on a free world drops the Lost bag and Amulet of the Eye on the floor; members worlds leave it to DestroyItem", (t) => {
  const dropItemId = [BAGS[0], BAGS[2], AMULETS[0], AMULETS[2]];
  let members = false;
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => members);
  const drops = [];
  t.mock.method(ItemOnGroundManager, "registerLocation", (owner, item, at) => { drops.push([owner, item.getId(), item.getAmount(), at]); return item; });
  for (const id of dropItemId) {
    const p = player();
    const item = new Item(id, 1);
    p.getInventory().setItem(0, item);
    let discarded = null;
    const handler = id === BAGS[0] || id === BAGS[2]
      ? hooks.actions.get("Lost bag")?.Destroy
      : hooks.actions.get("Amulet of the Eye")?.Destroy;
    assert.equal(typeof handler, "function", `${id} has Destroy`);
    const event = { player: p, item, itemId: id, slot: 0, interfaceId: core.Inventory.INTERFACE_ID, handled: false };
    const onDiscard = (payload) => { if (payload.player === p) discarded = payload.item; };
    hooks.custom.set("item:discarded", [...(hooks.custom.get("item:discarded") ?? []), onDiscard]);
    assert.equal(handler(event), true);
    assert.equal(event.handled, true);
    assert.equal(p.getInventory().getItems()[0]?.getId() ?? -1, -1, "removed from inventory");
    assert.equal(drops.at(-1)[1], id);
    assert.equal(drops.at(-1)[0], p);
    assert.deepEqual([drops.at(-1)[3].getX(), drops.at(-1)[3].getY(), drops.at(-1)[3].getZ()],
      [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()]);
    assert.equal(discarded?.getId(), id);
  }
  members = true;
  for (const id of [BAGS[0], AMULETS[0]]) {
    const p = player();
    const item = new Item(id, 1);
    p.getInventory().setItem(0, item);
    const handler = id === BAGS[0] ? hooks.actions.get("Lost bag")?.Destroy : hooks.actions.get("Amulet of the Eye")?.Destroy;
    const event = { player: p, item, itemId: id, slot: 0, interfaceId: core.Inventory.INTERFACE_ID, handled: false };
    assert.equal(handler(event), false, "members worlds let DestroyItem ask first");
    assert.equal(event.handled, false);
    assert.equal(p.getInventory().getItems()[0], item);
  }
});
