// Run after `yarn build`: node --test tests/bank-configure-charges.test.cjs
// Configure-Charges on banked items (docs/bank-configure-charges.md): every charged item, through the bank's own clicks.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const Arclight = require('../plugins/items/Arclight.plugin');
const CrystalHalberd = require('../plugins/items/CrystalHalberd.plugin');

const CONFIGURE_CHARGES_OP = 9;
const GROUP_PARAM = 2257;
let core, api, I, Bank;

before(async () => {
  ({ core, api } = await World.start([[3185, 3436]]));
  I = core.ItemIdentifiers;
  Bank = core.Bank;
});
after(() => World.stop());

const RUNES = { DEATH_RUNE: 1, CHAOS_RUNE: 1, FIRE_RUNE: 5 };
const crystalCharges = (key) => ({ max: 20000, step: 100, cost: { CRYSTAL_SHARD: 1 }, meta: (n) => ({ [key]: { charges: n } }) });
const ether = (key) => ({ max: 16000, cost: { REVENANT_ETHER: 1 }, meta: (n) => ({ [key]: n }) });
const scales = (max, key) => ({ max, cost: { ZULRAHS_SCALES: 1 }, meta: (n) => ({ [key]: n }) });
const trident = (max, own) => ({ max, cost: { ...RUNES, ...own }, meta: (n) => ({ 'trident-charges': n }) });
const quiver = { max: 20000, cost: { SUNFIRE_SPLINTERS: 1 }, meta: (n) => ({ 'dizanas-quiver:charges': n }) };
const celestial = { max: 10000, cost: { STARDUST: 1 }, meta: (n) => ({ 'celestial-ring:charges': n }) };
const suffering = { max: 100000, step: 40, cost: { RING_OF_RECOIL: 1 }, meta: (n) => ({ 'ring-of-suffering:charges': n }) };
/** Item -> its most charges, what `step` of them cost (Wiki: Configure-Charges), and the metadata that holds them. */
const ITEMS = {
  TRIDENT_OF_THE_SEAS: trident(2500, { COINS: 10 }),
  TRIDENT_OF_THE_SEAS_O_: trident(2500, { COINS: 10 }),
  TRIDENT_OF_THE_SEAS_E_: trident(20000, { COINS: 10 }),
  TRIDENT_OF_THE_SEAS_E_O_: trident(20000, { COINS: 10 }),
  TRIDENT_OF_THE_SWAMP: trident(2500, { ZULRAHS_SCALES: 1 }),
  TRIDENT_OF_THE_SWAMP_O_: trident(2500, { ZULRAHS_SCALES: 1 }),
  TRIDENT_OF_THE_SWAMP_E_: trident(20000, { ZULRAHS_SCALES: 1 }),
  TRIDENT_OF_THE_SWAMP_E_O_: trident(20000, { ZULRAHS_SCALES: 1 }),
  TOXIC_BLOWPIPE: { ...scales(16383), meta: (n) => ({ 'toxic-blowpipe': { scales: n, dartId: -1, dartAmount: 0 } }) },
  BLAZING_BLOWPIPE: { ...scales(16383), meta: (n) => ({ 'toxic-blowpipe': { scales: n, dartId: -1, dartAmount: 0 } }) },
  SERPENTINE_HELM: scales(11000, 'serpentine-helm'),
  TANZANITE_HELM: scales(11000, 'serpentine-helm'),
  MAGMA_HELM: scales(11000, 'serpentine-helm'),
  TOXIC_STAFF_OF_THE_DEAD: scales(11000, 'toxic-staff-charges'),
  BOW_OF_FAERDHINEN: { ...crystalCharges('bow-of-faerdhinen:charges'), meta: (n) => ({ 'bow-of-faerdhinen:charges': { charges: n, used: 5 } }) },
  BLADE_OF_SAELDOR: { ...crystalCharges('blade-of-saeldor:charges'), meta: (n) => ({ 'blade-of-saeldor:charges': { charges: n, used: 5 } }) },
  CRYSTAL_HELM: crystalCharges('crystal-armour'),
  CRYSTAL_BODY: crystalCharges('crystal-armour'),
  CRYSTAL_LEGS: crystalCharges('crystal-armour'),
  CRYSTAL_AXE: crystalCharges('crystal-axe'),
  CRYSTAL_FELLING_AXE: crystalCharges('crystal-axe'),
  CRYSTAL_PICKAXE: crystalCharges('crystal-pickaxe'),
  CRYSTAL_HARPOON: crystalCharges('crystal-harpoon'),
  CRYSTAL_BOW: crystalCharges('crystal-bow'),
  CRYSTAL_SHIELD: crystalCharges('crystal-shield'),
  CRYSTAL_HALBERD: crystalCharges('crystal-halberd'),
  ARCLIGHT: { max: 10000, step: 1000, cost: { ANCIENT_SHARD: 3 }, meta: (n) => ({ arclight: { charges: n, infusion: 7 } }) },
  CIRCLET_OF_WATER: { max: 500000, cost: { WATER_RUNE: 5 }, meta: (n) => ({ 'circlet-of-water:charges': n }) },
  CELESTIAL_RING: celestial,
  CELESTIAL_SIGNET: celestial,
  VIGGORAS_CHAINMACE: ether('revenant-weapon:charges'),
  CRAWS_BOW: ether('revenant-weapon:charges'),
  URSINE_CHAINMACE: ether('revenant-weapon:charges'),
  WEBWEAVER_BOW: ether('webweaver-bow:charges'),
  THAMMARONS_SCEPTRE: ether('accursed-sceptre-charges'),
  THAMMARONS_SCEPTRE_A_: ether('accursed-sceptre-charges'),
  ACCURSED_SCEPTRE: ether('accursed-sceptre-charges'),
  ACCURSED_SCEPTRE_A_: ether('accursed-sceptre-charges'),
  SANGUINESTI_STAFF: { max: 20000, cost: { BLOOD_RUNE: 2 }, meta: (n) => ({ 'sanguinesti-staff-charges': n }) },
  HOLY_SANGUINESTI_STAFF: { max: 20000, cost: { BLOOD_RUNE: 2 }, meta: (n) => ({ 'sanguinesti-staff-charges': n }) },
  TUMEKENS_SHADOW: { max: 20000, cost: { SOUL_RUNE: 2, CHAOS_RUNE: 5 }, meta: (n) => ({ 'tumekens-shadow-charges': n }) },
  WARPED_SCEPTRE: { max: 20000, cost: { CHAOS_RUNE: 2, EARTH_RUNE: 5 }, meta: (n) => ({ 'warped-sceptre': n }) },
  EYE_OF_AYAK: { max: 50000, cost: { DEATH_RUNE: 2, CHAOS_RUNE: 1 }, meta: (n) => ({ 'eye-of-ayak-charges': n }) },
  RING_OF_SUFFERING_R_: suffering,
  RING_OF_SUFFERING_RI_: suffering,
  RING_OF_SHADOWS: { max: 1000, cost: { SOUL_RUNE: 1, BLOOD_RUNE: 1, DEATH_RUNE: 1, LAW_RUNE: 1 }, meta: (n) => ({ 'ring-of-shadows:charges': n }) },
  TONALZTICS_OF_RALOS: { max: 20000, cost: { SUNFIRE_SPLINTERS: 1 }, meta: (n) => ({ 'tonalztics-of-ralos:charges': n }) },
  DIZANAS_QUIVER: quiver,
  DIZANAS_QUIVER_L_: quiver,
  ECHO_BOOTS: { max: 60000, step: 6000, cost: { ECHO_CRYSTAL: 1 }, meta: (n) => ({ 'echo-boots:charges': n }) },
  AMULET_OF_BLOOD_FURY: { max: 30000, step: 10000, cost: { BLOOD_SHARD: 1 }, meta: (n) => ({ 'blood-fury': { charges: n } }) },
  GIANTSOUL_AMULET: { max: 16000, cost: { BIG_BONES: 1, LAW_RUNE: 1 }, meta: (n) => ({ 'giantsoul-amulet:charges': n }) },
  PENDANT_OF_ATES: { max: 1000, cost: { FROZEN_TEAR: 1 }, meta: (n) => ({ 'pendant-of-ates:charges': n }) },
  SAILORS_AMULET: { max: 10000, step: 10, cost: { LAW_RUNE: 1, WATER_RUNE: 10 }, meta: (n) => ({ 'sailors-amulet:charges': n }) },
  XERICS_TALISMAN: { max: 1000, cost: { LIZARDMAN_FANG: 1 }, meta: (n) => ({ 'xerics-talisman:charges': n }) },
  BRACELET_OF_ETHEREUM: { max: 16000, cost: { REVENANT_ETHER: 1 }, meta: (n) => ({ charges: n }) },
  COWBELL_AMULET_2: { max: 1000, cost: { AIR_RUNE: 1 }, meta: (n) => ({ 'cowbell-amulet:charges': n }) },
};

