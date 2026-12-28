// Run after `yarn build`: node --test tests/crystal-singing-weapons.test.cjs
// Prifddinas' singing bowl corrupting and reverting the Blade of Saeldor and Bow of Faerdhinen, and Conwenna and
// Reese singing for a fee (docs/crystal-singing.md), in a running world, clicked by client packets. The menu, price
// boxes, questions and song are rsprox.net 1159, ticks 105-198; Conwenna's words are the Wiki's transcript and rsprox.net 1104,
// ticks 17627-17647. Both are Leagues VI recordings, revision 237.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const Ring = require('../plugins/skills/shootingstars/CelestialRing.ShootingStars.js');

const BOWL = { id: 36552, x: 3239, y: 6066 };
const BRIMSTAIL_BOWL = { id: 17239, x: 2388, y: 9813, beside: [2388, 9814, 0] };
const STOREROOM_BOWL = { id: 49910, x: 2793, y: 4256, beside: [2793, 4255, 0] };
const BESIDE_BOWL = [3238, 6065, 0];
const SONG_TICKS = 5;
const PRICE_COLOUR = '<col=ef1020>';
const DARK_SONG = 'With the help of the crystal bowl, you sing a dark song<br>which corrupts the crystals.';
const NOTHING = 'You do not have all of the required materials and requirements to make anything.';
const BOW_KEY = 'bow-of-faerdhinen:charges';
const BLADE_KEY = 'blade-of-saeldor:charges';

let core, api, I, Skill, C;

before(async () => {
  ({ core, api } = await World.start([[BOWL.x, BOWL.y], [3295, 6045], [BRIMSTAIL_BOWL.x, BRIMSTAIL_BOWL.y], [STOREROOM_BOWL.x, STOREROOM_BOWL.y]]));
  I = core.ItemIdentifiers;
  Skill = core.Skill;
  C = { blade: core.CacheDefinitions.getObjId('blade_of_saeldor_infinite'), bow: core.CacheDefinitions.getObjId('bow_of_faerdhinen_infinite') };
});
after(() => World.stop());

/** A singer with these levels, holding `items` ([id, amount, meta]) from the first slot on. */
function singer(t, items, { level = 82, at = BESIDE_BOWL } = {}) {
  const it = World.player(t, at);
  for (const skill of [Skill.SMITHING, Skill.CRAFTING]) it.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevel(skill, level, false);
  items.forEach(([id, amount = 1, meta], slot) => {
    const item = new core.Item(id, amount);
    for (const [key, value] of Object.entries(meta ?? {})) item.setMetaValue(key, value);
    it.getInventory().setItem(slot, item);
  });
  const sender = it.getPacketSender();
  it.sounds = [];
  const sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { it.sounds.push(id); return sound(id, ...rest); };
  return it;
}

const held = (it) => it.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
const shards = (it) => it.getInventory().getAmount(I.CRYSTAL_SHARD);
const xp = (it) => [Skill.SMITHING, Skill.CRAFTING].map((skill) => it.getSkillManager().getExperience(skill));
const box = (it) => it.getDialogueManager().getCurrent();
const textOf = (it) => box(it)?.getText?.();
const question = (it) => core.MultiChatboxPrompt.getPending(it);

async function singCrystal(it, bowl = BOWL, clickType = 1) {
  await World.send(it, { type: 'object_option', id: bowl.id, x: bowl.x, y: bowl.y, clickType });
  World.until(() => it.getCreationMenu() || it.getDialogueManager().isActive(), 10);
  return it.getCreationMenu();
}

async function useOnBowl(it, slot) {
  await World.send(it, { type: 'item_on_object', widgetId: 149 << 16, itemId: it.getInventory().getItems()[slot].getId(), slot,
    objectId: BOWL.id, x: BOWL.x, y: BOWL.y });
  World.until(() => it.getCreationMenu() || it.getDialogueManager().isActive(), 10);
  return it.getCreationMenu();
}

/** The menu's row of `productId`, `amount` times. */
async function pick(it, productId, amount = 1) {
  const slot = it.getCreationMenu().getItems().indexOf(productId);
  assert.ok(slot >= 0, `the menu has ${productId}`);
  await World.send(it, { type: 'dialogue_continue', widgetId: (270 << 16) | (15 + slot), childIndex: amount });
  World.tick();
}

