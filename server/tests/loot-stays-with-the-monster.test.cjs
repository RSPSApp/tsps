// Run after `yarn build`: node --test tests/loot-stays-with-the-monster.test.cjs
// What a monster of the open world leaves lies where it fell, in the open world, also for a killer who has gone into a
// private room (their house) before it has finished dying (docs/npc-drops.md). Every plugin loaded, a real house, the
// last hit through the hit queue and real World ticks. Supplied, not played: the accounts, their quest stages and the
// monsters' places.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { NpcIdentifiers: N } = require("../dist/util/NpcIdentifiers");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { PickupItemPacketListener } = require("../dist/net/packet/impl/PickupItemPacketListener");

const FIELD = [3240, 3290], WHIP = I.ABYSSAL_WHIP, BRIMSTONE_KEY = 23083;
/** Longer than any of the deaths. */
const SETTLED = 24;
let House;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  House = require("../plugins/skills/construction/House.Construction");
});

/** Their own house; its scene goes to no client here. */
function ownHouse(player) {
  const { createDefaultHouseSave } = require("../plugins/skills/construction/StorageState.Construction");
  player.setAttribute("construction:house", { ...createDefaultHouseSave(), owned: true });
  player.getSession().sendClientPacket = () => true;
}

/** A player beside a monster of the open world, with their own house. */
async function meet(t, id, { at = FIELD, ...setup } = {}) {
  const v = await bossVisit(t, { at, ...setup });
  ownHouse(v.player);
  t.after(() => House.releaseHouse(v.player, true));
  v.npc = v.core.NPC.create(id, new v.core.Location(at[0] + 1, at[1], at[2] ?? 0));
  v.npc.__skipDefaultRespawn = true;
  v.npc.getMovementQueue().setBlockMovement?.(true);
  v.core.World.getNpcs().add(v.npc);
  t.after(() => { if (v.npc.isRegistered()) v.core.World.getNpcs().remove(v.npc); });
  v.tick();
  assert.ok(v.npc.getPrivateArea() === null, "it stands in the open world");
  v.tile = v.npc.getLocation().clone();
  return v;
}

/** The floor items of `player`, or of `v`'s. */
const piles = (v, player = v.player) => [...v.core.World.getItems()].filter((pile) => pile.getOwner() === player.getUsername() && !pile.isPendingRemoval());
const ids = (list) => list.map((pile) => pile.getItem().getId());

function goHome(v, player = v.player) {
  assert.equal(House.enterHouse(player, false), true);
  assert.ok(player.getPrivateArea(), "in the house");
}

/** The last hit, with some to spare: an elite Black Knight takes 7 less from most. */
function lastHit(v) {
  v.core.CombatFactory.addPendingHit(new v.core.PendingHit(v.player, v.npc, v.core.CombatFactory.RANGED_COMBAT,
    { damage: v.npc.getHitpoints() + 20, delay: 0, rollAccuracy: false, experience: false }));
}

/** The last hit, home on the next tick, and the rest of the death. */
function killAndGoHome(v) {
  lastHit(v);
  v.until(() => v.npc.isDyingFunction(), 5, "it is dying");
  assert.equal(piles(v).length, 0, "nothing lies there yet");
  goHome(v);
  v.until(() => !v.npc.isRegistered(), SETTLED, "it is gone");
  v.tick();
  assert.ok(v.player.getPrivateArea(), "still at home");
}

function assertByTheMonster(v, list, what, tile = v.tile) {
  assert.ok(list.length > 0, `${what}: it left something`);
  for (const pile of list) {
    const name = `${what}: ${pile.getItem().getDefinition().getName()}`;
    assert.ok(pile.getPrivateArea() === null, `${name} lies in the open world`);
    assert.ok(pile.getPosition().equals(tile), `${name} lies at ${pile.getPosition()}`);
  }
}

/** Among a kill's drops, whatever the tables gave. */
function addWhip(v) {
  v.PM.createApi(`LootStays-${v.username}`).onCustomEvent("npc-drops:add", (event) => {
    if (event.player === v.player) event.drops.push({ itemId: WHIP, amount: 1 });
  });
}

