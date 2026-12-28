// Who may bring a pet in (Wiki, Pet: updates of 16 and 23 September 2026; rsprox 241/900064 ticks 729 and 739): real
// players, pets and packets at each entrance. The pets are dropped from the pack, as a player does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
h.key = "troubled_tortugans";

const INVENTORY = 149 << 16;
let ids, Hidden, Shared, BaLobby, baData;

before(async () => {
  await h.setup([[2676, 3170], [2809, 3193], [2441, 3090], [3765, 3899], [3271, 2463], [2534, 3570], [2657, 2639], [3732, 10281], [2196, 2842]], { definitions: true });
  ids = h.core.ItemIdentifiers;
  Hidden = require("../plugins/npcs/pets/Hidden.Pets");
  Shared = require("../plugins/minigames/fishingtrawler/Shared.FishingTrawler");
  BaLobby = require("../plugins/minigames/barbarianassault/Lobby.BarbarianAssault");
  baData = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");
});
after(() => h.teardown());

const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const texts = (f) => f.messages.map(({ text }) => text);
const pet = (f) => f.player.getAttribute("pets:current");
const coins = (f) => f.player.getInventory().getAmount(ids.COINS);
const dropPet = (f, itemId) => f.connection.dispatch([{ type: "inventory_action", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: INVENTORY, option: "Drop", optionIndex: 5 }]);
/** A player at `at` whose pet, if any, was dropped there. */
async function visitor(t, at, petItem = null, done = []) {
  const f = h.actor(t, { at, stage: 2, done });
  h.ticks(f, 2);
  if (petItem === null) return f;
  f.player.getInventory().add(new h.core.Item(petItem, 1), false);
  await dropPet(f, petItem);
  h.ticks(f, 3);
  assert.equal(pet(f)?.isRegistered(), true, "the pet is out");
  t.after(() => { const npc = pet(f); if (npc) h.core.World.getNpcs().remove(npc); });
  return f;
}
async function click(f, id, [x, y], ticks = 10, clickType = 1) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  h.ticks(f, ticks);
}
function wear(f, slot, id) { f.player.getEquipment().setItem(h.core.Equipment[slot], new h.core.Item(id, 1)); }
const CAT = () => ids.PET_CAT, DOG = () => ids.PUG_PUPPY, ONE_OFF = () => ids.OLMLET;

const PLANK = [4977, [2675, 3170]], DOCK = [2676, 3170, 0];
const aboard = (f) => tile(f)[2] === 1;

test("the trawler's gangplank turns a dog and a cat away, each with its line, and lets a one-off pet aboard", async (t) => {
  for (const [item, line] of [
    [DOG(), "You can't take that follower on the trawler. It might get wet."],
    [CAT(), "You cannot take a cat out on the trawler. What if it were to fall in the sea?"],
  ]) {
    const f = await visitor(t, DOCK, item);
    await click(f, ...PLANK);
    assert.equal(aboard(f), false);
    assert.ok(texts(f).includes(line), texts(f).join(" / "));
  }
  for (const item of [null, ONE_OFF()]) {
    const f = await visitor(t, DOCK, item);
    await click(f, ...PLANK);
    assert.equal(aboard(f), true, `boards with ${item}`);
  }
});