/** A player at an open bank with this item in it, and these materials on the bank's second tab. */
function banker(t, itemId, meta, materials = {}) {
  const player = World.player(t, [3185, 3436]);
  const item = new core.Item(itemId, 1);
  for (const [key, value] of Object.entries(meta)) item.setMetaValue(key, value);
  player.getBank(0).add(item, false);
  for (const [name, amount] of Object.entries(materials)) player.getBank(1).add(new core.Item(I[name], amount), false);
  player.prompts = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, 'sendEnterAmountPrompt', (text) => { player.prompts.push(text); return sender; });
  player.getBank(0).open();
  player.messages.length = 0;
  return player;
}

const banked = (player, name) => [0, 1, 2].reduce((total, tab) => total + player.getBank(tab).getAmount(I[name]), 0);
const held = (player, itemId) => player.getInventory().getItems().find((item) => item?.getId() === itemId);

/** Clicks an option of a banked item, and answers the prompt if there is an amount to give. */
async function bankOp(player, itemId, op, amount = null) {
  const slot = Bank.layout(player).findIndex((entry) => entry?.item?.getId() === itemId);
  assert.ok(slot >= 0, `${itemId} is in the bank`);
  await World.click(player, Bank.MAIN_INTERFACE_ID, Bank.ITEMS_CHILD, slot, { op, itemId });
  World.tick();
  if (amount != null) player.getEnteredAmountAction().execute(amount);
}

