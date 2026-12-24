// Run after `yarn build`: node --test tests/death-screen-risk-value.test.cjs
// The guide risk value of untradeables on the Items Kept on Death screen (docs/items-kept-on-death.md, "Guide risk
// value"), against what a real death to another player then takes: an ornamented, recoloured, charged or used item counts
// as what it is made of, and never as less than what the killer and the grave get.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const TOWN = [3222, 3230];
const WILDERNESS = [3160, 3544]; // level 4
const COSMETIC_PROTECTION_OFF = 10987;
// The screen's toggles.
const PROTECT_ITEM = 0;
const PLAYER_KILL = 2;

let core, I, Fees;
let api;
before(async () => {
  ({ core, api } = await World.start([TOWN, WILDERNESS]));
  I = core.ItemIdentifiers;
  Fees = require("../plugins/world/gravestones/Fees.Gravestones");
});
after(() => World.stop());

const nameOf = (id) => `${core.CacheDefinitions.getItem(id).name}#${id}`;
const definitionOf = (id) => core.ItemDefinition.forId(id);
const price = (id) => core.PlayerDeathTask.keepValue(new core.Item(id, 1));
/** What the real plugins answer other plugins: the event the screen asks. */
const asked = (itemId) => {
  const query = { itemId, worth: 0 };
  api.emitCustomEvent("gravestones:risk-worth", query);
  return query.worth;
};
const sum = (values) => values.reduce((total, value) => total + value, 0);

/** The guide risk value the screen shows, opened as a click does; `toggles` are the ones pressed then (0 is Protect Item). */
async function risk(it, toggles = []) {
  let shown = null;
  const sender = it.getPacketSender();
  const { sendString } = sender;
  sender.sendString = function (text) {
    shown = /risk value:.*>([\d,]+)</.exec(text)?.[1] ?? shown;
    return sendString.apply(this, arguments);
  };
  await World.click(it, 387, 5, -1);
  World.tick();
  for (const childIndex of toggles) {
    await World.send(it, { type: "dialogue_continue", widgetId: (4 << 16) | 12, childIndex });
    World.tick();
  }
  sender.sendString = sendString;
  sender.sendInterfaceRemoval();
  return Number(shown.replace(/,/g, ""));
}

/**
 * A skulled player carries `ids` (or `[id, amount]`), looks at the screen, and dies: to another player in the Wilderness, or to nobody in
 * town with cosmetics unprotected. The risk shown, and the ids the killer and the grave get.
 */
