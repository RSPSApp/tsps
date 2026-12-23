// Run after `yarn build`: node --test tests/quest-npcs-leave-at-logout.test.cjs
// A quest's NPCs that stand in the world for one player only leave when that player logs out: nothing else removes
// them, and a relog is a new Player that is given its own. Real plugins, real logins and the world's own logout.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

let core;
let World;
let next = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  World = core.World;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => getRegisteredQuests().find((entry) => entry.key === key);
const sote = (chapter) => (player) => quest("song_of_the_elves").setStage(player, 10 + chapter * 10);
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

function login(name, { at = [3222, 3218, 0], setup }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  player.getSession().setPlayer(player);
  player.setLocation(new core.Location(...at));
  setup?.(player);
  World.getAddPlayerQueue().push(player);
  ticks(1);
  assert.ok(player.isRegistered(), "logged in");
  PM.emitPlayerLogin({ player, username: name });
  ticks(2);
  return player;
}

function logout(player) {
  player.requestLogout();
  for (let i = 0; i < 40 && player.isRegistered(); i++) ticks(1);
  assert.equal(player.isRegistered(), false, "logged out");
}

/** The case's NPCs in the world for `player`, by id. */
const owned = (player, ids) => World.getNpcsOwnedBy(player).map((npc) => npc.getId()).filter((id) => ids.includes(id)).sort((a, b) => a - b);

function openGolemDoor(player) {
  const object = new core.GameObject(core.ObjectIdentifiers.DOOR_246, new core.Location(3364, 9543, 0), 0, 0, null);
  PM.emitCustomEvent("door:toggle", { player, object, objectId: object.getId(), handled: false });
}

function offerRawChicken(player) {
  player.getInventory().adds(core.ItemIdentifiers.RAW_CHICKEN, 1);
  const object = new core.GameObject(core.ObjectIdentifiers.CHICKEN_SHRINE, new core.Location(2453, 4477, 0), 10, 0, null);
  PM.emitItemOnObject({ player, object, objectId: object.getId(), location: { x: 2453, y: 4477, z: 0 },
    itemId: core.ItemIdentifiers.RAW_CHICKEN, item: new core.Item(core.ItemIdentifiers.RAW_CHICKEN, 1), slot: 0, handled: false });
}

function openVaultDoor(player) {
  const object = new core.GameObject(core.ObjectIdentifiers.VAULT_DOOR_2, new core.Location(3511, 2970, 0), 10, 0, null);
  PM.emitObjectInteraction({ player, object, objectId: object.getId(), option: "Enter", clickType: 1, location: { x: 3511, y: 2970, z: 0 }, handled: false });
}

const SOTE = "quest.song_of_the_elves.";
/** ids: every NPC the case places; act: what the player does once logged in; wait: ticks until they stand there;
 * soonest: every random wait at its shortest. */