const times = (cost, lots) => Object.fromEntries(Object.entries(cost).map(([name, each]) => [name, each * lots]));

test('every charged item is topped up on withdrawal, for what the Wiki says its charges cost', async (t) => {
  const chemistry = core.CacheDefinitions.getObjId('amulet_of_chemistry_imbued_charged');
  const items = [...Object.entries(ITEMS).map(([name, about]) => [name, I[name], about]),
    ['alchemist\'s amulet', chemistry, { max: 5000, step: 10, cost: { AMULET_OF_CHEMISTRY: 1 }, meta: (n) => ({ 'alchemists-amulet:charges': n }) }]];
  for (const [name, itemId, { max, step = 1, cost, meta }] of items) {
    const player = banker(t, itemId, meta(step), times(cost, 3));
    await bankOp(player, itemId, CONFIGURE_CHARGES_OP, step * 3);
    assert.deepEqual(player.prompts,
      [`How many charges would you like the item to have on withdrawal? (0 - ${max.toLocaleString('en-US')})`], name);
    assert.equal(held(player, itemId), undefined, `${name}: it stays in the bank`);
    await bankOp(player, itemId, 1);
    const item = held(player, itemId);
    assert.ok(item, `${name} is withdrawn`);
    for (const [key, value] of Object.entries(meta(step * 3))) assert.deepEqual(item.getMetaValue(key), value, name);
    for (const [material, each] of Object.entries(cost)) assert.equal(banked(player, material), each, `${name}: ${material} left`);
    assert.deepEqual(player.messages, [], name);
  }
});

