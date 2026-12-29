// Run after `yarn build`: node --test tests/quest-floor-items-own-copy.test.cjs
// A quest that lays an item on the floor for one player looked for one already lying there and also found another
// player's, which an ordinary player can't see (untradeable) and an Ironman can't take: the next player got none.
// Live keeps them apart: Tanya's sigil and bones are the player's own (rsprox.com, rev 243, normal worlds,
// 6fda120df59944eb819955286a075c63@4259, db1de8c79abf40dcbc4a6e81251646b3@13916), the warlord's orbs too (rev 242,
// bdc5aca34f664dc28e6c6d86b05183b4@2068), and in The Blood Moon Rises each player has their own copy of the castle and
// the town (rsprox 239/4288 t11416, t14599). Four other quest items are ordinary spawns there; see the last tests.
// Real clicks, logins and ground-item ticks. Three players come one after another, the third an Ironman, the second
// once the first one's item has gone public.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let core, I, L;
before(async () => {
  await h.setup([[2748, 3577], [2352, 5096], [2745, 5115], [3307, 9376], [2615, 3321], [2763, 3276], [1646, 3093], [2720, 4885], [2721, 4911], [2457, 3302], [2506, 3258],
    [2433, 7416], [2573, 7395], [2312, 7414], [2337, 7365], [2524, 7378], [2471, 7384], [2527, 7368], [2439, 7388], [2603, 7847], [2588, 7816], [2619, 7812]],
  { definitions: true });
  core = h.core; I = core.ItemIdentifiers; L = core.Location;
  new (require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader").GroundItemSpawnDefinitionLoader)().load();
});
after(() => h.teardown());

const floor = () => core.ItemOnGroundManager;
const pass = (ticks) => { for (let i = 0; i < ticks; i++) { core.World.processCycle++; floor().process(); } };
const lying = (id, at) => core.World.getItems().filter((s) => s.getItem().getId() === id && !s.isPendingRemoval() && s.getPosition().equals(new L(...at)));
const own = (f, id, at) => lying(id, at).filter((s) => s.getOwner() === f.player.getUsername() && floor().canSee(f.player, s)).length;
const login = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); h.PM.updatePlayerZones(f.player); h.ticks(f, 2); };
const walkTo = (f, at) => { f.player.setLocation(new L(...at)); h.PM.updatePlayerZones(f.player); h.tick(f); };
const clear = () => { for (const stack of [...core.World.getItems()]) if (stack.getOwner()) floor().deregister(stack); pass(1); };

/**
 * The quest, how its player stands there, what brings the item (`arrive`) and what then lies there for them. `lasts`: the
 * ticks after which each item is gone, without having gone public.
 */
async function everyoneGetsTheirOwn(t, { quest, player, arrive, items, comesBack = arrive, lasts = null }) {
  t.after(clear);
  const visit = async (mode) => {
    h.key = quest;
    const f = h.actor(t, { done: [], ...player });
    if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
    await arrive(f);
    return f;
  };
  const has = (f, who) => { for (const [id, at] of items()) assert.equal(own(f, id, at), 1, `${who}: item ${id} at ${at}`); };
  const first = await visit();
  has(first, "the first player");
  pass(floor().PUBLIC_REVEAL_DELAY + 1);
  const second = await visit();
  has(second, "the second player");
  const third = await visit("ironman");
  has(third, "an Ironman after them");
  let passed = 0;
  for (const [i, ticks] of [...(lasts ?? []).entries()].sort((one, other) => one[1] - other[1])) {
    const [id, at] = items()[i], theirs = lying(id, at).find((s) => s.getOwner() === third.player.getUsername());
    pass(ticks - 1 - passed);
    assert.deepEqual([own(third, id, at), theirs.getState()], [1, core.GroundItemState.SEEN_BY_PLAYER], `${id}: theirs alone to the end`);
    pass(2);
    assert.equal(own(third, id, at), 0, `${id}: gone after ${ticks} ticks`);
    passed = ticks + 1;
  }
  if (comesBack) {
    pass(floor().PUBLIC_REVEAL_DELAY + 1); // the second player's own went public too: still one
    await comesBack(second);
    has(second, "the second player, back again");
    clear();
    await comesBack(second);
    has(second, "the second player, back once it has gone");
  }
}