const CASES = [
  { name: "The Writing's on the Wall: Hudson, Breiman, Campter and Betty before the start", ids: [16861, 16866, 16871, 16850] },
  { name: "Dream Mentor: Bird's-Eye Jack", ids: [3472], setup: (p) => quest("dream_mentor").setStage(p, 20) },
  { name: "Dream Mentor: the dream's opponent", ids: [3473], at: [1824, 5156, 2], setup: (p) => quest("dream_mentor").setStage(p, 26) },
  { name: "Lunar Diplomacy: Jack in the cove", ids: [3861], setup: (p) => quest("lunar_diplomacy").setStage(p, 30) },
  { name: "Lunar Diplomacy: Jack at Lunar Isle", ids: [3861], setup: (p) => quest("lunar_diplomacy").setStage(p, 130) },
  { name: "The Blood Moon Rises: Ivan Strom", ids: [15855], setup: (p) => quest("the_blood_moon_rises").setStage(p, 80) },
  { name: "The Final Dawn: the crypt's wave", ids: [14401, 14401, 14401, 14401], setup: (p) => quest("the_final_dawn").setStage(p, 47) },
  { name: "Spirits of the Elid: a golem", ids: [4743], at: [3364, 9542, 0], act: openGolemDoor, setup: (p) => quest("spirits_of_the_elid").setStage(p, 27) },
  { name: "The Frozen Door: the messenger", ids: [11287], soonest: true, wait: 105, setup: (p) => quest("desert_treasure_i").setStage(p, quest("desert_treasure_i").completionValue) },
  { name: "Recipe for Disaster: the frozen council and the Evil Chicken", ids: [4847, 4849, 1870], at: [2453, 4476, 0], act: offerRawChicken,
    setup: (p) => { quest("recipe_for_disaster").setStage(p, 4); p.setAttribute("recipe-for-disaster:amik-state", 1); } },
  { name: "Song of the Elves: Arianwyn in Lletya", ids: [9014], at: [2352, 3172, 0], setup: sote(13) },
  { name: "Song of the Elves: Baxtorian and Lady Kelyn in Lletya", ids: [8808, 8913], at: [2352, 3172, 0],
    setup: (p) => { sote(16)(p); p.setAttribute(`${SOTE}ithell-statue`, true); } },
  { name: "Song of the Elves: Lady Ffion at the pass", ids: [8910], at: [2311, 3213, 0],
    setup: (p) => { sote(16)(p); p.setAttribute(`${SOTE}meilyr-clue`, 5); } },
  { name: "Song of the Elves: Ysgawyn in the clearing", ids: [8814], at: [2256, 3167, 0],
    setup: (p) => { sote(14)(p); p.setAttribute(`${SOTE}ysgawyn-track-step`, 7); } },
  { name: "Song of the Elves: the hermit", ids: [8906], at: [2278, 3094, 0],
    setup: (p) => { sote(14)(p); p.setAttribute(`${SOTE}hefin-clue-heard`, true); } },
  { name: "Desert Treasure II: the Mysterious Figure at the vault door", ids: [12298], at: [3511, 2972, 0], act: openVaultDoor, wait: 4,
    setup: (p) => { quest("desert_treasure_ii").setStage(p, 7); p.getInventory().adds(core.ItemIdentifiers.VARDORVIS_MEDALLION, 1); } },
];

for (const entry of CASES) {
  test(`${entry.name}: gone after a logout, one set after a relog, another player's stay`, (t) => {
    if (entry.soonest) t.mock.method(Math, "random", () => 0);
    const expected = [...entry.ids].sort((a, b) => a - b);
    const enter = (name) => {
      const player = login(name, entry);
      entry.act?.(player);
      ticks(entry.wait ?? 2);
      return player;
    };
    const name = `questnpc${next++}`;
    let player = enter(name);
    const other = enter(`questnpc${next++}`);
    assert.deepEqual(owned(player, expected), expected, "placed for the player");
    for (let relog = 0; relog < 2; relog++) {
      logout(player);
      assert.deepEqual(owned(player, expected), [], "left with the player");
      assert.deepEqual(owned(other, expected), expected, "the other player's stay");
      player = enter(name);
      assert.deepEqual(owned(player, expected), expected, "one set after the relog");
    }
    logout(player);
    logout(other);
  });
}

test("Monkey Madness II: Kruk's remains, an object of the player's own, go too", () => {
  const remains = (player) => core.ObjectManager.objectsAt(new core.Location(2535, 9213, 1))
    .filter((object) => object.getId() === 28675 && object.getOwner() === player).length;
  const atKruk = { setup: (p) => quest("monkey_madness_ii").setStage(p, 66) };
  const player = login(`questnpc${next++}`, atKruk);
  const other = login(`questnpc${next++}`, atKruk);
  assert.deepEqual([remains(player), remains(other)], [1, 1]);
  logout(player);
  assert.deepEqual([remains(player), remains(other)], [0, 1]);
  logout(other);
});
