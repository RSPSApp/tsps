// Run after `yarn build`: node --test tests/lunar-diplomacy-ore-helm-symbols.test.cjs
//
// Lunar Diplomacy's Lunar Isle ore, helm and jinx symbols against the sources:
// Wiki "Lunar ore" (Mining 60, 0 XP), capture rsprox-3027 (ore three ticks after the swing, no
// update_stat) and Wiki "Lunar helm" (lunar bar on an anvil with a hammer, 25 Smithing XP, through
// the chatbox prompt, not the Smithing interface); the five jinx locs are the cache placements
// 15587/17015-17018 verified in search-local-map (LIVE).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STALAGMITE = 15251;
const CHEST_SYMBOL = 17018; // 2223,3811,0
let ANVIL_ID = null, ANVIL_TILE = null;
const CABIN_BOY = 3856;
const STAGE_STAFF_MADE = 155;
const STAGE_SYMBOLS_FOUR = 118;
const STAGE_SYMBOLS_DONE = 120;
const SYMBOLS_ATTRIBUTE = "quest.lunar_diplomacy.symbols";
let I;

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[2304, 10304], [2560, 3648], [2176, 3776]], { definitions: true });
  // The anvil is found on the loaded map by name, as legends-bowl-anvil.test.cjs finds Varrock's.
  for (let x = 2610; x <= 2630 && !ANVIL_TILE; x++) {
    for (let y = 3653; y <= 3673 && !ANVIL_TILE; y++) {
      const found = h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0), null)
        .find((object) => h.core.ObjectDefinition.forId(object.getId())?.getName() === "Anvil");
      if (found) { ANVIL_TILE = [x, y]; ANVIL_ID = found.getId(); }
    }
  }
  assert.ok(ANVIL_TILE, "an anvil in the Rellekka scan window");
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function setMining(f, level) {
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, level);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.MINING, level, false);
}

test("stalagmite: below Mining 60 the ore is refused, whatever the pickaxe (Wiki \"Lunar ore\")", async (t) => {
  const f = h.actor(t, { stage: STAGE_STAFF_MADE, at: [2321, 10342, 2], items: [I.BRONZE_PICKAXE] });
  setMining(f, 59);
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.MINING);
  await h.clickObject(f, STALAGMITE, [2321, 10343]);
  h.ticks(f, 8);
  assert.equal(f.player.getInventory().getAmount(I.LUNAR_ORE), 0);
  assert.equal(h.shown(f)?.text, "You need a Mining level of 60 to mine this rock.", "the Mining skill's refusal box");
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.MINING), xp);
});

test("stalagmite: at Mining 99 one ore a click and no Mining XP (capture rsprox-3027, Wiki 0 XP)", async (t) => {
  const f = h.actor(t, { stage: STAGE_STAFF_MADE, at: [2321, 10342, 2], items: [I.RUNE_PICKAXE] });
  setMining(f, 99);
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.MINING);
  await h.clickObject(f, STALAGMITE, [2321, 10343]);
  h.ticks(f, 8);
  assert.equal(f.player.getInventory().getAmount(I.LUNAR_ORE), 1);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.MINING), xp, "0 XP a success");
});

test("helm: lunar bar on an anvil asks the chatbox prompt and Yes makes the helm for 25 Smithing XP", async (t) => {
  const f = h.actor(t, { stage: STAGE_STAFF_MADE, at: [ANVIL_TILE[0] - 1, ANVIL_TILE[1], 0], items: [I.LUNAR_BAR, I.HAMMER] });
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.SMITHING);
  // h.dispatch waits out the fresh actor's busy ticks; a raw dispatch at once is dropped.
  await h.dispatch(f, {
    type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(I.LUNAR_BAR), itemId: I.LUNAR_BAR,
    target: { kind: "loc", id: ANVIL_ID, x: ANVIL_TILE[0], y: ANVIL_TILE[1] },
  });
  const menu = () => { const shown = h.shown(f); return shown?.who === "menu" ? shown : null; };
  for (let i = 0; i < 15 && !menu(f); i++) h.tick(f);
  assert.equal(menu(f)?.title, "Would you like to make a Lunar helm?");
  assert.notEqual(f.player.getInterfaceId(), h.core.CacheDefinitions.getInterfaceId("smithing"), "no Smithing interface");
  await h.choose(f, "Yes.");
  assert.equal(f.animations.at(-1).id, 898);
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(I.LUNAR_HELM), 1);
  assert.equal(f.player.getInventory().getAmount(I.LUNAR_BAR), 0);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.SMITHING) - xp, 25);
  assert.ok(f.messages.map((m) => m.text).includes("You hammer the Lunar bar and make a Lunar Helm."));
});

test("helm: an Imcando hammer makes it too", async (t) => {
  const f = h.actor(t, { stage: STAGE_STAFF_MADE, at: [ANVIL_TILE[0] - 1, ANVIL_TILE[1], 0], items: [I.LUNAR_BAR, I.IMCANDO_HAMMER] });
  await h.dispatch(f, {
    type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(I.LUNAR_BAR), itemId: I.LUNAR_BAR,
    target: { kind: "loc", id: ANVIL_ID, x: ANVIL_TILE[0], y: ANVIL_TILE[1] },
  });
  for (let i = 0; i < 15 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
  assert.equal(h.shown(f)?.title, "Would you like to make a Lunar helm?");
  await h.choose(f, "Yes.");
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(I.LUNAR_HELM), 1);
});

test("symbols: a legacy-key save with four rubbed normalises, shows the varbits and rubs the last one", async (t) => {
  const legacy = ["16938@2227,3785", "16941@2224,3793", "16975@2222,3790", "16891@2223,3811"];
  const f = h.actor(t, {
    stage: STAGE_SYMBOLS_FOUR, at: [2223, 3810, 0], items: [I.EMERALD_LANTERN_2],
    attributes: { [SYMBOLS_ATTRIBUTE]: legacy },
  });
  // normaliseSymbols runs on the stage change into 118 (and at login/bootstrap): each legacy key
  // still counts, mapped onto a loc the player has not rubbed yet.
  assert.deepEqual(f.player.getAttribute(SYMBOLS_ATTRIBUTE), ["15587", "17015", "17016", "17017"]);
  for (const varbit of [2431, 2432, 2433, 2434]) {
    assert.ok(f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === varbit && c.args[1] === 2), `varbit ${varbit} shown rubbed`);
  }
  h.spawn(f, CABIN_BOY, [2223, 3812, 0]);
  await h.dispatch(f, {
    type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(I.EMERALD_LANTERN_2), itemId: I.EMERALD_LANTERN_2,
    target: { kind: "loc", id: CHEST_SYMBOL, x: 2223, y: 3811 },
  });
  // converse carries the inspect talk on to its "Rub out symbol?" menu and picks "Rub away!".
  await h.converse(f, async () => { for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f); }, ["Rub away!"]);
  assert.equal(h.stage(f), STAGE_SYMBOLS_DONE);
  assert.deepEqual(f.player.getAttribute(SYMBOLS_ATTRIBUTE), ["15587", "17015", "17016", "17017", "17018"]);
  assert.ok(f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === 2435 && c.args[1] === 2), "chest symbol varbit set rubbed");
});