test("a house tablet broken before the last hit: the loot lies by the monster, and its killer can come back for it", async (t) => {
  // The hit lands on each of the ticks around the arrival at home.
  for (const wait of [0, 1, 2, 3]) {
    const v = await meet(t, N.MAN, { inventory: ["Teleport to house"] });
    addWhip(v);
    v.input(() => v.clickItem(I.TELEPORT_TO_HOUSE, "Break"));
    v.ticks(wait);
    assert.ok(v.player.getPrivateArea() === null, `${wait} ticks after the tablet: not home yet`);
    lastHit(v);
    v.until(() => v.player.getPrivateArea(), 10, "home");
    v.until(() => !v.npc.isRegistered(), SETTLED, "it is gone");
    const whips = () => piles(v).filter((pile) => pile.getItem().getId() === WHIP);
    assert.equal(whips().length, 1, "one whip");
    assertByTheMonster(v, piles(v), `${wait} ticks after the tablet`);
    v.stand(v.tile);
    v.tick();
    assert.ok(v.player.getPrivateArea() === null, "back");
    v.input(() => PickupItemPacketListener.pickup(v.player, WHIP, v.tile.getX(), v.tile.getY()));
    v.ticks(2);
    assert.equal(v.player.getInventory().getAmount(WHIP), 1, "picked up");
    assert.equal(whips().length, 0);
  }
});

test("a Slayer key and everything else a listener adds lie there too", async (t) => {
  const v = await meet(t, N.ABYSSAL_DEMON);
  addWhip(v);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const api = v.PM.createApi(`LootStaysKey-${v.username}`);
  const on = (name, run) => api.onCustomEvent(name, (event) => { if (event.player === v.player) run(event); });
  on("slayer:always-on-task", (event) => { event.onTask = true; });
  // The key's roll is taken between these two: it always comes up.
  on("slayer:target-eligible", () => { if (v.npc.getHitpoints() <= 0) Math.random = () => 0; });
  on("slayer:keys-anywhere", (event) => { Math.random = random; event.masters.push(8); });
  killAndGoHome(v);
  assert.equal(ids(piles(v)).filter((id) => id === BRIMSTONE_KEY).length, 1, "one key");
  assertByTheMonster(v, piles(v), "with a key");
});

test("the loot of a monster in a private room lies in that room for a killer who is there, as before", async (t) => {
  const v = await meet(t, N.MAN);
  addWhip(v);
  const room = new v.core.PrivateArea([new v.core.Boundary(FIELD[0] - 10, FIELD[0] + 10, FIELD[1] - 10, FIELD[1] + 10, 0)]);
  room.enter(v.player);
  room.add(v.npc);
  lastHit(v);
  v.until(() => !v.npc.isRegistered(), SETTLED, "it is gone");
  const list = piles(v);
  assert.ok(ids(list).includes(WHIP));
  for (const pile of list) assert.ok(pile.getPrivateArea() === room && pile.getPosition().equals(v.tile));
});

// Monsters whose loot, or part of it, a plugin puts down itself. `item`: what must be among it; `cabbages`: what fills their pack.
const KILLS = {
  "a rat of Witch's Potion": { id: N.RAT_2, quests: { "Witch's Potion": 1 }, item: I.RATS_TAIL },
  "Grip of Heroes' Quest": { id: N.GRIP, quests: { "Heroes' Quest": 11 }, attributes: { "shield-of-arrav.gang": 2 }, item: I.GRIPS_KEYRING },
  "Jonny the Beard of Shield of Arrav": { id: N.JONNY_THE_BEARD, quests: { "Shield of Arrav": 3 }, attributes: { "shield-of-arrav:phoenix-task": true }, item: I.INTEL_REPORT },
  "an outlaw of What Lies Below": { id: N.OUTLAW, quests: { "What Lies Below": 10 }, item: I.RATS_PAPER },
  "a vyrewatch of A Night at the Theatre": { id: N.VYREWATCH_76, at: [3680, 9630], quests: { "A Night at the Theatre": 10 }, item: I.CRYPT_KEY },
  "the hooded monk of Priest in Peril": { id: N.MONK_OF_ZAMORAK_6, quests: { "Priest in Peril": 30 }, item: I.GOLDEN_KEY },
  "a gorak of Fairytale II": { id: N.GORAK, quests: { "Fairytale II - Cure a Queen": 65 }, item: I.GORAK_CLAWS },
  "a sorebones of The Great Brain Robbery": { id: N.SOREBONES, quests: { "The Great Brain Robbery": 16 } },
  "a big snake of Recipe for Disaster": { id: N.BIG_SNAKE, quests: { "Recipe for Disaster": 4 }, attributes: { "recipe-for-disaster:awowogei-stage": 20 }, item: I.SNAKE_CORPSE },
  "a skeleton of Olaf's Quest": { id: N.SKELETON_FREMENNIK, quests: { "Olaf's Quest": 70 } },
  "an elite Black Knight of While Guthix Sleeps": { id: 13463, quests: { "While Guthix Sleeps": 490 } },
  "Biohazard's sickest mourner, for a full pack": { id: 9230, at: [2550, 3327, 1], quests: { Biohazard: 6 }, cabbages: 28, item: I.KEY_2 },
  "a revenant": { id: N.REVENANT_IMP, at: [3213, 10191] },
  "Artio": { id: 11992, at: [1758, 11544] },
};