async function lose(t, ids, { playerKill = true } = {}) {
  const tile = playerKill ? WILDERNESS : TOWN;
  const it = World.player(t, tile);
  const sender = it.getPacketSender();
  const getVarbit = sender.getVarbit.bind(sender);
  sender.getVarbit = (id) => (id === COSMETIC_PROTECTION_OFF && !playerKill ? 1 : getVarbit(id));
  ids.forEach((id, slot) => it.getInventory().setItem(slot, new core.Item(...[id, 1].flat().slice(0, 2))));
  core.CombatFactory.skull(it, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const shown = await risk(it, playerKill ? [PLAYER_KILL] : []);
  const killer = playerKill ? World.player(t, tile) : null;
  const loot = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    if (owner === killer && item.getId() !== I.BONES) loot.push(item.getId());
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  if (killer) it.getCombat().addDamage(killer, 99);
  it.setHitpoints(0);
  it.appendDeath();
  World.tick(8);
  mock.mock.restore();
  return { shown, loot, grave: (it.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id) };
}

test("an item lost whole counts as what it is made of, for a player's kill and for a grave", async (t) => {
  for (const [id, parts, loot] of [
    [I.AMULET_OF_TORTURE_OR_, [I.AMULET_OF_TORTURE, I.TORTURE_ORNAMENT_KIT]],
    [I.VOLCANIC_ABYSSAL_WHIP, [I.ABYSSAL_WHIP, I.VOLCANIC_WHIP_MIX], [I.ABYSSAL_WHIP]], // the mix is lost
    [I.SLAYER_HELMET_I_, [I.BLACK_MASK, I.EARMUFFS, I.FACEMASK, I.NOSE_PEG, I.SPINY_HELMET], [I.BLACK_MASK]],
    [I.SCYTHE_OF_VITUR, [I.SCYTHE_OF_VITUR_UNCHARGED_], []], // whole, to the grave
    [I.DHAROKS_HELM_100, [I.DHAROKS_HELM_0], [I.DHAROKS_HELM_0]],
    [I.WEBWEAVER_BOW, [I.WEBWEAVER_BOW_U_], [I.WEBWEAVER_BOW_U_]],
  ]) {
    const worth = Math.max(Fees.feeValue(id), sum(parts.map(price)));
    assert.ok(worth > price(id), `${nameOf(id)} is worth more than its alchemy value`);
    const killed = await lose(t, [id]);
    assert.equal(killed.shown, worth, `${nameOf(id)}, killed by a player`);
    assert.deepEqual(killed.loot.sort(), (loot ?? parts).toSorted(), nameOf(id));
    const died = await lose(t, [id], { playerKill: false });
    assert.equal(died.shown, worth, `${nameOf(id)}, killed by a monster`);
    assert.deepEqual([died.loot, died.grave], [[], [id]], nameOf(id));
  }
});

test("an ornamented charged weapon counts as its uncharged one and its kit", async (t) => {
  const { shown } = await lose(t, [I.HOLY_SCYTHE_OF_VITUR]);
  assert.equal(shown, price(I.SCYTHE_OF_VITUR_UNCHARGED_) + Fees.riskWorth(I.HOLY_ORNAMENT_KIT));
  assert.equal(Fees.riskWorth(I.TANZANITE_HELM), price(I.SERPENTINE_HELM_UNCHARGED_), "a recoloured helm, without its mutagen");
});

test("an ornamented item without a recipe counts as its plain item and kit, and a stack at its own value", async (t) => {
  const claws = price(I.DRAGON_CLAWS) + Fees.riskWorth(I.DRAGON_CLAWS_ORNAMENT_KIT);
  assert.equal((await lose(t, [I.DRAGON_CLAWS_OR_], { playerKill: false })).shown, claws);
  // Its recipe comes before the broken piece a used Barrows one counts as.
  const skirt = price(I.AHRIMS_ROBESKIRT) + Fees.riskWorth(I.ECHO_AHRIMS_ORNAMENT_KIT);
  assert.equal((await lose(t, [I.ECHO_AHRIMS_ROBESKIRT], { playerKill: false })).shown, skirt);
  // The recipe data has the 15 arrowheads and headless arrows of one action, which makes 15 arrows, not one.
  const arrows = 1000 * definitionOf(I.BROAD_ARROWS_2).getValue();
  assert.equal((await lose(t, [[I.BROAD_ARROWS_2, 1000]], { playerKill: false })).shown, arrows);
});

test("the risk value has the prices the recordings show for untradeables", async (t) => {
  // rsprox 435: turning Protect Item on, which keeps them, takes 74,400 off for Barrows gloves; 637: 99,000 for a max cape.
  // 1463: an infernal max cape counts at its 225,000 repair, with the player's kill off as well as on.
  for (const [id, recorded] of [[I.BARROWS_GLOVES, 74_400], [I.MAX_CAPE, 99_000], [I.INFERNAL_MAX_CAPE_2, 225_000]]) {
    assert.equal((await lose(t, [id], { playerKill: false })).shown, recorded, nameOf(id));
  }
  assert.equal((await lose(t, [I.INFERNAL_MAX_CAPE_2])).shown, 225_000);
  // Untradeable with a guide price of its own: that stays, over a cache value of 1.
  assert.equal((await lose(t, [I.BLOOD_MONEY], { playerKill: false })).shown, price(I.BLOOD_MONEY));
  assert.ok(price(I.BLOOD_MONEY) > definitionOf(I.BLOOD_MONEY).getValue());
});

test("Protect Item takes a recorded 74,400 off for Barrows gloves, and other plugins get the screen's numbers", async (t) => {
  // rsprox_transcripts/232/00435.txt, revision 232, world 367: 269,354 at t407, 194,954 at t413 with Protect Item on, which
  // keeps the gloves as the fourth item, after Osmumten's fang, an Avernic defender and a max cape.
  const it = World.player(t, TOWN);
  const kept = [I.ABYSSAL_WHIP, I.DRAGON_BOOTS, I.BERSERKER_RING];
  [...kept, I.BARROWS_GLOVES, I.BLACK_DHIDE_BODY].forEach((id, slot) => it.getInventory().setItem(slot, new core.Item(id, 1)));
  assert.equal(await risk(it), 74_400 + price(I.BLACK_DHIDE_BODY));
  assert.equal(await risk(it, [PROTECT_ITEM]), price(I.BLACK_DHIDE_BODY));

  for (const id of [I.BARROWS_GLOVES, I.BLOOD_MONEY, I.AMULET_OF_TORTURE_OR_, I.SCYTHE_OF_VITUR, I.INFERNAL_MAX_CAPE_2, I.BROAD_ARROWS_2]) {
    assert.equal(asked(id), (await lose(t, [id], { playerKill: false })).shown, nameOf(id));
  }
  // The fees have their own values.
  assert.deepEqual([I.BARROWS_GLOVES, I.SCYTHE_OF_VITUR].map(Fees.feeValue), [100_000, 4_000_000]);
});

test("a listed charged or restyled item counts at its tradeable form, not at its recipe", () => {
  const { forms } = require("../plugins/world/data/guide-risk-values.json");
  for (const [name, form] of Object.entries(forms)) {
    assert.deepEqual([I[name], I[form]].map((id) => definitionOf(id).isTradeable()), [false, true], name);
    assert.equal(Fees.riskWorth(I[name]), Math.max(definitionOf(I[name]).getValue(), price(I[form])), name);
  }
});

test("every item that can be uncharged or emptied counts at least as its tradeable form of the same name", () => {
  // Copies a minigame or a beta lends share the name; none is lost in a death.
  const EMPTY = /^uncharged | \((?:uncharged|u|au|empty|inactive)\)$/i;
  const plain = (name) => name.replace(/^uncharged /i, "").replace(/ \((?:au)\)$/i, " (a)").replace(EMPTY, "").toLowerCase();
  const empties = new Map();
  const charged = [];
  for (const [id, definition] of core.ItemDefinition.definitions) {
    const cache = core.CacheDefinitions.getItem(id);
    if (!cache?.name || definition.isNoted()) continue;
    const options = (cache.inventoryActions ?? []).filter(Boolean).join("/");
    const emptied = /\b(?:uncharge|unload|pages)\b/i.test(options) || /^(?:wield|wear)\/.*\bempty\b/i.test(options);
    if (definition.isTradeable()) {
      if (EMPTY.test(cache.name) || !empties.has(plain(cache.name))) empties.set(plain(cache.name), id);
    } else if (emptied) charged.push([id, cache.name.toLowerCase()]);
  }
  const checked = charged.filter(([id, name]) => empties.has(name) && definitionOf(id).getValue() > 100);
  assert.ok(checked.length >= 35, `${checked.length} charged items`);
  const low = checked.filter(([id, name]) => Fees.riskWorth(id) < price(empties.get(name)));
  assert.deepEqual(low.map(([id]) => nameOf(id)), []);
});