async function next(it) {
  await World.send(it, { type: 'dialogue_continue', widgetId: (it.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
  World.tick();
}

async function answer(it, option) {
  const index = question(it).options.indexOf(option);
  assert.ok(index >= 0, `the question offers ${option}`);
  await World.send(it, { type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: index + 1 });
  World.tick();
}

test('the bowl lists both corrupted weapons last, the blade first (rsprox.net 1159, tick 166)', async (t) => {
  const it = singer(t, [[I.BOW_OF_FAERDHINEN], [I.BLADE_OF_SAELDOR], [I.CRYSTAL_ARMOUR_SEED, 1], [I.CRYSTAL_SHARD, 5000]]);
  const menu = await singCrystal(it);
  assert.deepEqual(menu.getItems(), [I.CRYSTAL_HELM, C.blade, C.bow]);
});

test('corrupting a new bow costs 1,900 shards after its price and a question, and gives no experience', async (t) => {
  const it = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 2000]]);
  const before = xp(it);
  assert.equal((await singCrystal(it)).getTitle(), 'How many would you like to make?');
  await pick(it, C.bow);
  assert.equal(textOf(it), `Corrupting your charged Bow of Faerdhinen will cost<br>${PRICE_COLOUR}1,900 Crystal Shards</col>, `
    + 'any crystal shards currently<br>stored in your bow have been used to reduce the cost.');
  assert.deepEqual(box(it).getItemIds(), [I.BOW_OF_FAERDHINEN, C.bow]);
  await next(it);
  assert.deepEqual([question(it).title, question(it).options], ['Corrupt your charged Bow of Faerdhinen?', ['Yes.', 'No.']]);
  assert.equal(shards(it), 2000, 'nothing is paid before the answer');
  await answer(it, 'Yes.');
  assert.deepEqual(held(it), [[C.bow, 1], [I.CRYSTAL_SHARD, 100]], 'in the bow\'s own slot');
  assert.deepEqual(it.sounds.filter((id) => id === 8), [8]);
  assert.deepEqual(xp(it), before);
  World.tick(SONG_TICKS);
  assert.equal(textOf(it), DARK_SONG);
  assert.equal(it.getInventory().getItems()[0].getMetaValue(BOW_KEY), undefined, 'it counts no charges');
});

test('a new blade costs 900, and its box breaks as recorded', async (t) => {
  const it = singer(t, [[I.BLADE_OF_SAELDOR], [I.CRYSTAL_SHARD, 900]]);
  await singCrystal(it);
  await pick(it, C.blade);
  assert.equal(textOf(it), `Corrupting your charged Blade of Saeldor will cost ${PRICE_COLOUR}900<br>${PRICE_COLOUR}Crystal Shards</col>, `
    + 'any crystal shards currently stored in<br>your blade have been used to reduce the cost.');
  await next(it);
  assert.equal(question(it).title, 'Corrupt your charged Blade of Saeldor?');
  await answer(it, 'Yes.');
  assert.deepEqual(held(it), [[C.blade, 1]]);
});

test('No keeps the weapon and the shards', async (t) => {
  const it = singer(t, [[I.BLADE_OF_SAELDOR], [I.CRYSTAL_SHARD, 900]]);
  await singCrystal(it);
  await pick(it, C.blade);
  await next(it);
  await answer(it, 'No.');
  World.tick(SONG_TICKS + 1);
  assert.deepEqual(held(it), [[I.BLADE_OF_SAELDOR, 1], [I.CRYSTAL_SHARD, 900]]);
});

test('progress and charges held come off the price (Wiki: 20 shards a percent and one a 100 charges)', async (t) => {
  // 100,000 charges used are 50% of the bow's 200,000: 2,000 - 1,000 - 45.
  const it = singer(t, [[I.BOW_OF_FAERDHINEN, 1, { [BOW_KEY]: { charges: 4550, used: 100000 } }], [I.CRYSTAL_SHARD, 954]]);
  await singCrystal(it);
  assert.equal(textOf(it), NOTHING, 'one shard short: it isn\'t listed');
  await next(it);
  it.getInventory().adds(I.CRYSTAL_SHARD, 1);
  await singCrystal(it);
  await pick(it, C.bow);
  assert.ok(textOf(it).includes('955 Crystal Shards'), textOf(it));
  // A fully worn-in weapon is free: 100% and a full charge.
  const free = singer(t, [[I.BLADE_OF_SAELDOR, 1, { [BLADE_KEY]: { charges: 20000, used: 100000 } }]]);
  await singCrystal(free);
  await pick(free, C.blade);
  await next(free);
  await answer(free, 'Yes.');
  assert.deepEqual(held(free), [[C.blade, 1]]);
});