for (const [name, { id, at = FIELD, quests, attributes, cabbages = 0, item }] of Object.entries(KILLS)) {
  test(`${name}: what it leaves lies in the open world for a killer who has gone home`, async (t) => {
    const v = await meet(t, id, { at, quests, attributes });
    if (cabbages) v.player.getInventory().adds(I.CABBAGE, cabbages);
    killAndGoHome(v);
    const list = piles(v);
    if (item) assert.ok(ids(list).includes(item), `${name}: ${ids(list)}`);
    assertByTheMonster(v, list, name);
  });
}

test("Damis' shadow diamond lies where he fell for a player who has gone home, and still does when they come back", async (t) => {
  const v = await bossVisit(t, { at: [2700, 5090], quests: { "Desert Treasure I": 11 }, equipment: ["Ring of visibility"],
    attributes: { "desert-treasure-i:damis-first-killed": 1 } });
  ownHouse(v.player);
  t.after(() => House.releaseHouse(v.player, true));
  v.stand(new v.core.Location(2740, 5090, 0)); // his room: his second form comes
  v.ticks(3);
  v.npc = [...v.core.World.getNpcs()].find((npc) => npc?.getId?.() === N.DAMIS_2 && npc.getOwner?.() === v.player);
  assert.ok(v.npc, "Damis is there");
  lastHit(v);
  v.until(() => v.npc.isDyingFunction(), 5, "he is dying");
  v.tile = v.npc.getLocation().clone();
  goHome(v);
  v.until(() => !v.npc.isRegistered(), SETTLED, "he is gone");
  v.tick();
  const diamonds = () => piles(v).filter((pile) => pile.getItem().getId() === I.SHADOW_DIAMOND);
  assertByTheMonster(v, diamonds(), "Damis");
  const [his] = diamonds();
  v.stand(new v.core.Location(2700, 5090, 0));
  v.ticks(2);
  v.stand(new v.core.Location(2740, 5090, 0));
  v.ticks(3);
  assert.ok(diamonds().includes(his), "it still lies there");
});

test("a Zalcano golem's tephra lies in the open world for a player who has gone home", async (t) => {
  const v = await meet(t, 9051, { at: [3033, 6050] });
  v.npc.__zalFight = { golemKiller: () => v.player, golems: [] };
  // Only imbued tephra hurts it: its last hit is put in its queue.
  const { HitDamage, HitMask } = v.core;
  v.npc.getCombat().addDamage(v.player, v.npc.getHitpoints());
  v.npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(v.npc.getHitpoints(), HitMask.RED)]);
  v.until(() => v.npc.isDyingFunction(), 5, "it is dying");
  goHome(v);
  v.until(() => !v.npc.isRegistered(), SETTLED, "it is gone");
  assertByTheMonster(v, piles(v), "the golem");
});

