// From server/: node --test tests/legends-bowl-anvil.test.cjs (after yarn build).
//
// The golden bowl of Legends' Quest at the world's anvils: which anvils make it, what it needs, and that
// an attempt cut short costs nothing. The gold bar is used on a real anvil through the real packet path.
// The Smith click, the tick of each step and the failed forging are in legends-quest-caves.test.cjs.
// Ticks in the comments are those of the capture "Legends' Quest" (rev 243).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, ITEM } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const { TEXT, SEQ } = require("../plugins/quests/legendsquest/Caves.LegendsQuest");

const MENU = [TEXT.BOWL_MENU_TITLE, "Yes. | No."];
const KIT = [ITEM.SKETCH, ITEM.HAMMER, ITEM.GOLD_BAR, ITEM.GOLD_BAR];
let core;
let anvil;
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

before(async () => {
  core = await H.boot();
  core.RegionManager.loadMapFiles(3187, 3425);
  core.RegionManager.loadMapFiles(3222, 3218);
  // Varrock's west anvils.
  for (let x = 3180; x <= 3200 && !anvil; x++) {
    for (let y = 3410; y <= 3435 && !anvil; y++) {
      anvil = core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null)
        .find((object) => core.ObjectDefinition.forId(object.getId())?.getName() === "Anvil");
    }
  }
  assert.ok(anvil, "an ordinary anvil on the map");
});
after(() => H.shutdown());

const besideAnvil = () => [anvil.getLocation().getX() - 1, anvil.getLocation().getY(), 0];

function player(t, { stage = STAGE.VESSEL, at = besideAnvil(), items = KIT, smithing = [50, 50] } = {}) {
  const f = H.actor(t, { at, items });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.SMITHING, smithing[0]);
  skills.setCurrentLevel(core.Skill.SMITHING, smithing[1], false);
  quest("legends_quest").setStage(f.player, stage);
  H.tick(f);
  return f;
}

const held = (f) => [ITEM.SKETCH, ITEM.HAMMER, ITEM.GOLD_BAR, ITEM.GOLD_BOWL].map((id) => f.player.getInventory().getAmount(id));
const texts = (f) => f.messages.map((m) => m.text).filter((text) => !text.startsWith("You have unlocked a new music track"));
const menu = (f) => { const shown = H.shown(f); return shown?.who === "menu" ? [shown.title, shown.text] : null; };
const interfaceOpen = (f) => f.player.getInterfaceId() === core.CacheDefinitions.getInterfaceId("smithing");

/** Uses a bar on an anvil and plays the walk to it and the answer. */
async function useBar(f, object = anvil, bar = ITEM.GOLD_BAR) {
  const at = object.getLocation();
  await f.connection.dispatch([{
    type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(bar), itemId: bar,
    target: { kind: "loc", id: object.getId(), x: at.getX(), y: at.getY() },
  }]);
  for (let i = 0; i < 12 && !H.shown(f) && !interfaceOpen(f); i++) H.tick(f);
}

test("an ordinary bar still opens the anvil's own Smithing interface", async (t) => {
  const bar = core.ItemIdentifiers.BRONZE_BAR;
  const f = player(t, { items: [ITEM.SKETCH, ITEM.HAMMER, bar, bar] });
  await useBar(f, anvil, bar);
  assert.ok(interfaceOpen(f));
  assert.equal(menu(f), null);
});

test("a gold bar on an anvil: the menu, and on Yes the bowl four ticks on for both bars and 30 XP (t2596-2611)", async (t) => {
  const f = player(t);
  await useBar(f);
  assert.deepEqual(menu(f), MENU);
  H.ticks(f, 6);
  assert.deepEqual(held(f), [1, 1, 2, 0], "nothing is made before the answer");
  await H.choose(f, "Yes.");
  assert.equal(f.animations.at(-1).id, SEQ.FORGE);
  H.ticks(f, 3);
  assert.deepEqual([held(f), f.xp], [[1, 1, 2, 0], []], "the bars stay until the bowl is made");
  H.tick(f);
  assert.deepEqual(held(f), [1, 1, 0, 1]);
  assert.deepEqual(f.xp.map((entry) => entry.amount), [30]);
  assert.deepEqual(texts(f), [TEXT.BOWL_FORGED]);
  assert.equal(quest("legends_quest").getStage(f.player), STAGE.VESSEL);
});