test("a save from inside with a cat out logs in there, keeps the one cat, hidden, and can leave with it", async (t) => {
  const f = await visitor(t, [3271, 2463, 0], CAT());
  f.player.moveTo(new h.core.Location(3288, 8868, 1));
  f.player.setNeedsPlacement(false);
  h.ticks(f, 3);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const g = h.actor(t, { at: [3288, 8868, 1], stage: 2, done: [] });
  PlayerSave.fromPlayer(f.player).applyToPlayer(g.player);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  g.player.setNeedsPlacement(false);
  const npc = pet(g);
  t.after(() => h.core.World.getNpcs().remove(npc));
  const cycle = () => { h.tick(g); npc.setNeedsPlacement(false); npc.process(); };
  for (let i = 0; i < 4; i++) cycle();
  assert.deepEqual([tile(g), npc.isRegistered(), npc.isVisible()], [[3288, 8868, 1], true, false]);
  await g.connection.dispatch([{ type: "object_option", id: 57903, x: 3284, y: 8868, clickType: 1 }]);
  for (let i = 0; i < 15; i++) cycle();
  assert.deepEqual([tile(g), pet(g) === npc, npc.isVisible()], [[3271, 2463, 0], true, true]);
  assert.equal(g.player.getInventory().getAmount(CAT()), 0);
});
const HUT = [2809, 3193, 0], HUT_LADDER = [3617, [2809, 3194]];

test("Brimhaven's ladder turns a cat away before it takes the fee, and lets a one-off pet down", async (t) => {
  const place = h.core.MapObjects.mapObjects.inArea(2800, 3185, 2816, 3200, 0).find((o) => o.getId() === 3617).getLocation();
  const ladder = [HUT_LADDER[0], [place.getX(), place.getY()]];
  const f = await visitor(t, HUT, CAT());
  f.player.getInventory().add(new h.core.Item(ids.COINS, 1000), false);
  const said = await h.converse(f, () => h.clickObject(f, ...ladder));
  assert.deepEqual(said.map((line) => line.split(": ").slice(1).join(": ")), ["Squawk!", "Oi matey! No followers allowed in the arena!"]);
  assert.equal(coins(f), 1000);
  assert.notEqual(tile(f)[2], 3);

  const g = await visitor(t, HUT, ONE_OFF());
  g.player.setAttribute(require("../plugins/minigames/brimhavenagilityarena/Shared.BrimhavenAgilityArena").PAID_ATTRIBUTE, true);
  await click(g, ...ladder);
  assert.equal(tile(g)[2], 3, "down in the arena");
});

test("Castle Wars' portals turn a cat away as they do a pet in the pack, and let a one-off pet in", async (t) => {
  const { LOBBY_TEAMS } = require("../plugins/minigames/castlewars/Data.CastleWars")(h.core);
  const portal = h.core.MapObjects.mapObjects.inArea(2430, 3080, 2450, 3100, 0).find((o) => o.getId() in LOBBY_TEAMS);
  const at = [portal.getLocation().getX(), portal.getLocation().getY()];
  for (const [item, line, inside] of [
    [CAT(), "You can't take non-combat items into the arena.", false],
    [DOG(), "You can't take non-combat items into the arena.", false],
    [ONE_OFF(), null, true],
  ]) {
    const f = await visitor(t, [2441, 3090, 0], item);
    await click(f, portal.getId(), at, 25);
    assert.equal(tile(f)[1] > 9000, inside, `${item}: ${tile(f)} ${texts(f)}`);
    if (line) assert.ok(texts(f).includes(line));
  }
});

test("the dive at Fossil Island turns a cat away and takes a one-off pet", async (t) => {
  const boat = h.core.MapObjects.mapObjects.inArea(3755, 3890, 3775, 3910, 0).find((o) => o.getId() === h.core.ObjectIdentifiers.ROWBOAT_12);
  const at = [boat.getLocation().getX(), boat.getLocation().getY()];
  const dive = h.core.ObjectDefinition.forId(boat.getId()).getInteractions?.().indexOf("Dive") + 1 || 2;
  const refusal = "Your pet will not budge towards the water.";
  const f = await visitor(t, [3764, 3899, 0], CAT());
  wear(f, "AMULET_SLOT", ids.MEDALLION_OF_THE_DEEP);
  await click(f, boat.getId(), at, 12, dive);
  assert.equal(tile(f)[2], 0);
  assert.deepEqual(texts(f).filter((text) => text === refusal), [refusal]);

  const g = await visitor(t, [3764, 3899, 0], ONE_OFF());
  wear(g, "AMULET_SLOT", ids.MEDALLION_OF_THE_DEEP);
  await click(g, boat.getId(), at, 12, dive);
  assert.deepEqual(tile(g), [3732, 10281, 1]);
});