for (const [name, attribute, from, tile, item] of [
  ["Shadow", "desert-treasure-i:shadow-killed", [2715, 5115, 0], [2745, 5115, 0], "SHADOW_DIAMOND"],
  ["Smoke", "desert-treasure-i:smoke-killed", [3300, 9376, 0], [3307, 9376, 0], "SMOKE_DIAMOND"],
]) test(`Desert Treasure I: a lost ${name} Diamond is back where its warrior fell`, (t) => everyoneGetsTheirOwn(t, {
  quest: "desert_treasure_i", player: { at: from, stage: 11, attributes: { [attribute]: 1 } },
  arrive: (f) => { walkTo(f, from); login(f); walkTo(f, [tile[0] - 1, tile[1], 0]); }, items: () => [[I[item], tile]],
}));

test("Sea Slug: the torch Bailey drops for a full pack", (t) => everyoneGetsTheirOwn(t, {
  quest: "sea_slug", player: { at: [2764, 3276, 0], stage: 6, items: Array(28).fill(1511) },
  arrive: async (f) => {
    await h.talk(f, h.spawn(f, 5066, [2763, 3276, 0]));
    for (let i = 0; i < 40 && h.shown(f) && !f.said.some(({ text }) => /dropped to the ground/.test(text)); i++) await h.continueLine(f);
    h.ticks(f, 2);
  },
  items: () => [[I.UNLIT_TORCH, [2764, 3276, 0]]], comesBack: null, // the next lies where they stand
}));

test("Shadow of the Storm: Tanya's sigil and bones", (t) => everyoneGetsTheirOwn(t, {
  quest: "shadow_of_the_storm",
  player: { at: [2720, 4885, 2], stage: 90, done: ["the_golem", "demon_slayer"], attributes: { "quest.shadow_of_the_storm.helpers": 1 << 7 } },
  arrive: async (f) => {
    h.ticks(f, 2);
    await h.dispatch(f, { type: "object_option", id: 10251, x: 2719, y: 4883, clickType: 1 });
    h.ticks(f, 22);
    assert.equal(h.stage(f), 100, "she is dead");
  },
  items: () => [[I.DEMONIC_SIGIL, [2722, 4905, 0]], [I.BONES, [2722, 4905, 0]]], lasts: [1000, 50], comesBack: null, // she dies once
}));

test("Tree Gnome Village: the orbs of protection where the warlord falls, and the talk about them", (t) => everyoneGetsTheirOwn(t, {
  quest: "tree_gnome_village", player: { at: [2457, 3303, 0], stage: 7 },
  arrive: async (f) => {
    await h.talk(f, h.spawn(f, 4971, [2457, 3302, 0]));
    for (let i = 0; i < 12 && !/^Ha, you really think you stand a chance/.test(h.shown(f)?.text ?? ""); i++) await h.continueLine(f);
    await h.continueLine(f);
    h.ticks(f, 2);
    const fighter = [...core.World.getNpcs()].find((npc) => npc?.getId?.() === 7622 && npc.getOwner() === f.player);
    f.npcs.push(fighter);
    const blow = new core.HitDamage(999, core.HitMask.RED).setSource(f.player);
    fighter.getCombat().addDamage(f.player, 999);
    fighter.getCombat().getHitQueue().addPendingDamage([blow]);
    for (let i = 0; i < 12 && h.stage(f) === 7; i++) { fighter.process(); h.tick(f); }
    h.ticks(f, 3);
    assert.match(h.shown(f)?.text ?? "", /^As the warlord falls to the ground.*You spot the orbs of protection among his remains\.$/);
  },
  items: () => [[I.ORBS_OF_PROTECTION, [2457, 3302, 0]]], lasts: [200], comesBack: null, // he falls once
}));

