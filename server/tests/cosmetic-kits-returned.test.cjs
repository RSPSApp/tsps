// Run after `yarn build`: node --test tests/cosmetic-kits-returned.test.cjs
// Cosmetic items that come apart, by real clicks and real deaths to another player:
//  - Osmumten's fang (or), Elidinis' ward (or) and the Masori assembler give their kit back on Dismantle and in a PvP
//    death (Wiki: each item's page, "Changes", 25 March 2026), the assembler with a needle (Wiki: Masori crafting kit);
//  - Sanguine Torva "can be reverted anytime. However, the blood runes will not be returned" (Wiki: Sanguine torva);
//  - the poisoned, locked, uncharged and restyled forms of an ornamented item give the kit back as the first form does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { kits } = require("../plugins/items/data/ornament-kits.json");

const TOWN = [3222, 3230];
const WILDERNESS = [3160, 3544]; // level 4
const DEEP_WILDERNESS = [3100, 3750]; // level 29
const NOBODY = { killer: null };
const NEEDLE_TO_REMOVE = "A needle is required to remove this crafting kit.";
const NEEDLE_TO_ATTACH = "A needle is required to work with this crafting kit.";

let core, I;
before(async () => { ({ core } = await World.start([TOWN, WILDERNESS, DEEP_WILDERNESS])); I = core.ItemIdentifiers; });
after(() => World.stop());

const nameOf = (id) => `${core.CacheDefinitions.getItem(id).name}#${id}`;
const names = (ids) => ids.map(nameOf).sort();
const held = (it) => it.getInventory().getValidItems().map((item) => nameOf(item.getId())).sort();
const give = (it, ...ids) => ids.forEach((id) => it.getInventory().adds(id, 1));

/** A player at `tile` carrying `ids`, and the text of every chat box they are shown. */
function player(t, tile, ...ids) {
  const it = World.player(t, tile);
  give(it, ...ids);
  it.boxes = [];
  const manager = it.getDialogueManager();
  const start = manager.startDialogues.bind(manager);
  manager.startDialogues = (builder) => {
    for (const dialogue of builder.getDialogues().values()) it.boxes.push(dialogue.text);
    return start(builder);
  };
  return it;
}

async function option(it, id, name) {
  await World.clickItem(it, id, name);
  World.tick(2);
}

/** Uses the first item on the second, as the client does. */
async function use(it, id, onId) {
  const inventory = it.getInventory();
  const [slot, target] = [id, onId].map((each) => inventory.getSlotForItemId(each));
  await World.send(it, { type: "inventory_use_on", slot, itemId: id, target: { kind: "inventory", slot: target, itemId: onId } });
  World.tick(2);
}

