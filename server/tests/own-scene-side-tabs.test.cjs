// The side tabs in the quest scenes that keep their own areas and controls (closeSideTabs, reopenSideTabs and
// holdSceneClicks in plugins/quests/QuestScenes.js): closed once, back once whichever way the scene ends, and no click
// closes the line a scene waits for. Real players, packets, dialogue and maps.
// From server/: node --test tests/own-scene-side-tabs.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COINS = 995, QUEST_LIST = 399, RUN_VARP = 173, INVENTORY = 149, INVENTORY_TAB = (161 << 16) | 79;
const ELSEWHERE = [3222, 3218, 0];
let api;

before(async () => {
  await h.setup([[3222, 3218], [3017, 3506], [3047, 3204], [2851, 3236], [2834, 9657], [3111, 3367], [3257, 3449], [1696, 2983],
    [3041, 3458], [3165, 9676], [3163, 9699], [1249, 3684], [2945, 3822]], { definitions: true });
  api = h.PM.createApi("OwnSceneSideTabsTest");
});
after(() => h.teardown());

const action = (npc, stepId) => (f) => api.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: h.core.NpcIdentifiers[npc], stepId });
/** A quest line shown and continued. */
const line = (npc, page, text) => (f) => {
  const event = { player: f.player, npcId: h.core.NpcIdentifiers[npc] ?? npc, text, stepId: "test", pages: [{ page }], step: {} };
  api.emitCustomEvent("npc-dialogue:line", event);
  event.before?.();
  event.after();
};
const click = (id, option, [x, y, z]) => (f) => assert.equal(h.PM.emitObjectInteraction({
  player: f.player, object: new h.core.GameObject(id, new h.core.Location(x, y, z), 10, 0, null), objectId: id, location: new h.core.Location(x, y, z),
  definition: h.core.ObjectDefinition.forId(id), clickType: 1, option, handled: false }), true);

/** `closed` and `back`: the ticks after the start at which the tabs close and return, where a recording gives the length. */
const SCENES = [
  { name: "Black Knights' Fortress", key: "black_knights_fortress", at: [3031, 3506, 1], stage: 2, items: ["CABBAGE"], start: action("WITCH_5", "lUsX9u"), done: 3 },
  { name: "the voyage to Crandor", key: "dragon_slayer_i", at: [3047, 3204, 0], stage: 8, start: action("NED", "1nn6tK"), done: 9, closed: 0, back: 14 },
  { name: "Elvarg's first sight", key: "dragon_slayer_i", at: [2834, 3258, 0], stage: 9, start: click(25154, "Enter", [2833, 3256, 0]), done: 9, closed: 0, back: 20 },
  { name: "Getting Ahead", key: "getting_ahead", at: [1249, 3684, 0], stage: 32, closed: 2, back: 19, done: 34,
    start: line("GORDON_2", "Getting Ahead", "That's great! I'd say it's about time for your reward. But first, let's have a look at this head...") },
  { name: "The Ribbiting Tale", key: "the_ribbiting_tale_of_a_lily_pad_labour_dispute", at: [1692, 2980, 0], stage: 14, done: 16,
    start: line("SUE", "The Ribbiting Tale of a Lily Pad Labour Dispute", "Let's!") },
  { name: "A Ruff Situation", key: "a_ruff_situation", at: [3136, 3475, 0], stage: 105, items: ["STRAY_PUPPY", "STRAY_PUPPY_2", "STRAY_PUPPY_3"], done: 120,
    start: line(16530, "A Ruff Situation", "You seem enthusiastic enough. Let's head out.") },
  { name: "A Porcine of Interest", key: "a_porcine_of_interest", at: [3165, 9676, 0], stage: 3, done: 4,
    start: async (f) => { action("PIG_THING", "K_pMcL")(f); await f.connection.dispatch([{ type: "interface_close" }]); } },
  { name: "While Guthix Sleeps", key: "while_guthix_sleeps", at: [2943, 3822, 1], stage: 640, start: click(53288, "Jump", [2943, 3822, 1]), done: 650 },
  { name: "Ethically Acquired Antiquities", key: "ethically_acquired_antiquities", at: [3257, 3449, 0], stage: 28,
    start: line("CURATOR_HAIG_HALEN", "Ethically Acquired Antiquities", "Ah...") },
];