test("Tree Gnome Village: the chest's orb, with no room in the pack", (t) => everyoneGetsTheirOwn(t, {
  quest: "tree_gnome_village", player: { at: [2506, 3258, 1], stage: 5, items: Array(28).fill(1511) },
  arrive: async (f) => {
    const chest = (id, clickType) => h.dispatch(f, { type: "object_option", id, x: 2506, y: 3259, clickType });
    await chest(2183, 1);
    h.ticks(f, 5);
    await h.clickObject(f, 2182, [2506, 3259]);
    await h.continueLine(f);
    await chest(2182, 2); // shut again for the next player: the map is shared
    h.ticks(f, 5);
  },
  items: () => [[I.ORB_OF_PROTECTION, [2506, 3258, 1]]], comesBack: null,
}));

const Q = "quest.the_blood_moon_rises.";
const LABORATORY = 42, EXPLOSIVE_ROOM = 28;
for (const [name, at, items, { room = null, storey = 1, pack = () => [] } = {}] of [
  ["the full moon key and the jerky in the library", [2434, 7414, 0], () => [[I.FULL_MOON_KEY, [2433, 7416, 0]], [I.MYSTERIOUS_JERKY, [2433, 7415, 0]]]],
  ["the gibbous moon key in the prison", [2573, 7397, 0], () => [[I.GIBBOUS_MOON_KEY, [2573, 7395, 0]]]],
  ["the syringe barrel in the kitchen", [2312, 7414, 0], () => [[I.SYRINGE_BARREL, [2315, 7418, 0]]]],
  ["the poem and the jerky in the dining room", [2340, 7364, 0], () => [[I.POEM_SCROLL, [2337, 7365, 0]], [I.MYSTERIOUS_JERKY, [2353, 7362, 0]]]],
  ["the lab notes", [2524, 7380, 0], () => [[I.LAB_NOTES, [2524, 7378, 0]]], { room: LABORATORY, storey: 2 }],
  ["the skull in Ranis' parlour", [2471, 7382, 0], () => [[I.ORNATE_SKULL, [2471, 7384, 0]]]],
  ["the dagger and the note of the gibbous puzzle", [2525, 7367, 0], () => [[I.ANCESTRAL_DAGGER, [2527, 7368, 0]], [I.GRID_NOTE_2, [2522, 7366, 0]]]],
  ["the explosive barrel", [2440, 7387, 0], () => [[I.EXPLOSIVE_BARREL, [2439, 7388, 0]]], { room: EXPLOSIVE_ROOM, pack: () => [I.TINDERBOX] }],
]) test(`The Blood Moon Rises: ${name}`, (t) => everyoneGetsTheirOwn(t, {
  quest: "the_blood_moon_rises",
  player: { at, stage: 40, items: pack(), attributes: { [`${Q}castle-native-stage`]: 78, [`${Q}castle-floor`]: storey, [`${Q}castle-room`]: room,
    [`${Q}castle-story`]: { defeated: ["kitchen-sanguidae-west", "kitchen-sanguidae-north", "kitchen-sanguidae-south", "kitchen-sanguidae"], prisonersFound: true, bookPuzzleComplete: true, ranisParlourEmblemPlaced: true } } },
  arrive: login, items,
}));

test("The Blood Moon Rises: the skull in Ranis' parlour counts one kept in the bank, not its placeholder", (t) => {
  t.after(clear);
  const visit = (amount) => {
    h.key = "the_blood_moon_rises";
    const f = h.actor(t, { done: [], at: [2471, 7382, 0], stage: 40, attributes: { [`${Q}castle-native-stage`]: 78, [`${Q}castle-floor`]: 1,
      [`${Q}castle-story`]: { ranisParlourEmblemPlaced: true } } });
    if (amount !== null) f.player.getBank(0).getItems()[0] = new core.Item(I.ORNATE_SKULL, amount);
    login(f);
    return own(f, I.ORNATE_SKULL, [2471, 7384, 0]);
  };
  assert.deepEqual([visit(null), visit(0), visit(1)], [1, 1, 0], "none kept, a placeholder, one in the bank");
});