test("the Coral Nurseries' steps turn a dog away, after the diving gear, and take a one-off pet", async (t) => {
  const steps = [57904, [3272, 2463]], line = "Your pet has no interest in diving.";
  const f = await visitor(t, [3271, 2463, 0], DOG());
  await click(f, ...steps);
  assert.equal(texts(f).includes(line), false, "the gear first");
  wear(f, "AMULET_SLOT", ids.MEDALLION_OF_THE_DEEP);
  await click(f, ...steps);
  assert.ok(texts(f).includes(line), texts(f).join(" / "));
  assert.deepEqual(tile(f), [3271, 2463, 0]);

  const g = await visitor(t, [3271, 2463, 0], ONE_OFF());
  wear(g, "AMULET_SLOT", ids.MEDALLION_OF_THE_DEEP);
  await click(g, ...steps);
  assert.deepEqual(tile(g), [3288, 8868, 1]);
});

const OUTPOST = [2534, 3570, 0];
const BARBARIANS = "The barbarians don't want you to take your follower in.";
/** Commander Connad's menu, opened at the ladder, answered with the first role. */
async function joinTeam(f) {
  const ladder = h.core.MapObjects.mapObjects.inArea(2514, 3554, 2548, 3586, 0).find((o) => o.getId() === baData.OBJECT.ENTRY_LADDER).getLocation();
  await h.clickObject(f, baData.OBJECT.ENTRY_LADDER, [ladder.getX(), ladder.getY()]);
  await h.choose(f, h.MultiChatboxPrompt.getPending(f.player).options.find((option) => /^\w+ \(\d\/\d\)$/.test(option)));
  h.ticks(f, 2);
}

test("Barbarian Assault takes no cat on a team, and a one-off pet's owner joins", async (t) => {
  const f = await visitor(t, OUTPOST, CAT()), g = await visitor(t, OUTPOST, ONE_OFF());
  t.after(() => { for (const { player } of [f, g]) if (BaLobby.inQueue(player)) BaLobby.leave(player); });
  await joinTeam(f);
  assert.equal(BaLobby.inQueue(f.player), false);
  assert.ok(texts(f).includes(BARBARIANS));
  await joinTeam(g);
  assert.equal(BaLobby.inQueue(g.player), true, texts(g).join(" / "));
});
test("the drift net cavern: the pet stays hidden on the way in and out, with one line, and after a login inside", async (t) => {
  const Drift = require("../plugins/skills/hunter/DriftNets.Hunter");
  const lines = (f) => texts(f).filter((text) => text === Hidden.HIDDEN_LINE).length;
  const cycle = (f, n = 3) => Array.from({ length: n }, () => {
    h.tick(f);
    pet(f).setNeedsPlacement(false);
    pet(f).process();
    return pet(f).isVisible();
  });
  const diver = (f) => {
    for (const skill of [h.core.Skill.HUNTER, h.core.Skill.FISHING]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    Drift.state(f.player).until = -1;
  };
  const f = await visitor(t, [3764, 3899, 0], ONE_OFF(), ["bone_voyage"]);
  diver(f);
  f.player.moveTo(new h.core.Location(3730, 10294, 1));
  f.player.setNeedsPlacement(false);
  cycle(f);
  Drift.enter(f.player);
  assert.ok(f.player.getPrivateArea(), "in a cavern of their own");
  f.player.setNeedsPlacement(false);
  assert.deepEqual([cycle(f), lines(f)], [[false, false, false], 1]);

  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const g = h.actor(t, { at: [3737, 10299, 1], stage: 2, done: ["bone_voyage"] });
  PlayerSave.fromPlayer(f.player).applyToPlayer(g.player);
  g.player.setLocation(new h.core.Location(3737, 10299, 1));
  diver(g);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  g.player.setNeedsPlacement(false);
  t.after(() => { if (pet(g)) h.core.World.getNpcs().remove(pet(g)); });
  assert.ok(g.player.getPrivateArea(), "back in it");
  assert.equal(pet(g)?.isRegistered(), true);
  assert.deepEqual([cycle(g).slice(1), lines(g)], [[false, false], 1]);
  assert.equal(Drift.exit({ player: g.player }), true);
  g.player.setNeedsPlacement(false);
  assert.deepEqual([cycle(g), lines(g)], [[false, false, false], 1]);
  g.player.moveTo(new h.core.Location(3764, 3899, 0));
  g.player.setNeedsPlacement(false);
  assert.deepEqual([cycle(g).at(-1), pet(g).isRegistered(), lines(g)], [true, true, 1]);
});

test("Pest Control: a cat at the gangplank and a pet dropped on the lander each open the recorded message box", async (t) => {
  // rsprox 237/04031 ticks 101 and 53.
  const board = (f) => h.converse(f, () => click(f, 14315, [2658, 2639]));
  const fighter = async (item) => {
    const f = await visitor(t, [2657, 2639, 0], item);
    for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 70, false).setCurrentLevel(h.core.Skill[skill], 70, false);
    return f;
  };
  const f = await fighter(CAT());
  assert.deepEqual(await board(f), ["StatementDialogue: You cannot enter the lander with a follower."]);
  assert.deepEqual(tile(f), [2657, 2639, 0]);

  const g = await fighter(null);
  await board(g);
  assert.deepEqual(tile(g), [2661, 2639, 0], "on the lander");
  g.player.setNeedsPlacement(false);
  g.player.getInventory().add(new h.core.Item(ONE_OFF(), 1), false);
  const said = await h.converse(g, () => dropPet(g, ONE_OFF()));
  assert.deepEqual(said, ["StatementDialogue: Your follower hides in your pack, this is too violent an area for it."]);
  assert.equal(pet(g) == null, true);
  assert.equal(g.player.getInventory().getAmount(ONE_OFF()), 1);
});