test('an inactive weapon can be corrupted or reverted, and the revert asks nothing and gives no experience', async (t) => {
  const it = singer(t, [[I.CRYSTAL_SHARD, 2250], [I.BOW_OF_FAERDHINEN_INACTIVE_], [I.BOW_OF_FAERDHINEN_INACTIVE_]]);
  const before = xp(it);
  const menu = await singCrystal(it);
  assert.deepEqual(menu.getItems(), [C.bow, I.ENHANCED_CRYSTAL_WEAPON_SEED]);
  await pick(it, I.ENHANCED_CRYSTAL_WEAPON_SEED);
  assert.deepEqual(held(it), [[I.CRYSTAL_SHARD, 2000], [I.ENHANCED_CRYSTAL_WEAPON_SEED, 1], [I.BOW_OF_FAERDHINEN_INACTIVE_, 1]]);
  assert.deepEqual(xp(it), before);
  World.tick(SONG_TICKS + 1);
  await next(it);
  await singCrystal(it);
  await pick(it, C.bow);
  assert.match(textOf(it), /^Corrupting your Bow of Faerdhinen will cost /, 'not "charged"');
  await next(it);
  await answer(it, 'Yes.');
  assert.deepEqual(held(it), [[I.ENHANCED_CRYSTAL_WEAPON_SEED, 1], [C.bow, 1]]);
});

test('a charged weapon can\'t be reverted, and both need level 82 in both skills', async (t) => {
  const it = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 250]]);
  await singCrystal(it);
  assert.equal(textOf(it), NOTHING);
  const low = singer(t, [[I.BOW_OF_FAERDHINEN_INACTIVE_], [I.CRYSTAL_SHARD, 5000]], { level: 81 });
  await singCrystal(low);
  assert.equal(low.getCreationMenu(), null);
  assert.match(textOf(low), /level 82 Crafting and Smithing/);
  low.getSkillManager().setCurrentLevel(Skill.SMITHING, 82, false).setCurrentLevel(Skill.CRAFTING, 82, false);
  await next(low);
  assert.deepEqual((await singCrystal(low)).getItems(), [C.bow, I.ENHANCED_CRYSTAL_WEAPON_SEED], 'a boost will do (Wiki)');
});

test('a weapon used on the bowl is the one sung', async (t) => {
  const it = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 5000], [I.BLADE_OF_SAELDOR],
    [I.BOW_OF_FAERDHINEN, 1, { [BOW_KEY]: { charges: 20000, used: 0 } }]]);
  assert.deepEqual((await useOnBowl(it, 3)).getItems(), [C.bow], 'the blade isn\'t listed');
  await pick(it, C.bow);
  await next(it);
  await answer(it, 'Yes.');
  assert.deepEqual(held(it), [[I.BOW_OF_FAERDHINEN, 1], [I.CRYSTAL_SHARD, 3200], [I.BLADE_OF_SAELDOR, 1], [C.bow, 1]]);
});

test('a weapon, shards or a boost gone by the time of the answer cost nothing, and the bowl says what is missing', async (t) => {
  const gone = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 5000]]);
  await singCrystal(gone);
  await pick(gone, C.bow);
  await next(gone);
  gone.getInventory().getItems()[0].setId(I.BRONZE_AXE);
  await answer(gone, 'Yes.');
  assert.deepEqual(held(gone), [[I.BRONZE_AXE, 1], [I.CRYSTAL_SHARD, 5000]]);
  assert.equal(textOf(gone), NOTHING);
  const poor = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 5000]]);
  await singCrystal(poor);
  await pick(poor, C.bow);
  await next(poor);
  poor.getInventory().deleteNumber(I.CRYSTAL_SHARD, 4000);
  await answer(poor, 'Yes.');
  assert.deepEqual(held(poor), [[I.BOW_OF_FAERDHINEN, 1], [I.CRYSTAL_SHARD, 1000]]);
  assert.equal(textOf(poor), NOTHING);
  const faded = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 5000]]);
  await singCrystal(faded);
  await pick(faded, C.bow);
  await next(faded);
  faded.getSkillManager().setCurrentLevel(Skill.SMITHING, 81, false);
  await answer(faded, 'Yes.');
  assert.deepEqual(held(faded), [[I.BOW_OF_FAERDHINEN, 1], [I.CRYSTAL_SHARD, 5000]]);
  assert.match(textOf(faded), /level 82 Crafting and Smithing/);
});