test("The Blood Moon Rises: the crank wheel, both key halves, the bucket, the trapdoor key and the old cog", (t) => everyoneGetsTheirOwn(t, {
  quest: "the_blood_moon_rises",
  player: { at: [2603, 7845, 0], stage: 50, attributes: { [`${Q}blood-hunt`]: { nativeStage: 86, chapelPuzzleSolved: true } } },
  arrive: (f) => { login(f); h.PM.emitPlayerProcess({ player: f.player }); h.ticks(f, 2); },
  items: () => [[I.CRANK_WHEEL, [2603, 7847, 0]], [I.TOOTH_HALF_OF_KEY_6, [2600, 7845, 0]], [I.LOOP_HALF_OF_KEY_6, [2588, 7816, 0]],
    [I.BUCKET, [2596, 7833, 0]], [I.TRAPDOOR_KEY, [2619, 7812, 0]], [I.OLD_COG, [2582, 7817, 0]]],
}));

test("getGroundItem: a player's own stack or nobody's, public or not; without a name, any public one", (t) => {
  t.after(clear);
  const [one, two] = [0, 1].map(() => { h.key = "tree_gnome_village"; return h.actor(t, { done: [], at: [2457, 3303, 0] }).player; });
  const tile = new L(2460, 3300, 0);
  const find = (name, id) => floor().getGroundItem(name, id, tile, null);
  for (const id of [I.ORBS_OF_PROTECTION, I.BONES]) { // untradeable, tradeable
    const theirs = floor().registerLocation(one, new core.Item(id, 1), tile);
    assert.equal(find(one.getUsername(), id), theirs, "their own, still private");
    assert.equal(find(two.getUsername(), id), null);
    assert.equal(find(null, id), null, "nobody's, but private");
    pass(floor().PUBLIC_REVEAL_DELAY + 1);
    assert.equal(find(one.getUsername(), id), theirs, "their own, now public");
    assert.equal(find(two.getUsername(), id), null, "public, but another player's");
    assert.equal(find(null, id), theirs);
    const mine = floor().registerLocation(two, new core.Item(id, 1), tile);
    assert.equal(find(two.getUsername(), id), mine, "past the other player's");
  }
  const spawn = new core.ItemOnGround(core.GroundItemState.SEEN_BY_EVERYONE, undefined, tile, new core.Item(I.POT, 1), false, -1, null, true);
  floor().register(spawn);
  t.after(() => floor().deregister(spawn));
  for (const name of [one.getUsername(), two.getUsername(), null]) assert.equal(find(name, I.POT), spawn, "a spawn counts for everybody");
});

// Live has these three as ordinary spawns, there for everybody and back at once: the paper (rsprox.com, rev 243,
// 98d1c65b50e24623ad49bce42a1a5eff@1552-1609), the slug (rev 243, d3dddfdc2fde4c52b7d5532df3f8f83e@1067-1276) and the
// three cages behind Jerico's house (rsprox 229/2785 t312; rev 243, 3dbbd0ed20244e8bbb768da411822849@440: taken and
// back in one tick; the Wiki's Pigeon cage: respawn 0). All normal worlds.
const worldTick = (f) => { h.tick(f); floor().process(); };
async function take(f, id, at) {
  const had = f.player.getInventory().getAmount(id);
  await f.connection.dispatch([{ type: "ground_item_action", itemId: id, x: at[0], y: at[1], option: "Take" }]);
  for (let i = 0; i < 8 && f.player.getInventory().getAmount(id) === had; i++) worldTick(f);
  worldTick(f);
  return f.player.getInventory().getAmount(id) - had;
}
for (const [name, quest, player, item, spots, times] of [
  ["King's Ransom: the scrap of paper", "kings_ransom", { at: [2747, 3580, 0], stage: 10, done: ["murder_mystery"] }, "SCRAP_PAPER", [[2746, 3580, 0]], 1],
  ["The Slug Menace: the dead sea slug", "the_slug_menace", { at: [2352, 5095, 0], stage: 3, attributes: { "the-slug-menace:stage-format": 1 } },
    "DEAD_SEA_SLUG", [[2352, 5096, 0]], 1],
  ["One Small Favour: five pigeon cages from three spots", "one_small_favour",
    { at: [2619, 3324, 0], stage: 245, attributes: { "one-small-favour:save-version": 3 } }, "PIGEON_CAGE", [3323, 3324, 3325].map((y) => [2618, y, 0]), 5],
]) test(`${name}: nobody's, and there for the next player at once`, async (t) => {
  t.after(clear);
  const id = I[item];
  const there = () => { for (const at of spots) assert.deepEqual(lying(id, at).map((s) => s.getOwner() ?? null), [null], `${at}`); };
  for (const mode of [null, null, "ironman"]) {
    h.key = quest;
    const f = h.actor(t, { done: [], ...player });
    if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
    login(f);
    there(); // the quest lays none of its own beside it
    for (let i = 0; i < times; i++) assert.equal(await take(f, id, spots[i % spots.length]), 1, `${mode ?? "ordinary"}, ${i + 1}`);
    there();
  }
});