test('only the Horn of plenty, which nothing here charges, and the Fractured Archive\'s items leave the option without an answer', (t) => {
  const unanswered = [];
  const player = World.player(t, [3185, 3436]);
  for (const id of Object.values(I)) {
    const params = core.CacheDefinitions.getItem(id)?.params;
    if ((params?.get?.(GROUP_PARAM) ?? params?.[GROUP_PARAM]) === undefined) continue;
    const event = { player, item: new core.Item(id, 1), tab: 0, slot: 0, op: CONFIGURE_CHARGES_OP, handled: false };
    api.emitCustomEvent(Bank.ITEM_OP_EVENT, event);
    if (!event.handled) unanswered.push(id);
  }
  assert.deepEqual([...new Set(unanswered)].sort((a, b) => a - b), [
    I.HORN_OF_PLENTY, I.OBLIGATOR, I.ARCHIVISTS_FOLIO, I.ZORYAS_TOME,
  ]);
});

test('the items of a group share one amount, whichever plugin charges them', async (t) => {
  for (const [asked, others, material, step] of [
    ['CRAWS_BOW', ['WEBWEAVER_BOW', 'ACCURSED_SCEPTRE', 'URSINE_CHAINMACE'], 'REVENANT_ETHER', 1],
    ['CRYSTAL_PICKAXE', ['CRYSTAL_AXE', 'CRYSTAL_HARPOON'], 'CRYSTAL_SHARD', 100],
    ['CRYSTAL_HALBERD', ['CRYSTAL_BOW', 'CRYSTAL_SHIELD'], 'CRYSTAL_SHARD', 100],
  ]) {
    const player = banker(t, I[asked], ITEMS[asked].meta(step), { [material]: 100 });
    for (const other of others) {
      const item = new core.Item(I[other], 1);
      for (const [key, value] of Object.entries(ITEMS[other].meta(step))) item.setMetaValue(key, value);
      player.getBank(0).add(item, false);
    }
    await bankOp(player, I[asked], CONFIGURE_CHARGES_OP, step * 11);
    assert.equal(player.prompts.length, 1, 'asked once');
    for (const other of others) {
      await bankOp(player, I[other], 1);
      for (const [key, value] of Object.entries(ITEMS[other].meta(step * 11))) assert.deepEqual(held(player, I[other]).getMetaValue(key), value, other);
    }
    assert.equal(banked(player, material), 100 - 10 * others.length);
  }
});

test('a corrupted crystal weapon counts no charges, so the bank gives it none', async (t) => {
  for (const [charged, corrupted, key] of [
    ['BOW_OF_FAERDHINEN', 'BOW_OF_FAERDHINEN_C_', 'bow-of-faerdhinen:charges'],
    ['BLADE_OF_SAELDOR', 'BLADE_OF_SAELDOR_C_', 'blade-of-saeldor:charges'],
  ]) {
    const player = banker(t, I[charged], ITEMS[charged].meta(100), { CRYSTAL_SHARD: 100 });
    player.getBank(0).add(new core.Item(I[corrupted], 1), false);
    await bankOp(player, I[charged], CONFIGURE_CHARGES_OP, 1000);
    await bankOp(player, I[corrupted], 1);
    assert.equal(held(player, I[corrupted]).getMetaValue(key), undefined, corrupted);
    assert.equal(banked(player, 'CRYSTAL_SHARD'), 100, `${corrupted}: no shard is taken`);
    await bankOp(player, I[charged], 1);
    assert.equal(held(player, I[charged]).getMetaValue(key).charges, 1000, charged);
    assert.equal(banked(player, 'CRYSTAL_SHARD'), 91);
  }
});