test('Uncharge asks, then a charged weapon loses its charges and a corrupted one its shards', async (t) => {
  const it = singer(t, [[I.BLADE_OF_SAELDOR, 1, { [BLADE_KEY]: { charges: 9000, used: 51000 } }], [C.bow], [I.CRYSTAL_SHARD, 5000]]);
  const confirm = async (id, yes) => {
    await World.clickItem(it, id, 'Uncharge');
    World.tick();
    assert.ok(it.getPacketSender().getChatboxGroupId() === 584, 'the destroy prompt asks');
    await World.send(it, { type: 'dialogue_continue', widgetId: 584 << 16, childIndex: yes ? 1 : 0 });
    World.tick();
  };
  await confirm(I.BLADE_OF_SAELDOR, false);
  assert.equal(it.getInventory().getItems()[0].getId(), I.BLADE_OF_SAELDOR);
  await confirm(I.BLADE_OF_SAELDOR, true);
  await confirm(C.bow, true);
  assert.deepEqual(held(it), [[I.BLADE_OF_SAELDOR_INACTIVE_, 1], [I.BOW_OF_FAERDHINEN_INACTIVE_, 1], [I.CRYSTAL_SHARD, 5000]]);
  assert.deepEqual(it.getInventory().getItems()[0].getMetaValue(BLADE_KEY), { charges: 0, used: 51000 }, 'the progress stays');
});

/** Conwenna beside her bowl, or Reese by hers, as their spawns are. */
function spawn(t, id, [x, y]) {
  const npc = core.NPC.create(id, new core.Location(x, y, 0));
  npc.getMovementCoordinator().setRadius(0);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  World.tick();
  return npc;
}

/** Talks to an NPC, picking `picks` in the menus, until the talk needs something else; what was said. */
async function talk(it, npc, picks, clickType = 1) {
  const heard = [];
  await World.send(it, { type: 'npc_option', index: npc.getIndex(), clickType });
  assert.ok(World.until(() => it.getDialogueManager().isActive() || it.getCreationMenu(), 10), 'the click is answered');
  for (let i = 0; i < 25 && !it.getCreationMenu(); i++) {
    if (question(it)) {
      const wanted = picks.shift();
      if (!wanted) break;
      await answer(it, wanted);
      continue;
    }
    if (!it.getDialogueManager().isActive()) break;
    const line = textOf(it)?.replace(/<br>/g, ' ');
    if (line && heard.at(-1) !== line) heard.push(line);
    await next(it);
  }
  return heard;
}

const SONG_ASK = ['Could you sing a song for me?', 'Yes please.'];
const CONWENNA = 9240;
const REESE = 9239;

test('Conwenna sings a helm for 75 shards without the levels, with the Wiki\'s words', async (t) => {
  const it = singer(t, [[I.CRYSTAL_ARMOUR_SEED, 1], [I.CRYSTAL_SHARD, 75]], { level: 1 });
  const before = xp(it);
  const npc = spawn(t, CONWENNA, [3238, 6066]);
  const heard = await talk(it, npc, [...SONG_ASK]);
  assert.deepEqual(heard.slice(-2), ['Yes please.', 'What would you like me to craft for you?']);
  assert.deepEqual(it.getCreationMenu().getItems(), [I.CRYSTAL_HELM]);
  await pick(it, I.CRYSTAL_HELM);
  assert.equal(textOf(it), 'A crystal helm.');
  await next(it);
  assert.match(textOf(it), /^This will consume your armour seed/);
  await next(it);
  assert.equal(question(it).title, 'Are you sure you wish to proceed?');
  await answer(it, 'Yes.');
  assert.deepEqual(held(it), [[I.CRYSTAL_HELM, 1]]);
  assert.equal(textOf(it).replace(/<br>/g, ' '), 'Conwenna sings a beautiful song, transforming the crystals and creating a crystal helm.');
  await next(it);
  assert.equal(textOf(it), 'Thank you!');
  assert.deepEqual(xp(it), before, 'she sang it');
});