/** The anvil's own Smith option. */
async function smith(f) {
  const at = anvil.getLocation();
  await f.connection.dispatch([{ type: "object_option", id: anvil.getId(), x: at.getX(), y: at.getY(), clickType: 1 }]);
  for (let i = 0; i < 12 && !H.shown(f) && !interfaceOpen(f); i++) H.tick(f);
}

test("Smith with gold bars in the pack asks about the bowl, and on No the anvil opens for the other bars", async (t) => {
  const bar = core.ItemIdentifiers.BRONZE_BAR;
  for (const stage of [STAGE.VESSEL, STAGE.COMPLETE]) {
    const f = player(t, { stage, items: [ITEM.SKETCH, ITEM.HAMMER, ITEM.GOLD_BAR, bar, bar] });
    await smith(f);
    assert.deepEqual(menu(f), MENU);
    assert.ok(!interfaceOpen(f));
    await H.choose(f, "No.");
    H.ticks(f, 2);
    assert.ok(interfaceOpen(f), `at stage ${stage}`);
  }
  const f = player(t);
  await useBar(f);
  await H.choose(f, "No.");
  H.ticks(f, 2);
  assert.ok(!interfaceOpen(f), "a gold bar used on the anvil has nothing else to make");
  assert.deepEqual([menu(f), held(f)], [null, [1, 1, 2, 0]]);
});

test("No. to the bowl with nothing else to make closes the box, and Smith asks again (t2596-2606)", async (t) => {
  const f = player(t);
  for (let click = 0; click < 2; click++) {
    await smith(f);
    assert.deepEqual(menu(f), MENU);
    await H.choose(f, "No.");
    H.ticks(f, 3);
    assert.equal(H.shown(f) ?? null, null, "nothing follows");
    assert.ok(!interfaceOpen(f));
  }
  assert.deepEqual([held(f), texts(f)], [[1, 1, 2, 0], []]);
});

test("No. to the bowl leaves the click to Lunar Diplomacy's helm", async (t) => {
  const { LUNAR_BAR } = core.ItemIdentifiers;
  const f = player(t, { items: [...KIT, LUNAR_BAR] });
  quest("lunar_diplomacy").setStage(f.player, 155); // the staff handed in: Oneiromancer's clothes
  await smith(f);
  assert.deepEqual(menu(f), MENU);
  await H.choose(f, "No.");
  H.ticks(f, 2);
  assert.equal(menu(f)?.[0], "Would you like to make a Lunar helm?");
  assert.ok(!interfaceOpen(f));
});

test("Smith offers the bowl after the helmet, falls back to other bars and asks again on a new click", async (t) => {
  const f = player(t, { items: [...KIT, core.ItemIdentifiers.BRONZE_BAR] });
  quest("between_a_rock").setStage(f.player, 60);
  for (const answer of ["No.", "Yes."]) {
    await smith(f);
    assert.equal(menu(f)?.[0], "Would you like to make a golden helmet?");
    await H.choose(f, "No.");
    H.ticks(f, 2);
    assert.deepEqual(menu(f), MENU);
    assert.ok(!interfaceOpen(f));
    await H.choose(f, answer);
    H.ticks(f, 4);
    assert.equal(menu(f), null);
    if (answer === "No.") {
      assert.ok(interfaceOpen(f));
      assert.deepEqual(held(f), [1, 1, 2, 0]);
      await f.connection.dispatch([{ type: "interface_close" }]);
      H.ticks(f, 3);
      assert.ok(!interfaceOpen(f));
    }
  }
  assert.deepEqual(held(f), [1, 1, 0, 1]);
  assert.ok(!interfaceOpen(f));
});