for (const stage of [0, 10, 15, 40]) test(`King's Ransom, stage ${stage}: a second scrap of paper is refused (Wiki, Transcript:King's Ransom)`, async (t) => {
  t.after(clear);
  h.key = "kings_ransom";
  const f = h.actor(t, { at: [2747, 3580, 0], stage, done: ["murder_mystery"] });
  login(f);
  assert.equal(await take(f, I.SCRAP_PAPER, [2746, 3580, 0]), 1);
  assert.equal(await take(f, I.SCRAP_PAPER, [2746, 3580, 0]), 0);
  assert.equal(h.shown(f)?.text, "You already have that note.");
});

// rsprox 232/3128, a normal world: at stage 11 (t941) the house has a knife that is nobody's and no sack; from the climb in
// by the window (stage 16, t980) a knife and a sack are the player's own for 65534 ticks. There that is a copy of the house
// already; here the copy opens with the door (stage 18), and until then the player has the street's knife.
test("The Final Dawn: the knife in the house is an ordinary spawn, and every player has a sack of their own that stays", async (t) => {
  t.after(clear);
  const KNIFE = [1646, 3095, 0], SACK = [1645, 3091, 0], POTATO_SACK = 5424;
  const shared = (id, at) => lying(id, at).filter((s) => !s.getPrivateArea()).map((s) => s.getOwner() ?? null);
  for (const mode of [null, null, "ironman"]) {
    h.key = "the_final_dawn";
    const f = h.actor(t, { done: [], at: [1646, 3092, 0], stage: 11 });
    if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
    const me = f.player.getUsername();
    login(f);
    assert.deepEqual(shared(I.KNIFE, KNIFE), [null], "nobody's, before the quest brings the player here");
    assert.equal(shared(POTATO_SACK, SACK).includes(me), false);
    h.quest().setStage(f.player, 16);
    login(f);
    assert.deepEqual([shared(I.KNIFE, KNIFE), own(f, POTATO_SACK, SACK)], [[null], 1], "in by the window");
    pass(floor().DESPAWN_DELAY + 1);
    const sack = lying(POTATO_SACK, SACK).find((s) => s.getOwner() === me);
    assert.deepEqual([own(f, POTATO_SACK, SACK), sack?.getState()], [1, core.GroundItemState.SEEN_BY_PLAYER], "still there, still theirs alone");
    if (!mode) assert.equal(await take(f, I.KNIFE, KNIFE), 1);
    f.player.getInventory().deleteNumber(I.KNIFE, 1);
    h.quest().setStage(f.player, 18);
    login(f);
    assert.deepEqual([own(f, I.KNIFE, KNIFE), own(f, POTATO_SACK, SACK)], [1, 1], "in their own copy");
    // t980 and rsprox 237/1162 t8559: a bucket and cheese lie there too.
    assert.deepEqual([own(f, I.BUCKET, [1644, 3093, 0]), own(f, I.CHEESE, [1646, 3094, 0])], [1, 1], "in their own copy");
    for (let i = 0; i < 101; i++) worldTick(f); // the street's knife comes back
  }
});