async function begin(t, scene) {
  h.key = scene.key;
  const ids = (scene.items ?? []).map((name) => h.core.ItemIdentifiers[name]);
  const f = h.actor(t, { at: scene.at, stage: scene.stage, items: [COINS, ...ids], done: [], attributes: scene.attributes });
  f.count = 0;
  f.tabs = { closed: [], back: [] };
  const sender = f.player.getPacketSender();
  const close = sender.closeSubInterface.bind(sender), tab = sender.sendTabInterface.bind(sender);
  sender.closeSubInterface = (id, ...rest) => { if (id === INVENTORY_TAB) f.tabs.closed.push(f.count); return close(id, ...rest); };
  sender.sendTabInterface = (slot, id, ...rest) => { if (id === INVENTORY) f.tabs.back.push(f.count); return tab(slot, id, ...rest); };
  await scene.start(f);
  return f;
}
const waiting = (f) => !!h.shown(f)?.text && f.player.getDialogueManager().isActive();
async function step(f, before) {
  f.count++;
  await before?.(f);
  if (waiting(f)) await h.continueLine(f);
  else h.tick(f);
}
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
/** Escape, a click on the ground, the run orb, a row of the quest list, and Drop on the coins. */
const strayClicks = (f) => f.connection.dispatch([
  { type: "interface_close" },
  { type: "move", worldX: f.player.getLocation().getX() + 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false },
  { type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 },
  { type: "widget_action", widgetId: (QUEST_LIST << 16) | 7, groupId: QUEST_LIST, childId: 7, buttonNum: 1, opId: 1, slot: 0 },
  { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: 7, opId: 7, option: "Drop",
    slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === COINS), itemId: COINS },
]);

for (const scene of SCENES.filter(({ done }) => done)) {
  test(`${scene.name}: the tabs close once and come back once`, async (t) => {
    const f = await begin(t, scene);
    for (let i = 0; i < 200 && (f.tabs.back.length === 0 || held(f) || h.stage(f) !== scene.done); i++) await step(f);
    assert.equal(h.stage(f), scene.done);
    assert.equal(held(f), false);
    assert.equal(f.tabs.closed.length, 1);
    assert.equal(f.tabs.back.length, 1);
    if (scene.back !== undefined) assert.deepEqual(f.tabs, { closed: [scene.closed], back: [scene.back] });
  });
}

for (const scene of SCENES) {
  for (const [way, leave] of [
    ["a logout", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
    ["being taken out of it", (f) => { f.player.moveTo(new h.core.Location(...ELSEWHERE)); }],
  ]) {
    test(`${scene.name}: the tabs come back after ${way}`, async (t) => {
      const f = await begin(t, scene);
      for (let i = 0; i < 9; i++) await step(f);
      assert.equal(f.tabs.closed.length, 1);
      assert.equal(f.tabs.back.length, 0);
      await leave(f);
      for (let i = 0; i < 40 && f.tabs.back.length === 0; i++) h.tick(f);
      assert.equal(f.tabs.back.length, 1);
      if (way === "a logout") assert.equal(f.count, 9, "at once");
    });
  }
}

for (const scene of SCENES.filter(({ name }) => /Fortress|voyage|Ribbiting|Ruff|Porcine|Guthix/.test(name))) {
  test(`${scene.name}: Escape, the run orb and other clicks do not close the line it waits for`, async (t) => {
    const f = await begin(t, scene);
    const running = f.player.isRunningReturn();
    let kept = null;
    for (let i = 0; i < 300 && (held(f) || h.stage(f) !== scene.done); i++) {
      if (i === 3) kept = f.player.isRunningReturn() === running;
      await step(f, held(f) ? strayClicks : null);
    }
    assert.equal(h.stage(f), scene.done);
    assert.equal(held(f), false);
    assert.equal(f.tabs.back.length, 1);
    assert.equal(kept, true, "the run setting");
    // Dropped only once out of the scene, if at all: never on the floor of a copy that goes.
    assert.equal(f.player.getInventory().getAmount(COINS)
      + h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getPrivateArea() === null).length, 1);
  });
}