/** `ids`, worn or carried, are lost skulled at `tile` to another player (or to nobody): who ends up with what. */
function die(t, tile, ids, { killer = World.player(t, tile), worn = false, meta = null } = {}) {
  const it = World.player(t, tile);
  ids.forEach((id, slot) => {
    const item = new core.Item(id, 1, meta);
    if (worn) it.getEquipment().setItem(core.CacheDefinitions.getItem(id).wearPos, item);
    else it.getInventory().setItem(slot, item);
  });
  core.CombatFactory.skull(it, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    floor.push([owner, item.getId(), item.getAmount()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  if (killer) it.getCombat().addDamage(killer, 99);
  it.setHitpoints(0);
  it.appendDeath();
  World.tick(8);
  mock.mock.restore();
  const loot = floor.filter(([owner, id]) => owner === killer && id !== I.BONES);
  return {
    held: held(it),
    worn: it.getEquipment().getValidItems().map((item) => nameOf(item.getId())),
    loot: loot.filter(([, id]) => id !== I.COINS).map(([, id]) => nameOf(id)).sort(),
    coins: loot.filter(([, id]) => id === I.COINS).reduce((sum, [, , amount]) => sum + amount, 0),
    grave: (it.getAttribute("gravestones:grave")?.items ?? []).map((item) => nameOf(item.id)).sort(),
  };
}

/** What the Items Kept on Death screen says of each carried item, with a skull, by the toggles clicked. */
async function screen(t, ids, { playerKill = true, wilderness = true } = {}) {
  const it = player(t, TOWN, ...ids);
  let shown = null;
  const sender = it.getPacketSender();
  const script = sender.sendInterfaceScript.bind(sender);
  sender.sendInterfaceScript = (id, ...rest) => {
    if (id === 972) shown = rest.at(-1);
    return script(id, ...rest);
  };
  await World.click(it, 387, 5, -1);
  World.tick();
  const toggles = [1, ...(playerKill ? [2] : []), ...(wilderness ? [3] : [])];
  for (const toggle of toggles) {
    await World.send(it, { type: "dialogue_continue", widgetId: (4 << 16) | 12, childIndex: toggle });
    World.tick();
  }
  const states = new Map([[323, "kept"], [367, "grave"], [1991, "lost"]]);
  return Object.fromEntries(shown[584].slots.map(({ itemId }, slot) => [nameOf(itemId), states.get(shown[468].slots[slot].itemId)]));
}

test("the phalanx and the Menaphite kit go on with their box, come off with Dismantle, and go on again", async (t) => {
  for (const [kit, plain, made, box] of [
    [I.CURSED_PHALANX, I.OSMUMTENS_FANG, I.OSMUMTENS_FANG_OR_, /^You carefully attach the phalanx to the fang\./],
    [I.MENAPHITE_ORNAMENT_KIT, I.ELIDINIS_WARD_F_, I.ELIDINIS_WARD_OR_, /^You carefully drip the dye over the ward\./],
  ]) {
    const it = player(t, TOWN, kit, plain);
    for (let round = 0; round < 2; round++) {
      await use(it, kit, plain);
      assert.deepEqual(held(it), names([made]));
      assert.match(it.boxes.at(-1), box);
      await option(it, made, "Dismantle");
      assert.deepEqual(held(it), names([plain, kit]));
      assert.equal(it.messages.at(-1), "You remove the kit from the item.");
    }
  }
});

test("a full inventory leaves the fang and its phalanx together", async (t) => {
  const it = player(t, TOWN, I.OSMUMTENS_FANG_OR_);
  it.getInventory().adds(I.LOBSTER, 27);
  await option(it, I.OSMUMTENS_FANG_OR_, "Dismantle");
  assert.equal(it.getInventory().getAmount(I.OSMUMTENS_FANG_OR_), 1);
  assert.equal(it.getInventory().getAmount(I.CURSED_PHALANX), 0);
});

test("the Masori assembler asks for a needle or a costume needle to be made and to come apart", async (t) => {
  for (const needle of [I.NEEDLE, I.COSTUME_NEEDLE]) {
    const it = player(t, TOWN, I.MASORI_CRAFTING_KIT, I.AVAS_ASSEMBLER);
    await use(it, I.MASORI_CRAFTING_KIT, I.AVAS_ASSEMBLER);
    assert.equal(it.boxes.at(-1), NEEDLE_TO_ATTACH);
    assert.deepEqual(held(it), names([I.MASORI_CRAFTING_KIT, I.AVAS_ASSEMBLER]));
    give(it, needle);
    await use(it, I.MASORI_CRAFTING_KIT, I.AVAS_ASSEMBLER);
    assert.deepEqual(held(it), names([I.MASORI_ASSEMBLER, needle]));
    it.getInventory().deleteNumber(needle, 1);
    await option(it, I.MASORI_ASSEMBLER, "Dismantle");
    assert.equal(it.boxes.at(-1), NEEDLE_TO_REMOVE);
    assert.deepEqual(held(it), names([I.MASORI_ASSEMBLER]));
    give(it, needle);
    await option(it, I.MASORI_ASSEMBLER, "Dismantle");
    assert.equal(it.boxes.at(-1), "You dismantle your masori assembler.");
    assert.deepEqual(held(it), names([I.AVAS_ASSEMBLER, I.MASORI_CRAFTING_KIT, needle]));
  }
});

test("Sanguine Torva reverts to Torva, without the runes and beside the kit", async (t) => {
  for (const [made, plain] of [
    [I.SANGUINE_TORVA_FULL_HELM, I.TORVA_FULL_HELM],
    [I.SANGUINE_TORVA_PLATEBODY, I.TORVA_PLATEBODY],
    [I.SANGUINE_TORVA_PLATELEGS, I.TORVA_PLATELEGS],
  ]) {
    const it = player(t, TOWN, made, I.ANCIENT_BLOOD_ORNAMENT_KIT);
    await option(it, made, "Revert");
    assert.deepEqual(held(it), names([plain, I.ANCIENT_BLOOD_ORNAMENT_KIT]));
  }
});

test("every form that has a Dismantle or Revert option gives its plain item and one kit", async (t) => {
  const forms = kits.filter((entry) => entry.applies === false && entry.revertable !== false);
  assert.equal(forms.length, 29);
  for (const { kit, base, result } of forms) {
    const it = player(t, TOWN, result);
    const name = ["Dismantle", "Revert"].find((each) => core.CacheDefinitions.getItem(result).inventoryActions.includes(each));
    await option(it, result, name);
    assert.deepEqual(held(it), names([base, kit]), nameOf(result));
  }
});

test("a poisoned or uncharged item takes no kit", async (t) => {
  for (const [kit, plain] of [[I.BOUNTY_HUNTER_ORNAMENT_KIT, I.DRAGON_DAGGER_P_], [I.TRAILBLAZER_TOOL_ORNAMENT_KIT, I.INFERNAL_AXE_UNCHARGED_]]) {
    const it = player(t, TOWN, kit, plain);
    await use(it, kit, plain);
    assert.deepEqual(held(it), names([kit, plain]));
  }
});

test("a dragon dagger (cr) and spear (cr) are poisoned and wiped clean as the plain ones are", async (t) => {
  const { CombatPoisonData } = require("../dist/game/task/impl/CombatPoisonEffect");
  CombatPoisonData.init();
  const vials = [I.WEAPON_POISON, I.WEAPON_POISON_PLUS_, I.WEAPON_POISON_PLUS_PLUS_];
  for (const [clean, poisoned, plain] of [
    [I.DRAGON_DAGGER_CR_, [28021, 28023, 28025], [I.DRAGON_DAGGER_P_, I.DRAGON_DAGGER_P_PLUS_, I.DRAGON_DAGGER_P_PLUS_PLUS_]],
    [I.DRAGON_SPEAR_CR_, [28043, 28045, 28047], [I.DRAGON_SPEAR_P_, I.DRAGON_SPEAR_P_PLUS_, I.DRAGON_SPEAR_P_PLUS_PLUS_]],
  ]) {
    for (let tier = 0; tier < 3; tier++) {
      const it = player(t, TOWN, vials[tier], clean, I.CLEANING_CLOTH);
      await use(it, vials[tier], clean);
      assert.deepEqual(held(it), names([I.VIAL, poisoned[tier], I.CLEANING_CLOTH]));
      const strength = CombatPoisonData.getPoisonType(new core.Item(poisoned[tier], 1));
      assert.ok(strength != null && strength === CombatPoisonData.getPoisonType(new core.Item(plain[tier], 1)), nameOf(poisoned[tier]));
      await use(it, I.CLEANING_CLOTH, poisoned[tier]);
      assert.deepEqual(held(it), names([I.VIAL, clean, I.CLEANING_CLOTH]));
    }
  }
});

test("a dragon dagger (cr) has the dagger's special attack, clean and poisoned", (t) => {
  for (const id of [I.DRAGON_DAGGER_CR_, 28021, 28023, 28025]) {
    const it = World.player(t, TOWN);
    it.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
    core.CombatSpecial.assign(it);
    assert.equal(it.getCombatSpecial()?.getId(), "dragon_dagger", nameOf(id));
  }
});

test("a player who kills the owner gets the fang; the phalanx, the ward and its kit go to the victim's grave", (t) => {
  for (const [tile, worn] of [[WILDERNESS, false], [DEEP_WILDERNESS, true]]) {
    const death = die(t, tile, [I.OSMUMTENS_FANG_OR_, I.ELIDINIS_WARD_OR_], { worn });
    assert.deepEqual([death.held, death.grave], [[], names([I.CURSED_PHALANX, I.ELIDINIS_WARD_F_, I.MENAPHITE_ORNAMENT_KIT])]);
    assert.deepEqual([death.worn, death.loot, death.coins], [[], names([I.OSMUMTENS_FANG]), 0]);
  }
});

test("the assembler and its max cape break and give one kit, and repairing and dismantling them gives no other", (t) => {
  const { lookup } = require("../plugins/items/brokenitems/Common.BrokenItems");
  for (const [made, broken, plain] of [
    [I.MASORI_ASSEMBLER, I.AVAS_ASSEMBLER_BROKEN_, I.AVAS_ASSEMBLER],
    [I.MASORI_ASSEMBLER_MAX_CAPE, I.ASSEMBLER_MAX_CAPE_BROKEN_, I.ASSEMBLER_MAX_CAPE],
  ]) {
    for (const [tile, worn] of [[WILDERNESS, true], [DEEP_WILDERNESS, false]]) {
      const death = die(t, tile, [made], { worn });
      assert.deepEqual([death.held, death.grave, death.worn, death.loot, death.coins],
        [names([broken]), names([I.MASORI_CRAFTING_KIT]), [], [], 240_000]);
    }
    assert.equal(lookup(broken).form.repairsTo, plain, "Perdu gives the plain one");
  }
});

test("locked Void loses its kit to the killer and stays locked: broken, or mangled above level 20", (t) => {
  const low = die(t, WILDERNESS, [I.VOID_KNIGHT_TOP_L_OR_]);
  assert.deepEqual([low.held, low.loot, low.coins], [names([33476]), names([I.SHATTERED_RELICS_VOID_ORNAMENT_KIT]), 180_000]);
  const deep = die(t, DEEP_WILDERNESS, [I.VOID_KNIGHT_TOP_L_OR_]);
  assert.deepEqual([deep.held, deep.loot, deep.coins], [names([33478]), names([I.SHATTERED_RELICS_VOID_ORNAMENT_KIT]), 500_000]);
});

test("a death to nobody, or of a preset copy, takes nothing apart", (t) => {
  const items = [I.OSMUMTENS_FANG_OR_, I.ELIDINIS_WARD_OR_, I.MASORI_ASSEMBLER];
  const alone = die(t, WILDERNESS, items, NOBODY);
  assert.deepEqual([...alone.held, ...alone.grave].sort(), names(items));
  const preset = die(t, WILDERNESS, items, { meta: { [core.Item.PRESET_META]: true, [core.Item.UNTRADEABLE_META]: true } });
  assert.deepEqual([...preset.held, ...preset.loot].filter((name) => names([I.CURSED_PHALANX, I.MENAPHITE_ORNAMENT_KIT, I.MASORI_CRAFTING_KIT, I.OSMUMTENS_FANG]).includes(name)), []);
});

test("the Items Kept on Death screen marks them as the death treats them", async (t) => {
  const [fang, ward, assembler, dagger] = [I.OSMUMTENS_FANG_OR_, I.ELIDINIS_WARD_OR_, I.MASORI_ASSEMBLER, I.DRAGON_DAGGER_P_CR_];
  const marks = (kept) => ({ [nameOf(fang)]: kept[0], [nameOf(ward)]: kept[1], [nameOf(assembler)]: kept[2], [nameOf(dagger)]: kept[3] });
  assert.deepEqual(await screen(t, [fang, ward, assembler, dagger]), marks(["lost", "grave", "kept", "lost"]));
  assert.deepEqual(await screen(t, [fang, ward, assembler, dagger], { playerKill: false, wilderness: false }), marks(["grave", "grave", "grave", "kept"]));
});

test("a raid gives no second Masori kit to a player with the assembler (Wiki: Masori crafting kit)", (t) => {
  const Loot = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
  for (const [id, expected] of [[I.AVAS_ASSEMBLER, true], [I.MASORI_CRAFTING_KIT, false], [I.MASORI_ASSEMBLER, false], [I.MASORI_ASSEMBLER_BROKEN_, false]]) {
    const it = player(t, TOWN, id);
    Loot.rollRaidLoot({ players: [it], raidLevel: 350, totalDeaths: 0, lootPoints: () => 0, pathLevels: [0, 0, 0, 0], settings: { isActive: () => false } });
    assert.equal(Loot.lootOf(it).some((entry) => entry.id === I.MASORI_CRAFTING_KIT), expected, nameOf(id));
  }
});