test('Conwenna sings an eternal teleport crystal for 150 shards, as recorded, and a league counts it, as it does her armour', async (t) => {
  const it = singer(t, [[I.ENHANCED_CRYSTAL_TELEPORT_SEED, 1], [I.CRYSTAL_SHARD, 700], [I.CRYSTAL_ARMOUR_SEED, 1]], { level: 1 });
  const sung = [];
  api.onCustomEvent('crystal-singing:sung', ({ player, itemId, amount }) => player === it && sung.push([itemId, amount]));
  const conwenna = spawn(t, CONWENNA, [3238, 6066]);
  await talk(it, conwenna, ['Could you tell me about crystal singing?', 'Could you do it for me?']);
  await pick(it, I.ETERNAL_TELEPORT_CRYSTAL);
  assert.equal(textOf(it), 'A crystal item.');
  await next(it);
  assert.equal(textOf(it).replace(/<br>/g, ' '), 'Conwenna sings a beautiful song, transforming the crystals and creating a crystal item.');
  assert.equal(shards(it), 550);
  assert.deepEqual(sung, [[I.ETERNAL_TELEPORT_CRYSTAL, 1]]);
  await next(it);
  assert.equal(textOf(it), 'Thank you!');
  await next(it);
  await talk(it, conwenna, [], 3);
  await pick(it, I.CRYSTAL_HELM);
  await next(it);
  await next(it);
  await answer(it, 'Yes.');
  assert.equal(it.getInventory().getAmount(I.CRYSTAL_HELM), 1);
  assert.deepEqual(sung.slice(1), [[I.CRYSTAL_HELM, 1]]);
});

test('hearing of the bowl puts Sing on both of them, before any answer', async (t) => {
  const it = singer(t, []);
  const conwenna = spawn(t, CONWENNA, [3238, 6066]);
  const shown = () => core.CacheDefinitions.getNpc(conwenna.getContentId(it)).actions[2] ?? null;
  const heard = await talk(it, conwenna, ['Could you tell me about crystal singing?', 'Thanks!']);
  assert.equal(heard.at(-1), 'Thanks!');
  assert.equal(shown(), 'Sing');
});

test('74 shards or no materials get her refusal, and asking puts Sing on both of them for good', async (t) => {
  const it = singer(t, [[I.CRYSTAL_ARMOUR_SEED, 1], [I.CRYSTAL_SHARD, 74]], { level: 99 });
  const conwenna = spawn(t, CONWENNA, [3238, 6066]);
  const shown = () => core.CacheDefinitions.getNpc(conwenna.getContentId(it)).actions[2] ?? null;
  assert.equal(shown(), null);
  const heard = await talk(it, conwenna, ['Could you tell me about crystal singing?', 'Could you do it for me?']);
  assert.deepEqual(heard.slice(-2), ['Could you do it for me?', NOTHING]);
  assert.equal(it.getCreationMenu(), null);
  assert.equal(shown(), 'Sing');
  it.getInventory().adds(I.CRYSTAL_SHARD, 1);
  const again = await talk(it, conwenna, [], 3);
  assert.deepEqual(again, ['What would you like me to craft for you?']);
  assert.deepEqual(it.getCreationMenu().getItems(), [I.CRYSTAL_HELM]);
});

test('hearing her sing unlocks nothing', async (t) => {
  const it = singer(t, []);
  const conwenna = spawn(t, CONWENNA, [3238, 6066]);
  const heard = await talk(it, conwenna, ['Could you sing a song for me?', "No, thank you. I'd just like to hear you sing."]);
  assert.equal(heard.at(-1), 'Wow! Thank you.');
  assert.equal(core.CacheDefinitions.getNpc(conwenna.getContentId(it)).actions[2] ?? null, null);
});