const respawnTile = () => { const l = h.core.GameConstants.DEFAULT_LOCATION; return [l.getX(), l.getY(), l.getZ()]; };
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

for (const [name, alive] of [["Black Knights' Fortress", 0], ["the voyage to Crandor", 0], ["the voyage to Crandor", 12]]) {
  test(`${name}: a death ${alive} ticks in, before the copy opens, ends the scene at the respawn`, async (t) => {
    const f = await begin(t, SCENES.find((scene) => scene.name === name));
    for (let i = 0; i < alive; i++) h.tick(f);
    f.player.setHitpoints(0);
    h.core.TaskManager.submit(new h.core.PlayerDeathTask(f.player));
    let ticks = 0;
    while (held(f) && ticks++ < 15) h.tick(f);
    const respawn = at(f);
    assert.deepEqual(respawn, respawnTile());
    for (let i = 0; i < 40; i++) { h.tick(f); assert.deepEqual(at(f), respawn); }
    assert.equal(f.player.getPrivateArea(), null);
    assert.equal(held(f), false);
    assert.equal(f.player.isUntargetable(), false);
    assert.equal(f.tabs.back.length, 1);
    for (const varbit of [6719, 542, 4606]) assert.equal(f.player.getPacketSender().getVarbit(varbit), 0, String(varbit));
  });
}

/** Whether a player walks from one tile to the other on the loaded map. */
function walks([x, y, z], [toX, toY]) {
  const { RegionManager, Location } = h.core, seen = new Set([`${x},${y}`]), open = [[x, y]];
  while (open.length && seen.size < 1000) {
    const [atX, atY] = open.pop();
    if (atX === toX && atY === toY) return true;
    for (const [dx, dy, wall] of [[1, 0, "blockedEast"], [-1, 0, "blockedWest"], [0, 1, "blockedNorth"], [0, -1, "blockedSouth"]]) {
      const key = `${atX + dx},${atY + dy}`;
      if (seen.has(key) || RegionManager[wall](new Location(atX, atY, z), null) || RegionManager.blocked(new Location(atX + dx, atY + dy, z), null)) continue;
      seen.add(key);
      open.push([atX + dx, atY + dy]);
    }
  }
  return false;
}

test("While Guthix Sleeps: the ambush ends on the temple's roof, and the ledges and the ice wall lead down", async (t) => {
  const scene = SCENES.find(({ name }) => name === "While Guthix Sleeps");
  for (const way of ["ambush", "logout"]) {
    const f = await begin(t, scene);
    if (way === "logout") f.player.getArea().leave(f.player, true);
    else for (let i = 0; i < 200 && h.stage(f) !== 650; i++) await step(f);
    assert.deepEqual(at(f), [2957, 3819, 1], way);
    assert.equal(f.player.getPrivateArea(), null);
    assert.equal(held(f), false);
    if (way === "logout") continue;
    assert.equal(walks(at(f), [2947, 3822]), true);
    // Real clicks: the player walks to the roof's edge. The tiles are the recording's (rev 233 508-765).
    const go = async (id, tile, to) => {
      await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: 1 }]);
      for (let i = 0; i < 25 && String(at(f)) !== String(to); i++) h.tick(f);
      assert.deepEqual(at(f), to, String(id));
    };
    const ROCK = [2943, 3822, 1], EDGE = [2947, 3822, 1], GROUND = [2941, 3822, 0];
    await go(53289, EDGE, ROCK);
    await go(53288, ROCK, EDGE);
    assert.equal(f.player.getPrivateArea(), null, "the ambush doesn't play again");
    await go(53289, EDGE, ROCK);
    await go(53289, EDGE, EDGE); // the roof's ledge, clicked from the rock (rev 233 576)
    await go(53289, EDGE, ROCK);
    await go(53608, [2942, 3822], GROUND);
    for (const id of [29566, 29568, 29570]) f.player.getEquipment().setItem(h.core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new h.core.Item(id, 1));
    await go(53607, [2942, 3822], ROCK);
    await go(53608, [2942, 3822], GROUND);
    assert.equal(walks(at(f), [2941, 3815]), true);
  }
});