test("a pet in the pack is turned away at the trawler, Fossil Island's water and Barbarian Assault", async (t) => {
  const carrying = async (at, item) => {
    const f = await visitor(t, at);
    f.player.getInventory().add(new h.core.Item(item, 1), false);
    return f;
  };
  // rsprox 241/900064 ticks 739, 742 and 745, a puppy.
  for (const [item, line] of [
    [DOG(), "You can't take a follower out on the trawler. It might get wet."],
    [ONE_OFF(), "You can't take a follower out on the trawler. It might get wet."],
    [CAT(), "You cannot take a cat out on the trawler. What if it were to fall in the sea?"],
  ]) {
    const f = await carrying(DOCK, item);
    await click(f, ...PLANK);
    assert.equal(aboard(f), false);
    assert.ok(texts(f).includes(line), texts(f).join(" / "));
    assert.equal(f.player.getInventory().getAmount(item), 1);
  }

  const boat = h.core.MapObjects.mapObjects.inArea(3755, 3890, 3775, 3910, 0).find((o) => o.getId() === h.core.ObjectIdentifiers.ROWBOAT_12);
  const diver = await carrying([3764, 3899, 0], ONE_OFF());
  wear(diver, "AMULET_SLOT", ids.MEDALLION_OF_THE_DEEP);
  await click(diver, boat.getId(), [boat.getLocation().getX(), boat.getLocation().getY()], 12, 2);
  assert.equal(tile(diver)[2], 0);
  assert.ok(texts(diver).includes("Your pet tries to get out of your pack as you near the water."), texts(diver).join(" / "));

  const f = await carrying(OUTPOST, ONE_OFF());
  t.after(() => BaLobby.leave(f.player));
  await joinTeam(f);
  assert.equal(BaLobby.inQueue(f.player), false);
  assert.ok(texts(f).includes(BARBARIANS));
});
