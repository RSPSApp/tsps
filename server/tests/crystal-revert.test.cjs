// Run after `yarn build`: node --test tests/crystal-revert.test.cjs
// Revert on crystal tools and weapons, and Check on the crystal bow and shield (issue 8075).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");

const Revert = require("../plugins/items/CrystalRevert.plugin");

const core = PluginManager.getCoreApi();
const prompts = [];
const itemActions = new Map();
Revert.register({
  core,
  sendMultiChatboxPrompt: (player, title, ...options) => { prompts.push({ title, options }); return true; },
  onItemAction: (name, actions) => itemActions.set(name, { ...itemActions.get(name), ...actions }),
});

function item(id, meta = {}) {
  return {
    id,
    meta: { ...meta },
    getId() { return this.id; },
    getAmount: () => 1,
    getMetaValue(key) { return this.meta[key]; },
    setMetaValue(key, next) { this.meta[key] = next; },
  };
}

function createPlayer(slots) {
  const items = slots.map((entry) => (entry == null ? null : typeof entry === "number" ? item(entry) : entry));
  const player = {
    messages: [],
    dialogues: [],
    items,
    sendMessage(message) { player.messages.push(message); },
    getDialogueManager: () => ({ startDialogues: (chain) => player.dialogues.push([...chain.getDialogues().values()]) }),
    getInventory: () => ({
      getItems: () => items,
      getFreeSlots: () => items.filter((entry) => entry == null).length,
      setItem(slot, next) { items[slot] = next; },
      adds(id) { items[items.indexOf(null)] = item(id); },
      refreshItems() {},
    }),
  };
  return player;
}

const ids = (player) => player.items.map((entry) => entry?.getId() ?? null);

/** Clicks Revert, continues the warning and answers the confirmation (option 1 = Yes, 3 = No). */
function revert(player, slot, answer = 1) {
  prompts.length = 0;
  const target = player.items[slot];
  const action = itemActions.get(CacheDefinitions.getItem(target.getId()).name)?.Revert;
  assert.ok(action, `${CacheDefinitions.getItem(target.getId()).name} has a Revert hook`);
  assert.notEqual(action({ player, item: target, slot, interfaceId: 3214 }), false);
  const [warning, ask] = player.dialogues.at(-1);
  ask.send(player);
  assert.equal(prompts[0].title, "Are you sure you want to dismantle this?");
  assert.deepEqual(prompts[0].options.filter((o) => typeof o === "string"), ["Yes, dismantle it.", "No, I want to keep it."]);
  prompts[0].options[answer]();
  return warning.getText();
}

test("every crystal bow, halberd and shield with Revert in the cache goes back to a crystal weapon seed in its slot", () => {
  const cases = [
    [I.CRYSTAL_BOW, "crystal bow"], [I.CRYSTAL_BOW_3, "crystal bow"], [I.CRYSTAL_BOW_INACTIVE_, "crystal bow"],
    [I.CRYSTAL_HALBERD, "crystal halberd"], [I.CRYSTAL_HALBERD_3, "crystal halberd"], [I.CRYSTAL_HALBERD_INACTIVE_, "crystal halberd"],
    [I.CRYSTAL_SHIELD, "crystal shield"], [I.CRYSTAL_SHIELD_3, "crystal shield"], [I.CRYSTAL_SHIELD_INACTIVE_, "crystal shield"],
  ];
  for (const [id, label] of cases) {
    assert.ok(CacheDefinitions.getItem(id).inventoryActions.includes("Revert"), `${id} lists Revert`);
    const player = createPlayer([I.COINS, id]);
    const warning = revert(player, 1);
    // Captures 819 (bow 24123) and 1162 (shield 23991).
    assert.equal(warning, "When you dismantle this, you will receive one crystal weapon seed but <col=ff0000>no crystal shards</col>.");
    assert.deepEqual(ids(player), [I.COINS, I.CRYSTAL_WEAPON_SEED], `${id}: the seed takes its slot`);
    const [box] = player.dialogues.at(-1);
    assert.equal(box.getItemId(), I.CRYSTAL_WEAPON_SEED);
    assert.equal(box.getText(), `You take apart your ${label}.`);
  }
});