test('Reese corrupts for half the full price more, and reverts for 375', async (t) => {
  const it = singer(t, [[I.BOW_OF_FAERDHINEN], [I.CRYSTAL_SHARD, 3275], [I.BLADE_OF_SAELDOR_INACTIVE_]], { level: 1, at: [3296, 6043, 0] });
  const reese = spawn(t, REESE, [3295, 6043]);
  await talk(it, reese, [...SONG_ASK]);
  assert.deepEqual(it.getCreationMenu().getItems(), [C.blade, C.bow, I.ENHANCED_CRYSTAL_WEAPON_SEED]);
  await pick(it, C.bow);
  assert.ok(textOf(it).includes('2,900 Crystal Shards'), textOf(it));
  await next(it);
  await answer(it, 'Yes.');
  assert.equal(textOf(it).replace(/<br>/g, ' '), 'Reese sings a dark song which corrupts the crystals.');
  assert.deepEqual(held(it), [[C.bow, 1], [I.CRYSTAL_SHARD, 375], [I.BLADE_OF_SAELDOR_INACTIVE_, 1]]);
  await next(it);
  await next(it);
  await talk(it, reese, [], 3);
  await pick(it, I.ENHANCED_CRYSTAL_WEAPON_SEED);
  assert.equal(textOf(it), 'A crystal item.');
  await next(it);
  assert.deepEqual(held(it), [[C.bow, 1], [I.ENHANCED_CRYSTAL_WEAPON_SEED, 1]]);
});

test('Conwenna sings the celestial signet for 150 shards without the levels, and the ring keeps its stardust', async (t) => {
  const it = singer(t, [[I.CELESTIAL_RING_UNCHARGED_], [I.ELVEN_SIGNET], [I.STARDUST, 1000], [I.CRYSTAL_SHARD, 149]], { level: 1 });
  const before = xp(it);
  const conwenna = spawn(t, CONWENNA, [3238, 6066]);
  const heard = await talk(it, conwenna, [...SONG_ASK]);
  assert.equal(heard.at(-1), NOTHING, '149 shards are one short');
  await next(it);
  const ring = it.getInventory().getItems()[0];
  Ring.addCharges(it, ring, 20);
  const [dust, charges] = [it.getInventory().getAmount(I.STARDUST), Ring.charges(ring)];
  assert.ok(charges > 0);
  it.getInventory().adds(I.STARDUST, 1000 - dust);
  it.getInventory().adds(I.CRYSTAL_SHARD, 1);
  await talk(it, conwenna, [], 3);
  assert.deepEqual(it.getCreationMenu().getItems(), [I.CELESTIAL_SIGNET]);
  await pick(it, I.CELESTIAL_SIGNET);
  assert.equal(textOf(it), 'A crystal item.');
  await next(it);
  assert.equal(textOf(it).replace(/<br>/g, ' '), 'Conwenna sings a beautiful song, transforming the crystals and creating a crystal item.');
  assert.deepEqual(held(it), [[I.CELESTIAL_SIGNET, 1]]);
  assert.equal(Ring.charges(it.getInventory().getItems().find((item) => item?.getId() === I.CELESTIAL_SIGNET)), charges);
  assert.deepEqual(xp(it), before, 'she sang it');
  await next(it);
  assert.equal(textOf(it), 'Thank you!');
});