test("a bar on the anvil: No. to Between a Rock...'s golden helmet goes on to the bowl", async (t) => {
  const f = player(t);
  const rock = quest("between_a_rock");
  rock.setStage(f.player, rock.completionValue);
  await useBar(f);
  assert.equal(menu(f)?.[0], "Would you like to make a golden helmet?");
  await H.choose(f, "No.");
  H.ticks(f, 2);
  assert.deepEqual(menu(f), MENU);
  await H.choose(f, "Yes.");
  H.ticks(f, 4);
  assert.deepEqual(held(f), [1, 1, 0, 1]);

  // Without the bowl to make, No. still just closes.
  const g = player(t, { stage: 0 });
  rock.setStage(g.player, rock.completionValue);
  await useBar(g);
  await H.choose(g, "No.");
  H.ticks(g, 2);
  assert.deepEqual([menu(g), held(g)], [null, [1, 1, 2, 0]]);
});
test("the sketch on a gold bar away from an anvil makes nothing", async (t) => {
  const f = player(t, { at: [3222, 3218, 0] });
  const inventory = f.player.getInventory();
  await f.connection.dispatch([{
    type: "inventory_use_on", slot: inventory.getSlotForItemId(ITEM.SKETCH), itemId: ITEM.SKETCH,
    target: { kind: "inventory", slot: inventory.getSlotForItemId(ITEM.GOLD_BAR), itemId: ITEM.GOLD_BAR },
  }]);
  H.ticks(f, 8);
  assert.equal(menu(f), null);
  assert.deepEqual(held(f), [1, 1, 2, 0]);
  assert.deepEqual(f.xp, []);
});

test("a missing prerequisite keeps every item and gives no XP (Wiki)", async (t) => {
  const without = (id) => { const items = [...KIT]; items.splice(items.indexOf(id), 1); return items; };
  for (const [name, options] of [
    ["sketch", { items: without(ITEM.SKETCH) }],
    ["hammer", { items: without(ITEM.HAMMER) }],
    ["second bar", { items: without(ITEM.GOLD_BAR) }],
    ["smithing", { smithing: [49, 49] }],
  ]) {
    await t.test(name, async (t) => {
      const f = player(t, options);
      const before = held(f);
      await useBar(f);
      if (name === "sketch") assert.equal(menu(f), null, "the bowl is not offered without it");
      else {
        assert.deepEqual(menu(f), MENU);
        await H.choose(f, "Yes.");
        assert.ok(H.shown(f) || texts(f).length, "the player is told why");
      }
      H.ticks(f, 6);
      assert.deepEqual(held(f), before);
      assert.deepEqual(f.xp, []);
      assert.equal(quest("legends_quest").getStage(f.player), STAGE.VESSEL);
    });
  }
});

test("a Smithing level boosted to 50 is enough", async (t) => {
  const f = player(t, { smithing: [49, 50] });
  await useBar(f);
  await H.choose(f, "Yes.");
  H.ticks(f, 4);
  assert.deepEqual(held(f), [1, 1, 0, 1]);
});

test("after the quest the bowl is offered, and can be made, without the sketch (Wiki)", async (t) => {
  const original = Math.random;
  t.after(() => { Math.random = original; });
  const f = player(t, { stage: STAGE.COMPLETE, items: [ITEM.HAMMER, ITEM.GOLD_BAR, ITEM.GOLD_BAR] });
  await useBar(f);
  assert.deepEqual(menu(f), MENU);
  Math.random = () => 0.99; // over the failure chance
  await H.choose(f, "Yes.");
  H.ticks(f, 4);
  assert.deepEqual(held(f), [0, 1, 0, 1]);
  assert.deepEqual(texts(f), [TEXT.BOWL_FORGED]);
  assert.deepEqual(f.xp.map((entry) => entry.amount), [30]);
});