test("every crystal tool with Revert gives back its dragon tool and a crystal tool seed, losing the charges", () => {
  const cases = [
    [I.CRYSTAL_AXE, I.DRAGON_AXE, "crystal axe", "dragon axe"],
    [I.CRYSTAL_AXE_INACTIVE_, I.DRAGON_AXE, "crystal axe", "dragon axe"],
    [I.CRYSTAL_FELLING_AXE, I.DRAGON_FELLING_AXE, "crystal felling axe", "dragon felling axe"],
    [I.CRYSTAL_FELLING_AXE_INACTIVE_, I.DRAGON_FELLING_AXE, "crystal felling axe", "dragon felling axe"],
    [I.CRYSTAL_PICKAXE, I.DRAGON_PICKAXE, "crystal pickaxe", "dragon pickaxe"],
    [I.CRYSTAL_PICKAXE_INACTIVE_, I.DRAGON_PICKAXE, "crystal pickaxe", "dragon pickaxe"],
    [I.CRYSTAL_HARPOON, I.DRAGON_HARPOON, "crystal harpoon", "dragon harpoon"],
    [I.CRYSTAL_HARPOON_INACTIVE_, I.DRAGON_HARPOON, "crystal harpoon", "dragon harpoon"],
  ];
  for (const [id, dragon, label, dragonLabel] of cases) {
    assert.ok(CacheDefinitions.getItem(id).inventoryActions.includes("Revert"), `${id} lists Revert`);
    const player = createPlayer([item(id, { "crystal-pickaxe": { charges: 15000 } }), null]);
    const warning = revert(player, 0);
    assert.equal(warning, `When you dismantle this, you will receive your ${dragonLabel} and one crystal tool seed but <col=ff0000>no crystal shards</col>.`);
    assert.deepEqual(ids(player), [dragon, I.CRYSTAL_TOOL_SEED], label);
    assert.equal(player.items[0].getMetaValue("crystal-pickaxe") ?? null, null, "the dragon tool carries no charges");
    assert.equal(player.dialogues.at(-1)[0].getText(), `You take apart your ${label}.`);
  }
});

test("a tool needs a free slot for its seed, checked again at Yes", () => {
  const full = createPlayer([I.CRYSTAL_PICKAXE]);
  const action = itemActions.get("Crystal pickaxe").Revert;
  action({ player: full, item: full.items[0], slot: 0 });
  assert.deepEqual(full.dialogues, [], "no warning");
  assert.deepEqual(full.messages, ["You need more inventory space to revert the crystal pickaxe."]);

  const player = createPlayer([I.CRYSTAL_PICKAXE, null]);
  action({ player, item: player.items[0], slot: 0 });
  player.items[1] = item(I.COINS);
  player.dialogues.at(-1)[1].send(player);
  prompts.at(-1).options[1]();
  assert.deepEqual(ids(player), [I.CRYSTAL_PICKAXE, I.COINS], "nothing taken apart");
});

test("No keeps the item, and an item moved or dropped before Yes is not taken apart", () => {
  const kept = createPlayer([I.CRYSTAL_SHIELD]);
  revert(kept, 0, 3);
  assert.deepEqual(ids(kept), [I.CRYSTAL_SHIELD]);

  const player = createPlayer([I.CRYSTAL_BOW, null]);
  const action = itemActions.get("Crystal bow").Revert;
  action({ player, item: player.items[0], slot: 0 });
  player.items.reverse();
  prompts.length = 0;
  player.dialogues.at(-1)[1].send(player);
  prompts[0].options[1]();
  assert.deepEqual(ids(player), [null, I.CRYSTAL_BOW]);
});

test("the Gauntlet's crystal tools have no Revert and are left alone", () => {
  for (const id of [I.CRYSTAL_AXE_3, I.CRYSTAL_PICKAXE_3, I.CRYSTAL_HARPOON_3]) {
    assert.equal(CacheDefinitions.getItem(id).inventoryActions.includes("Revert"), false);
    const player = createPlayer([id, null]);
    assert.equal(Revert._test.revert({ player, item: player.items[0], slot: 0 }), false);
  }
});

test("Check on the charged crystal bow and shield says the charges remaining", () => {
  for (const [id, label] of [[I.CRYSTAL_BOW, "crystal bow"], [I.CRYSTAL_BOW_3, "crystal bow"], [I.CRYSTAL_SHIELD, "crystal shield"], [I.CRYSTAL_SHIELD_3, "crystal shield"]]) {
    const check = itemActions.get(CacheDefinitions.getItem(id).name).Check;
    const player = createPlayer([id]);
    check({ player, item: player.items[0] });
    assert.deepEqual(player.messages, [`Your ${label} has 2,500 charges remaining.`], `${id}: a new one holds 2,500`);
  }
  // Capture 1157, worn: "Your crystal shield has 861 charges remaining."
  const player = createPlayer([]);
  itemActions.get("Crystal shield").Check({ player, item: item(I.CRYSTAL_SHIELD, { "crystal-shield": { charges: 861 } }) });
  assert.deepEqual(player.messages, ["Your crystal shield has 861 charges remaining."]);
  assert.equal(itemActions.get("Crystal halberd").Check, undefined, "the halberd keeps its own Check (CrystalHalberd)");
});