test('Brimstail\'s bowl says when there is nothing to sing, and sings the crystal saw (rsprox 310, ticks 1769-1779)', async (t) => {
  const it = singer(t, [[I.CRYSTAL_SAW]], { level: 1, at: [2388, 9817, 0] });
  it.getPacketSender().sendVarbit(2503, 1); // eyeglo_crystal_bridge: Oaknock's machine runs
  const at = () => [it.getLocation().getX(), it.getLocation().getY()];
  await World.send(it, { type: 'object_option', id: 17269, x: 2388, y: 9816, clickType: 1 });
  World.tick(5);
  assert.deepEqual(at(), [2388, 9814], 'over the bridge to the bowl');
  const made = [], before = xp(it);
  api.onCustomEvent('crystal-saw:made', ({ player }) => player === it && made.push(true));
  await singCrystal(it, BRIMSTAIL_BOWL, 3);
  assert.equal(textOf(it), NOTHING, 'a saw is nothing to sing');
  await next(it);
  await World.send(it, { type: 'item_on_object', widgetId: 149 << 16, itemId: I.CRYSTAL_SAW, slot: 0, objectId: BRIMSTAIL_BOWL.id,
    x: BRIMSTAIL_BOWL.x, y: BRIMSTAIL_BOWL.y });
  World.tick(2);
  assert.equal(textOf(it), NOTHING, 'nor used on it (tick 1484)');
  await next(it);
  it.getInventory().setItem(0, new core.Item(I.CRYSTAL_SAW_SEED, 1));
  const menu = await singCrystal(it, BRIMSTAIL_BOWL, 3);
  assert.deepEqual(menu.getItems(), [I.CRYSTAL_SAW]);
  assert.equal(menu.getTitle(), 'How many would you like to make?');
  const animations = [];
  const perform = it.performAnimation.bind(it);
  it.performAnimation = (animation) => { animations.push(animation.getId()); return perform(animation); };
  await pick(it, I.CRYSTAL_SAW);
  assert.deepEqual(held(it), [[I.CRYSTAL_SAW, 1]]);
  assert.ok(animations.includes(core.CacheDefinitions.getSeqId('eyeglo_singing_bowl_human')));
  assert.ok(it.sounds.includes(8));
  assert.ok(World.until(() => box(it), 7), 'the song has its box');
  assert.equal(textOf(it), 'With the help of the crystal bowl, you sing a beautiful<br>song and shape the crystals.');
  assert.deepEqual(made, [true], 'the saw starts charged, and the diary counts it');
  assert.deepEqual(xp(it), before, 'for no experience');
  await next(it);
  await World.send(it, { type: 'object_option', id: 17270, x: 2388, y: 9815, clickType: 1 });
  World.tick(5);
  assert.deepEqual(at(), [2388, 9817], 'and back');
});

test('the other two bowls sing what Prifddinas\' do (Wiki: Singing bowl), the elves no saw', async (t) => {
  for (const [bowl, op] of [[BRIMSTAIL_BOWL, 3], [STOREROOM_BOWL, 1]]) {
    const it = singer(t, [[I.CRYSTAL_ARMOUR_SEED, 1], [I.CRYSTAL_SHARD, 50]], { at: bowl.beside });
    it.getPacketSender().sendVarbit(15289, 1); // the storeroom's bowl, once looked at
    assert.deepEqual((await singCrystal(it, bowl, op))?.getItems(), [I.CRYSTAL_HELM], `bowl ${bowl.id}`);
  }
  const it = singer(t, [[I.CRYSTAL_SAW_SEED, 1]]);
  const heard = await talk(it, spawn(t, CONWENNA, [3238, 6066]), [...SONG_ASK]);
  assert.equal(heard.at(-1), NOTHING);
});

test('a crystal chime seed is sung at the storeroom bowl before anything else, and only there (rsprox 226/1694, ticks 3027-3032)', async (t) => {
  const it = singer(t, [[I.CRYSTAL_SAW_SEED], [I.CRYSTAL_CHIME_SEED]], { level: 1, at: STOREROOM_BOWL.beside });
  it.getPacketSender().sendVarbit(15289, 1); // looked at, so its option is Sing-crystal
  const menu = await singCrystal(it, STOREROOM_BOWL);
  assert.deepEqual(menu?.getItems() ?? [], [], 'the chime has no menu');
  assert.deepEqual(held(it), [[I.CRYSTAL_SAW_SEED, 1], [I.CRYSTAL_CHIME, 1]], 'in the seed\'s own slot');
  assert.ok(World.until(() => box(it), 7), 'the song has its box');
  assert.equal(textOf(it), 'With the help of the crystal bowl, you sing a beautiful song and shape the crystals.');
  await next(it);
  assert.deepEqual((await singCrystal(it, STOREROOM_BOWL))?.getItems(), [I.CRYSTAL_SAW], 'then the ordinary menu');
  for (const [bowl, op] of [[BOWL, 1], [BRIMSTAIL_BOWL, 3]]) {
    const other = singer(t, [[I.CRYSTAL_CHIME_SEED]], { at: bowl.beside ?? BESIDE_BOWL });
    await singCrystal(other, bowl, op);
    assert.equal(textOf(other), NOTHING, `bowl ${bowl.id}`);
    assert.deepEqual(held(other), [[I.CRYSTAL_CHIME_SEED, 1]]);
  }
});