test("a second click during the forge makes one bowl; leaving during it makes none and keeps both bars", async (t) => {
  const f = player(t, { items: [...KIT, ITEM.GOLD_BAR, ITEM.GOLD_BAR] });
  await useBar(f);
  await H.choose(f, "Yes.");
  H.tick(f);
  await useBar(f);
  if (menu(f)) await H.choose(f, "Yes.");
  H.ticks(f, 10);
  assert.deepEqual(held(f), [1, 1, 2, 1], "one bowl for the one forging");
  assert.deepEqual(f.xp.map((entry) => entry.amount), [30]);

  const g = player(t);
  await useBar(g);
  await H.choose(g, "Yes.");
  H.tick(g);
  g.player.moveTo(new core.Location(3222, 3218, 0));
  H.ticks(g, 8);
  assert.deepEqual(held(g), [1, 1, 2, 0]);
  assert.deepEqual(g.xp, []);
  assert.equal(g.player.getMovementQueue().isMovementBlocked?.() ?? false, false, "free to walk on");
});

/** An anvil only this player has, on open floor with open floor north of it (Doric's is used from there). */
function ownAnvil(t, f, id) {
  let tile = null;
  for (let x = 3223; x <= 3227 && !tile; x++) {
    for (let y = 3216; y <= 3220 && !tile; y++) {
      const open = core.RegionManager.getClipping(x, y + 1, 0, null) === 0
        && core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null).length === 0;
      if (open) tile = [x, y, 0];
    }
  }
  assert.ok(tile, "open floor for the anvil");
  const object = new core.GameObject(id, new core.Location(...tile), 10, 0, null).setOwner(f.player);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  return object;
}

test("Doric's anvil stays Doric's: no bowl there before Doric's Quest is done, and it is offered after", async (t) => {
  const id = core.CacheDefinitions.getLocId("dorics_anvil");
  for (const done of [false, true]) {
    const f = player(t, { at: [3222, 3218, 0] });
    const dorics = quest("dorics_quest");
    dorics.setStage(f.player, done ? dorics.completionValue : 0);
    await useBar(f, ownAnvil(t, f, id));
    assert.deepEqual(menu(f), done ? MENU : null);
    assert.deepEqual(held(f), [1, 1, 2, 0]);
    core.World.getPlayers().remove(f.player);
  }
});

test("the special-purpose anvils do not make the bowl (Wiki: Anvil)", async (t) => {
  for (const name of ["chasm_anvil", "ds2_ac_forge_anvil"]) {
    await t.test(name, async (t) => {
      const id = core.CacheDefinitions.getLocId(name);
      assert.ok(Number.isInteger(id));
      const f = player(t, { at: [3222, 3218, 0] });
      const object = ownAnvil(t, f, id);
      assert.equal(core.ObjectDefinition.forPlayer(id, f.player).getName(), "Anvil");
      await useBar(f, object);
      const [x, y] = H.xy(f.player.getLocation());
      const [ax, ay] = H.xy(object.getLocation());
      assert.ok(Math.max(Math.abs(x - ax), Math.abs(y - ay)) <= 1, "the player reached the anvil");
      assert.equal(menu(f), null);
      assert.deepEqual(held(f), [1, 1, 2, 0]);
      assert.deepEqual(f.xp, []);
    });
  }
});

test("the Imcando hammer makes the bowl from the pack or either hand (Wiki: Imcando hammer)", async (t) => {
  const { IMCANDO_HAMMER, IMCANDO_HAMMER_OFF_HAND_ } = core.ItemIdentifiers;
  for (const [how, slot, id] of [["pack", null, IMCANDO_HAMMER], ["wielded", core.Equipment.WEAPON_SLOT, IMCANDO_HAMMER],
    ["off-hand worn", core.Equipment.SHIELD_SLOT, IMCANDO_HAMMER_OFF_HAND_]]) {
    const f = player(t, { items: [ITEM.SKETCH, ITEM.GOLD_BAR, ITEM.GOLD_BAR, ...(slot === null ? [id] : [])] });
    if (slot !== null) f.player.getEquipment().setItem(slot, new core.Item(id, 1));
    await useBar(f);
    assert.deepEqual(menu(f), MENU, how);
    await H.choose(f, "Yes.");
    H.ticks(f, 4);
    assert.equal(f.player.getInventory().getAmount(ITEM.GOLD_BOWL), 1, how);
    core.World.getPlayers().remove(f.player);
  }
});
