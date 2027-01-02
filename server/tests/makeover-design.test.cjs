// Run after `yarn build`: node --test tests/makeover-design.test.cjs
// The character designer (679) on the server, as the official client uses it: each click comes
// to the server, which changes the player's look.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const MakeOverMage = require('../plugins/npcs/MakeOverMage.plugin');
const { Appearance } = require('../dist/game/model/Appearance');

const DESIGNER = 679;
const button = (component) => (DESIGNER << 16) | component;

before(async () => {
  await CachePipeline.initialize();
  MakeOverMage.register(new Proxy({ core: { CacheDefinitions, Appearance }, getCombatFactory: () => ({}) }, { get: (t, k) => (k in t ? t[k] : () => {}) }));
});

function designer(look, attributes = {}) {
  const state = { look: [...look], canChange: true, removed: false, varbits: [], messages: [], attributes: { ...attributes } };
  const owner = { getAttribute: (key) => state.attributes[key], setAttribute: (key, value) => { state.attributes[key] = value; } };
  const appearance = {
    player: owner,
    isSkinColourUnlocked: Appearance.prototype.isSkinColourUnlocked,
    unlockedSkinColours: Appearance.prototype.unlockedSkinColours,
    getLook: () => state.look,
    setLookArray: (next) => { state.look = [...next]; },
    getCanChangeAppearance: () => state.canChange,
    setCanChangeAppearance: (value) => { state.canChange = value; },
  };
  const sender = { sendInterfaceRemoval: () => { state.removed = true; }, sendVarbit: (id, value) => state.varbits.push([id, value]) };
  return { state, player: { ...owner, getInterfaceId: () => DESIGNER, getAppearance: () => appearance, getPacketSender: () => sender, sendMessage: (message) => state.messages.push(message) } };
}

const selectable = (part) => CacheDefinitions.getIdentKits().filter((kit) => !kit.nonSelectable && kit.bodyPartId === part).map((kit) => kit.id);

test('the arrows cycle a body part through its selectable kits, and a colour through its palette', () => {
  const heads = selectable(0);
  assert.ok(heads.length > 1, 'male heads in the cache');
  const { state, player } = designer([0, heads[0], 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 0]);
  const { clickDesign } = MakeOverMage._test;
  assert.equal(clickDesign({ player, buttonId: button(16) }), true);
  assert.equal(state.look[1], heads[1], 'head right');
  clickDesign({ player, buttonId: button(15) });
  clickDesign({ player, buttonId: button(15) });
  assert.equal(state.look[1], heads[heads.length - 1], 'head left wraps');
  clickDesign({ player, buttonId: button(62) });
  assert.equal(state.look[12], 12, 'skin left wraps to purple, the last open colour without red');
});

const SKIN_LEFT = button(62), SKIN_RIGHT = button(63);
const skins = (player, state, buttonId, clicks) => Array.from({ length: clicks }, () => (MakeOverMage._test.clickDesign({ player, buttonId }), state.look[12]));
// The saved unlocks (core Appearance.SKIN_UNLOCKS), one per cache varbit.
const [HW07, HW15, HW17] = ['appearance:hw07-skin-colours', 'appearance:hw15-skin-colours', 'appearance:hw17-skin-colours'];

test('without a Halloween unlock skin cycles 0-7 and purple, never green, black, white or blue', () => {
  const { state, player } = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 7]);
  assert.deepEqual(skins(player, state, SKIN_RIGHT, 3), [12, 0, 1], '7 -> 12 -> 0');
  state.look[12] = 0;
  assert.deepEqual(skins(player, state, SKIN_LEFT, 3), [12, 7, 6], '0 -> 12 -> 7');
});

test('hw15_skincols opens black and white only; each unlock opens its own colours', () => {
  const { state, player } = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 7], { [HW15]: true });
  assert.deepEqual(skins(player, state, SKIN_RIGHT, 4), [9, 10, 12, 0]);
  state.look[12] = 0;
  assert.deepEqual(skins(player, state, SKIN_LEFT, 4), [12, 10, 9, 7]);
  const all = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 7], { [HW07]: true, [HW15]: true, [HW17]: true });
  assert.deepEqual(skins(all.player, all.state, SKIN_RIGHT, 6), [8, 9, 10, 11, 12, 0], 'Halloween unlocks do not open red');
});

const RED = 'appearance:league-6-red-skin';