test('a lot of materials is used whole, and the last one fills the item up', async (t) => {
  const charges = (player) => held(player, I.CRYSTAL_HALBERD).getMetaValue('crystal-halberd').charges;
  const past = banker(t, I.CRYSTAL_HALBERD, ITEMS.CRYSTAL_HALBERD.meta(10050), { CRYSTAL_SHARD: 200 });
  await bankOp(past, I.CRYSTAL_HALBERD, CONFIGURE_CHARGES_OP, 15000);
  await bankOp(past, I.CRYSTAL_HALBERD, 1);
  assert.equal(charges(past), 15050);
  assert.equal(banked(past, 'CRYSTAL_SHARD'), 150);
  const full = banker(t, I.CRYSTAL_HALBERD, ITEMS.CRYSTAL_HALBERD.meta(10050), { CRYSTAL_SHARD: 200 });
  await bankOp(full, I.CRYSTAL_HALBERD, CONFIGURE_CHARGES_OP, 99999);
  await bankOp(full, I.CRYSTAL_HALBERD, 1);
  assert.equal(charges(full), 20000);
  assert.equal(banked(full, 'CRYSTAL_SHARD'), 100);
  assert.deepEqual(full.messages, []);
});

test('an Arclight takes the fewest ancient shards that reach the amount: 333 charges each, 1,000 for three', async (t) => {
  for (const [from, target, shards, charges, left] of [
    [1000, 1333, 1, 1333, 0], [1000, 1333, 3, 1333, 2], [1000, 1334, 3, 1666, 1], [1000, 1666, 9, 1666, 7], [1000, 1667, 9, 2000, 6],
    [1000, 2000, 9, 2000, 6], [1000, 2001, 9, 2333, 5], [1000, 10000, 40, 10000, 13], [9999, 10000, 3, 10000, 2],
    [1000, 2000, 1, 1333, 0], [1000, 2000, 2, 1666, 0], [1000, 10000, 5, 2666, 0], [1000, 1333, 0, 1000, 0],
  ]) {
    const about = `${from} up to ${target} with ${shards}`;
    const player = banker(t, I.ARCLIGHT, ITEMS.ARCLIGHT.meta(from), shards ? { ANCIENT_SHARD: shards } : {});
    await bankOp(player, I.ARCLIGHT, CONFIGURE_CHARGES_OP, target);
    await bankOp(player, I.ARCLIGHT, 1);
    assert.deepEqual(held(player, I.ARCLIGHT).getMetaValue('arclight'), { charges, infusion: 7 }, about);
    assert.equal(banked(player, 'ANCIENT_SHARD'), left, about);
    assert.deepEqual(player.messages, charges >= target ? []
      : [`<col=ff3045>You did not have enough resources to charge your Arclight up to ${target}.`], about);
  }
});

test('an Arclight costs as many shards by hand as at the bank', async (t) => {
  for (const from of [1, 999, 1000, 8999, 9000, 9001, 9333, 9334, 9666, 9667, 9999]) {
    for (let shards = 1; shards <= 7; shards++) {
      const meta = { arclight: { charges: from, infusion: 7 } };
      const byHand = World.player(t, [3185, 3436]);
      const sword = new core.Item(I.ARCLIGHT, 1).setMetaValue('arclight', meta.arclight), shard = new core.Item(I.ANCIENT_SHARD, shards);
      byHand.getInventory().add(shard, false);
      Arclight._test.charge({ player: byHand, usedItem: shard, usedWithItem: sword, usedItemId: I.ANCIENT_SHARD, usedWithItemId: I.ARCLIGHT });
      const atBank = banker(t, I.ARCLIGHT, meta, { ANCIENT_SHARD: shards });
      atBank.setAttribute('bank-charges:arclight', 10000);
      await bankOp(atBank, I.ARCLIGHT, 1);
      assert.deepEqual([Arclight.state(sword), byHand.getInventory().getAmount(I.ANCIENT_SHARD)],
        [Arclight.state(held(atBank, I.ARCLIGHT)), banked(atBank, 'ANCIENT_SHARD')], `${from} with ${shards}`);
    }
  }
});

