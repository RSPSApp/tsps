// Run after `yarn build`: node --test tests/soulflame-horn-configure.test.cjs
// The Soulflame horn's Configure (Wiki: Soulflame horn): how far it reaches, 0 to 3 tiles, and how many players it encourages,
// 1 to 20. The clicks a client sends, carried and worn, in a headless world with every plugin loaded.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

/** Open grass north of Varrock's east bank. */
const AT = [3250, 3440, 0];
const RADIUS = "soulflame-horn:radius";
const MOST = "soulflame-horn:max-players";
/** wornitems:slot3, the weapon. */
const WORN_WEAPON = { groupId: 387, childId: 18, widgetId: (387 << 16) | 18 };

before(boot);

const messages = (s) => s.sdk.client.read.takeMessages().map((line) => (typeof line === "string" ? line : line.text));

/** Clicks a worn submenu entry, first the Radius, then the Max Players, and answers its prompt. */
async function setWorn(s, entry, amount) {
  s.sdk.client.write.send({ type: "widget_action", ...WORN_WEAPON, buttonNum: 2, subOpId: ["Radius", "Max Players"].indexOf(entry) + 1, slot: -1, itemId: -1 });
  await s.ticks(1);
  s.sdk.client.write.countDialog(amount);
  await s.ticks(1);
}

/** The user with a worn horn, and others so many tiles east of them. */
async function party(t, { tiles = [0, 1, 2, 3], ...setup } = {}) {
  const user = await scenario(t, { at: AT, equipment: ["Soulflame horn"], specialEnergy: 100, skills: { magic: 80 }, ...setup });
  const others = [];
  for (const east of tiles) others.push(await scenario(t, { at: [AT[0] + east, AT[1], 0] }));
  user.sdk.client.read.getNearbyPlayers(); // the client watches who comes into view from its first look on
  await user.ticks(2);
  return { user, others, tiles };
}

/** Blows the horn with a full bar: how far away each player it encouraged stands, and the energy it took. */
async function blow({ user, others, tiles }) {
  await user.ticks(5);
  user.player.setSpecialPercentage(100);
  for (const s of [user, ...others]) messages(s);
  user.sdk.client.write.specialAttack();
  await user.ticks(2);
  const reached = others.flatMap((s, i) => (messages(s).some((line) => line.includes("encourages you with their Soulflame horn")) ? [tiles[i]] : []));
  return { reached, spent: 100 - user.player.getSpecialPercentage() };
}

/** What the client has been told: max players, radius, and whether a horn has been wielded. */
const told = ({ user }) => ["yama_horn_max_players", "yama_horn_radius", "player_has_equipped_soulflame_horn"]
  .map((name) => user.player.getPacketSender().getVarbit(user.core.CacheDefinitions.getVarbitId(name)));

test("until it is set, the horn reaches three players within two tiles, and wielding it says so", async (t) => {
  const p = await party(t, { tiles: [1, 1, 2, 2, 3], equipment: [], inventory: ["Soulflame horn"] });
  assert.deepEqual(told(p), [0, 0, 0]);
  p.user.sdk.client.write.useItem(0, "Wield");
  await p.user.ticks(1);
  assert.deepEqual(told(p), [4, 2, 1]);
  assert.deepEqual(await blow(p), { reached: [1, 1, 2], spent: 75 });
});

test("a login with the horn worn says so too, with the saved settings", async (t) => {
  const user = await scenario(t, { at: AT, skills: { magic: 80 } });
  user.player.setAttribute(RADIUS, 3);
  user.player.setAttribute(MOST, 1);
  // Put on as a save is loaded, with no "equipment:changed".
  const { Item, ItemIdentifiers, Equipment } = user.core;
  user.player.getEquipment().getItems()[Equipment.WEAPON_SLOT] = new Item(ItemIdentifiers.SOULFLAME_HORN, 1);
  assert.deepEqual(told({ user }), [0, 0, 0]);
  PluginManager.emitPlayerLogin({ player: user.player, username: user.player.getUsername(), isNewAccount: false });
  assert.deepEqual(told({ user }), [1, 3, 1]);
});

test("until it is set, nobody three tiles away is reached, and nothing is spent", async (t) => {
  assert.deepEqual(await blow(await party(t, { tiles: [3] })), { reached: [], spent: 0 });
});

test("worn, the Radius: 1 reaches the next tile, 0 the user's own only, and more than 3 is 3", async (t) => {
  const p = await party(t);
  await setWorn(p.user, "Radius", 1);
  assert.deepEqual(await blow(p), { reached: [0, 1], spent: 50 });
  await setWorn(p.user, "Radius", 0);
  assert.deepEqual(await blow(p), { reached: [0], spent: 25 });
  assert.deepEqual(told(p), [4, 0, 1]);
  await setWorn(p.user, "Radius", 50);
  assert.equal(p.user.player.getAttribute(RADIUS), 3);
  assert.deepEqual(told(p), [4, 3, 1]);
  assert.deepEqual(await blow(p), { reached: [0, 1, 2], spent: 75 });
});

test("the Max Players, worn and carried: the nearest so many, 1 to 20", async (t) => {
  const p = await party(t, { inventory: ["Soulflame horn"] });
  await setWorn(p.user, "Max Players", 2);
  assert.deepEqual(await blow(p), { reached: [0, 1], spent: 50 });
  p.user.sdk.client.write.useItemSubOption(0, "Configure", "Max Players");
  await p.user.ticks(1);
  p.user.sdk.client.write.countDialog(1);
  await p.user.ticks(1);
  assert.deepEqual(await blow(p), { reached: [0], spent: 25 });
  await setWorn(p.user, "Max Players", 7);
  await setWorn(p.user, "Max Players", 0);
  assert.equal(p.user.player.getAttribute(MOST), 7, "0 is no answer here");
  await setWorn(p.user, "Max Players", 9_000);
  assert.equal(p.user.player.getAttribute(MOST), 20);
  assert.deepEqual(await blow(p), { reached: [0, 1, 2], spent: 75 });
});

test("a damaged saved setting counts as never set", async (t) => {
  const p = await party(t);
  for (const bad of [null, -1, 2.5, "2", {}, [], NaN]) {
    p.user.player.setAttribute(RADIUS, bad);
    p.user.player.setAttribute(MOST, bad);
    assert.deepEqual(await blow(p), { reached: [0, 1, 2], spent: 75 }, String(bad));
  }
});