test("a juvenile that dies of Guthix balance: its drop lies in the open world for a player who has gone home", async (t) => {
  const id = require("../dist/game/cache/CacheDefinitions").CacheDefinitions.getNpcId("burgh_vampire_juvenile_3");
  const v = await meet(t, id, { at: [3730, 3357], inventory: ["Guthix balance(4)"] });
  v.npc.setHitpoints(Math.floor(v.npc.getDefinition().getHitpoints() / 2));
  v.PM.emitCustomEvent("vampyres:hold", { player: v.player, npc: v.npc, held: false });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.1; // it dies
  const slot = v.player.getInventory().getItems().findIndex((item) => item?.getId() === I.GUTHIX_BALANCE_4_);
  v.input(() => UseItemPacketListener.itemOnNpc(v.player, v.core.Inventory.INTERFACE_ID, v.npc.getIndex(), I.GUTHIX_BALANCE_4_, slot));
  v.until(() => v.npc.isDyingFunction(), 10, "it is dying");
  goHome(v);
  v.until(() => !v.npc.isRegistered(), SETTLED, "it is gone");
  assertByTheMonster(v, piles(v), "the juvenile");
});

test("Maledictus: the emblem or totem and the dragon rolls lie by it, the supplies under the player at home", async (t) => {
  const v = await meet(t, 11246, { at: [3213, 10191] });
  killAndGoHome(v);
  const home = v.player.getPrivateArea();
  const [there, supplies] = [piles(v).filter((pile) => pile.getPrivateArea() !== home), piles(v).filter((pile) => pile.getPrivateArea() === home)];
  const half = Math.floor(v.npc.getSize() / 2);
  assertByTheMonster(v, there, "Maledictus", v.tile.clone().add(half, half));
  assert.ok(there.length >= 3, "the emblem or totem and two rolls");
  assert.ok(supplies.length > 0 && supplies.every((pile) => pile.getItem().getDefinition().getName().startsWith("Blighted")), "the supplies");
});

test("Scurrius: a helper's share lies by him for a helper who has gone home", async (t) => {
  const at = [3297, 9866];
  const v = await meet(t, 7221, { at });
  const helper = await bossVisit(t, { at });
  ownHouse(helper.player);
  t.after(() => House.releaseHouse(helper.player, true));
  v.npc.getCombat().addDamage(v.player, 300);
  v.npc.getCombat().addDamage(helper.player, 100);
  v.lethalHit(v.npc);
  v.until(() => v.npc.isDyingFunction(), 5, "he is dying");
  goHome(v, helper.player);
  v.until(() => !v.npc.isRegistered(), SETTLED, "he is gone");
  const middle = v.core.Projectile.centreOf(v.npc);
  assertByTheMonster(v, piles(v, helper.player), "the helper", middle);
  assertByTheMonster(v, piles(v), "the killer", middle);
});

test("the Kalphite Queen's tattered head lies by her for a player who has gone home", async (t) => {
  const v = await meet(t, N.KALPHITE_QUEEN_3, { at: [3480, 9495], attributes: { "boss:kalphite-queen:kills": 255 } });
  killAndGoHome(v);
  assert.ok(ids(piles(v)).includes(I.KQ_HEAD_TATTERED_));
  for (const pile of piles(v)) assert.ok(pile.getPrivateArea() === null, pile.getItem().getDefinition().getName());
});

test("the next clue of a kill step lies where the monster fell for a player who has gone home", async (t) => {
  const Trails = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  const Tiers = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
  const v = await meet(t, N.MAN);
  const tier = Tiers.byName.get("elite");
  const step = Trails.data(tier).steps.find((entry) => entry.target === "kill");
  const npc = v.core.NPC.create(step.npcIds[0], v.tile.clone());
  npc.__skipDefaultRespawn = true;
  v.core.World.getNpcs().remove(v.npc);
  v.core.World.getNpcs().add(npc);
  t.after(() => { if (npc.isRegistered()) v.core.World.getNpcs().remove(npc); });
  v.npc = npc;
  v.tick();
  v.player.getInventory().add(new v.core.Item(step.itemId, 1).setMetaValue(Trails.metaKey(tier),
    { version: 1, token: "test", revision: 0, completed: 0, length: 6, row: step.row, ...Trails.stepState(tier, step, Math.random) }), true);
  killAndGoHome(v);
  assert.ok(v.messages.some((line) => line.includes("You spot a new clue falling to the floor.")), "told");
  const clue = piles(v).filter((pile) => pile.getItem().getDefinition().getName().startsWith("Clue scroll (elite)"));
  assert.equal(clue.length, 1, "one clue");
  assertByTheMonster(v, clue, "the clue", npc.getLocation());
});