test('a sung crystal halberd has the option once a charge is used', async (t) => {
  const sung = new core.Item(I.CRYSTAL_HALBERD_3, 1);
  const topUp = async (halberd) => {
    const player = banker(t, halberd.getId(), { 'crystal-halberd': halberd.getMetaValue('crystal-halberd') }, { CRYSTAL_SHARD: 50 });
    await bankOp(player, halberd.getId(), CONFIGURE_CHARGES_OP);
    player.setAttribute('bank-charges:crystal-bow-halberd-shield', 5000);
    await bankOp(player, halberd.getId(), 1);
    return [player.prompts.length, CrystalHalberd.charges(held(player, halberd.getId())), banked(player, 'CRYSTAL_SHARD')];
  };
  assert.deepEqual(await topUp(sung), [0, 2500, 50], 'the cache gives a new one no option');
  CrystalHalberd.useCharge(World.player(t, [3185, 3436]), sung);
  assert.deepEqual(await topUp(sung), [1, 5099, 24]);
});

test('the three items that take no part of a lot by hand take none from the bank either', async (t) => {
  for (const [name, itemId, key, max, step, material] of [
    ['ring of suffering', I.RING_OF_SUFFERING_R_, 'ring-of-suffering:charges', 100000, 40, 'RING_OF_RECOIL'],
    ['sailors\' amulet', I.SAILORS_AMULET, 'sailors-amulet:charges', 10000, 10, 'LAW_RUNE'],
    ['alchemist\'s amulet', core.CacheDefinitions.getObjId('amulet_of_chemistry_imbued_charged'), 'alchemists-amulet:charges', 5000, 10, 'AMULET_OF_CHEMISTRY'],
  ]) {
    const missing = async (room) => {
      const player = banker(t, itemId, { [key]: max - room }, { [material]: 5, WATER_RUNE: 100 });
      await bankOp(player, itemId, CONFIGURE_CHARGES_OP, max);
      await bankOp(player, itemId, 1);
      assert.deepEqual(player.messages, [], name);
      return [max - held(player, itemId).getMetaValue(key), 5 - banked(player, material)];
    };
    assert.deepEqual(await missing(step - 1), [step - 1, 0], name);
    assert.deepEqual(await missing(step + 1), [1, 1], name);
  }
});

test('short of any one material, it charges what the bank pays for and says so', async (t) => {
  const player = banker(t, I.TRIDENT_OF_THE_SEAS, { 'trident-charges': 5 }, { DEATH_RUNE: 500, CHAOS_RUNE: 500, FIRE_RUNE: 203, COINS: 9000 });
  await bankOp(player, I.TRIDENT_OF_THE_SEAS, CONFIGURE_CHARGES_OP, 2500);
  await bankOp(player, I.TRIDENT_OF_THE_SEAS, 1);
  assert.equal(held(player, I.TRIDENT_OF_THE_SEAS).getMetaValue('trident-charges'), 45);
  assert.deepEqual(['DEATH_RUNE', 'CHAOS_RUNE', 'FIRE_RUNE', 'COINS'].map((name) => banked(player, name)), [460, 460, 3, 8600]);
  assert.deepEqual(player.messages, ['<col=ff3045>You did not have enough resources to charge your Trident of the Seas up to 2500.']);
});