test('league_6_red_skin_unlocked opens red after purple, and a locked red steps off', () => {
  const locked = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 12]);
  assert.deepEqual(skins(locked.player, locked.state, SKIN_RIGHT, 1), [0], 'without the unlock, purple wraps to 0');
  locked.state.look[12] = 13;
  assert.deepEqual(skins(locked.player, locked.state, SKIN_RIGHT, 1), [0], 'a saved locked red steps to 0');
  locked.state.look[12] = 13;
  assert.deepEqual(skins(locked.player, locked.state, SKIN_LEFT, 1), [12], 'a saved locked red steps to purple');
  const open = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 12], { [RED]: true });
  assert.deepEqual(skins(open.player, open.state, SKIN_RIGHT, 2), [13, 0]);
  open.state.look[12] = 0;
  assert.deepEqual(skins(open.player, open.state, SKIN_LEFT, 1), [13]);
});

test('a kept locked skin colour steps to its open neighbour, as in the browser designer', () => {
  const { state, player } = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 9]);
  assert.deepEqual(skins(player, state, SKIN_RIGHT, 1), [12], 'locked black, right -> 12');
  state.look[12] = 9;
  assert.deepEqual(skins(player, state, SKIN_LEFT, 1), [7], 'locked black, left -> 7');
  const hw15 = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 11], { [HW15]: true });
  assert.deepEqual(skins(hw15.player, hw15.state, SKIN_RIGHT, 1), [12], 'locked blue, right -> 12');
  hw15.state.look[12] = 11;
  assert.deepEqual(skins(hw15.player, hw15.state, SKIN_LEFT, 1), [10], 'locked blue, left -> white');
});

test('a completed Halloween event unlocks every Halloween skin colour and shows the varbits', () => {
  const { state, player } = designer([0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 7]);
  MakeOverMage._test.unlockHalloweenSkins({ player });
  assert.deepEqual([HW07, HW15, HW17].map((key) => state.attributes[key]), [true, true, true]);
  const ids = ['hw07_skincols', 'hw15_skincols', 'hw17_skincols'].map((name) => CacheDefinitions.getVarbitId(name));
  assert.deepEqual(ids, [4803, 4804, 6007], 'the cache varbits');
  assert.equal(CacheDefinitions.getVarbitId('league_6_red_skin_unlocked'), 13334);
  assert.deepEqual(state.varbits, [...ids.map((id) => [id, 1]), [13334, 0]], 'Halloween does not unlock red');
  assert.equal(state.attributes[RED], undefined);
});

test('body type B takes its recorded default kits, clean-shaven, and keeps the colours; Confirm closes the designer', () => {
  const { state, player } = designer([0, 0, 18, 26, 33, 36, 42, 10, 1, 2, 3, 4, 5]);
  const { clickDesign } = MakeOverMage._test;
  clickDesign({ player, buttonId: button(69) });
  assert.deepEqual(state.look, [1, 45, 56, 61, 67, 70, 79, 296, 1, 2, 3, 4, 5], 'rsprox.com f31903ebe79747f59829d457af41bf24 t202');
  assert.deepEqual(state.varbits.at(-1), [14021, 1]);
  clickDesign({ player, buttonId: button(74) });
  assert.deepEqual(state.messages, [], 'no purpose recorded: an account-creation confirm is silent (Grid Master rsprox 3275 t36)');
  assert.equal(state.removed, true);
  assert.equal(state.canChange, false);
  assert.equal(clickDesign({ player, buttonId: button(16) }), false, 'no changes once confirmed');
});

test('the appearance packet path answers the applied line for a makeover session, once (rsprox 1552 t51)', () => {
  const { ChangeAppearancePacketListener } = require('../dist/net/packet/impl/ChangeAppearancePacketListener');
  const look = [0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 0];
  const { state, player } = designer(look, { "makeover-mage:design-purpose": "makeover" });
  const kits = look.slice(1, 8);
  const colors = look.slice(8, 13);
  ChangeAppearancePacketListener.apply(player, 0, kits, colors);
  assert.deepEqual(state.messages, ["Your changes have been applied!"]);
  assert.equal(state.removed, true);
  ChangeAppearancePacketListener.apply(player, 0, kits, colors);
  assert.deepEqual(state.messages, ["Your changes have been applied!"], 'a second apply after confirmation is a no-op');
});

test('an account-creation packet confirm is silent (Grid Master rsprox 3275 t36)', () => {
  const { ChangeAppearancePacketListener } = require('../dist/net/packet/impl/ChangeAppearancePacketListener');
  const look = [0, 0, 18, 26, 33, 36, 42, 10, 0, 0, 0, 0, 0];
  const { state, player } = designer(look, { "makeover-mage:design-purpose": "creation" });
  ChangeAppearancePacketListener.apply(player, 0, look.slice(1, 8), look.slice(8, 13));
  assert.deepEqual(state.messages, []);
  assert.equal(state.removed, true);
});