test("While Guthix Sleeps: the roof's ledge, clicked from the rock, starts the ambush once and is a plain jump after it", async (t) => {
  const ledge = (f) => f.connection.dispatch([{ type: "object_option", id: 53289, x: 2947, y: 3822, clickType: 1 }]);
  const f = await begin(t, { ...SCENES.find(({ name }) => name === "While Guthix Sleeps"), start: () => new Promise(setImmediate) }); // the login settles first
  h.tick(f);
  await ledge(f);
  for (let i = 0; i < 5 && !f.player.getPrivateArea(); i++) h.tick(f);
  for (let i = 0; i < 5 && String(at(f)) !== "2952,3822,0"; i++) h.tick(f);
  const ambush = f.player.getPrivateArea(), spot = at(f);
  assert.equal(ambush !== null, true, "the ambush starts");
  assert.equal(held(f), true);
  let during = 0;
  for (let i = 0; i < 200 && h.stage(f) !== 650; i++) {
    await step(f, ledge);
    if (h.stage(f) === 650) break;
    during++;
    assert.equal(f.player.getPrivateArea() === ambush, true, "the same ambush goes on");
    assert.deepEqual(at(f), spot);
  }
  assert.equal(during > 3, true);
  assert.deepEqual(at(f), [2957, 3819, 1]);
  f.player.moveTo(new h.core.Location(2943, 3822, 1));
  h.tick(f);
  await ledge(f);
  for (let i = 0; i < 5; i++) h.tick(f);
  assert.deepEqual(at(f), [2947, 3822, 1]);
  assert.equal(f.player.getPrivateArea(), null, "the ambush doesn't play again");
  assert.equal(held(f), false);
  assert.equal(f.tabs.closed.length, 1);
  assert.equal(f.tabs.back.length, 1);
});

test("Ernest's machine keeps the tabs open, and nothing is dropped while it holds the player", async (t) => {
  const f = await begin(t, { key: "ernest_the_chicken", at: [3111, 3368, 2], stage: 2, attributes: { "ernest-the-chicken:parts-handed-in": 1 },
    start: action("PROFESSOR_ODDENSTEIN", "ig6Dot") });
  assert.equal(held(f), true);
  // The machine is done on the ninth tick.
  for (let i = 0; i < 8; i++) { await strayClicks(f); h.tick(f); }
  assert.equal(held(f), true);
  assert.equal(f.player.getInventory().getAmount(COINS), 1);
  for (let i = 0; i < 50 && h.stage(f) !== 3; i++) await step(f);
  assert.equal(h.stage(f), 3);
  assert.deepEqual(f.tabs, { closed: [], back: [] });
});

// 3b14d17c t9632: the throw clears slot 2. Give the player an earlier spare as well.
test("Black Knights' Fortress: throw the selected cabbage and keep the spare", async t => {
  h.key = "black_knights_fortress";
  const { CABBAGE, COINS } = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [3031, 3506, 1], stage: 2, items: [CABBAGE, COINS, CABBAGE], done: [] });
  try {
    await h.dispatch(f, { type: "item_on_object", itemId: CABBAGE, slot: 2, widgetId: 149 << 16,
      objectId: 2336, x: 3031, y: 3507 });
    for (let i = 0; i < 5 && !held(f); i++) h.tick(f);
    assert.equal(held(f), true);
    assert.equal(f.player.getInventory().get(2).getId(), -1);
    assert.equal(f.player.getInventory().get(0).getId(), CABBAGE);
  } finally {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  }
});