test('0, a fuller item, an unanswered prompt and preset copies change nothing', async (t) => {
  const withdraw = async (about) => {
    const player = banker(t, I.TOXIC_STAFF_OF_THE_DEAD, { 'toxic-staff-charges': about.charges ?? 100 }, about.presetScales ? {} : { ZULRAHS_SCALES: 1000 });
    if (about.presetScales) player.getBank(1).add(new core.Item(I.ZULRAHS_SCALES, 1000).setMetaValue(core.Item.PRESET_META, true), false);
    if (about.presetStaff) player.getBank(0).getItems().find((item) => item?.getId() === I.TOXIC_STAFF_OF_THE_DEAD).setMetaValue(core.Item.PRESET_META, true);
    await bankOp(player, I.TOXIC_STAFF_OF_THE_DEAD, CONFIGURE_CHARGES_OP);
    const answer = player.getEnteredAmountAction();
    if (about.closed) player.getPacketSender().sendInterfaceRemoval();
    answer.execute(about.amount);
    if (about.closed) player.getBank(0).open();
    await bankOp(player, I.TOXIC_STAFF_OF_THE_DEAD, 1);
    return [held(player, I.TOXIC_STAFF_OF_THE_DEAD).getMetaValue('toxic-staff-charges'), banked(player, 'ZULRAHS_SCALES')];
  };
  assert.deepEqual(await withdraw({ amount: 300 }), [300, 800]);
  assert.deepEqual(await withdraw({ amount: 0 }), [100, 1000]);
  assert.deepEqual(await withdraw({ amount: 300, charges: 400 }), [400, 1000], 'charges are never taken off');
  assert.deepEqual(await withdraw({ amount: 300, closed: true }), [100, 1000], 'answered after the bank closed');
  assert.deepEqual(await withdraw({ amount: 300, presetStaff: true }), [100, 1000]);
  assert.deepEqual(await withdraw({ amount: 300, presetScales: true }), [100, 1000]);
});

test('the Eye of Ayak takes the material it holds, and a quiver from the bank comes closer to its blessing', async (t) => {
  const eye = banker(t, I.EYE_OF_AYAK, { 'eye-of-ayak-charges': 10, 'eye-of-ayak-charge-material': 'tears' }, { DEMON_TEAR: 100, DEATH_RUNE: 100, CHAOS_RUNE: 100 });
  await bankOp(eye, I.EYE_OF_AYAK, CONFIGURE_CHARGES_OP, 60);
  await bankOp(eye, I.EYE_OF_AYAK, 1);
  assert.deepEqual(['DEMON_TEAR', 'DEATH_RUNE', 'CHAOS_RUNE'].map((name) => banked(eye, name)), [50, 100, 100]);
  assert.equal(held(eye, I.EYE_OF_AYAK).getMetaValue('eye-of-ayak-charge-material'), 'tears');
  const quiver = banker(t, I.DIZANAS_QUIVER, { 'dizanas-quiver:charges': 10, 'dizanas-quiver:blessing': 700 }, { SUNFIRE_SPLINTERS: 100 });
  await bankOp(quiver, I.DIZANAS_QUIVER, CONFIGURE_CHARGES_OP, 60);
  await bankOp(quiver, I.DIZANAS_QUIVER, 1);
  assert.equal(held(quiver, I.DIZANAS_QUIVER).getMetaValue('dizanas-quiver:blessing'), 750);
});

test('the bonecrusher necklace is charged like the bonecrusher, and a tab whose last stack is used closes up', async (t) => {
  const player = banker(t, I.BONECRUSHER_NECKLACE, {}, { ECTO_TOKEN: 4 });
  player.getBank(2).add(new core.Item(I.BONES, 1), false);
  await bankOp(player, I.BONECRUSHER_NECKLACE, CONFIGURE_CHARGES_OP, 100);
  await bankOp(player, I.BONECRUSHER_NECKLACE, 1);
  assert.equal(player.getAttribute('bonecrusher:charges'), 100);
  assert.equal(banked(player, 'ECTO_TOKEN'), 0);
  assert.equal(player.getBank(1).getAmount(I.BONES), 1, 'the next tab moves up');
});
