// Run after `yarn build`: node --test tests/lost-items-placeholders.test.cjs
// A bank placeholder (the item's id at amount 0) is not the item: whoever gives an item only to players without one gives it then too,
// and doesn't while it is carried or banked. Real plugins, cache and Player.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => { await h.setup([[3208, 3214]]); });
after(() => h.teardown());

const plugin = (file) => require(`../plugins/${file}`);
const held = (player, name) => player.getInventory().getAmount(h.core.ItemIdentifiers[name]);

/** Whether `act` puts one more of the item in the pack. */
const gains = (name, act) => (player, t) => {
  const had = held(player, name);
  act(player, t);
  return held(player, name) > had;
};

/** Whether the NPC's talk takes the branch that hands the lost item over. */
const branch = (npc, page, stepId) => (player) => h.PM.emitNpcDialogueCondition({
  player, npc: null, npcId: h.core.NpcIdentifiers[npc], playing: { page, variant: "standard-dialogue" }, pages: [], stepId });
/** Whether the NPC's menu keeps its option for the lost item. */
const offered = (npcId, text) => (player) => {
  const notice = { player, npcId, options: [{ text }] };
  h.PM.emitCustomEvent("npc-dialogue:menu", notice);
  return notice.options.length === 1;
};

// Item, "is it given?", the quests it needs.
const ROWS = [
  ["DOCTORS_HAT", branch("APOTHECARY", "Apothecary", "l2g7zf"), ["a_tail_of_two_cats"]],
  ["NURSE_HAT", branch("APOTHECARY", "Apothecary", "l2g7zf"), ["a_tail_of_two_cats"]],
  ["CAPTAINS_LOG_2", branch("JUNIOR_JIM", "Junior Jim", "sG-kBP")],
  ["ABYSSAL_BOOK", offered(2583, "Can I have another Abyssal book?")],
  ["FOSSIL_ISLAND_NOTE_BOOK", offered(7769, "I've lost my notebook.")],
  ["RED_HOT_SAUCE", gains("RED_HOT_SAUCE", (player) => h.PM.emitCustomEvent("npc-dialogue:action", { player, stepId: "ekGbm6", handled: false }))],
  ["REWARD_TOKEN_4", gains("REWARD_TOKEN_4", (player) => {
    player.setAttribute("gnome-restaurant:credits", 12);
    plugin("minigames/gnomerestaurant/Orders.GnomeRestaurant").ensureToken(player);
  })],
  ["SEXTANT", (player) => h.PM.emitNpcDialogueCondition({ player, npc: null, npcId: h.core.NpcIdentifiers.MURPHY, pages: [], stepId: "5T1fJB" })],
  ["SMALL_POUCH", (player) => plugin("minigames/guardiansoftherift/RewardsGuardian.GuardiansOfTheRift").missingPouch(player) === "rcu_pouch_small"],
  ["ESOTERIC_EMBLEM_TIER_1_", (player, t) => {
    const given = t.mock.method(h.core.PlayerDeathTask, "giveKiller", () => {});
    if (held(player, "ESOTERIC_EMBLEM_TIER_1_")) return false; // A carried one is upgraded instead.
    h.PM.emitCustomEvent("bounty-hunter:target-killed", { killer: player, killerSkulled: false, penalised: false });
    return given.mock.callCount() > 0;
  }],
  ["MEDALLION_FRAGMENT", (player) => {
    const { _test: chests } = plugin("skills/thieving/PicklockChests.Thieving");
    chests.setRandom(() => 0);
    try {
      const loot = chests.rollLoot(player, { name: "rusty_pirate_thieving_chest_dognose", kind: Object.values(chests.KINDS).find(({ key }) => key === "rusty") });
      return loot.getId() === h.core.ItemIdentifiers.MEDALLION_FRAGMENT;
    } finally {
      chests.setRandom();
    }
  }],
];

for (const [name, given, done = []] of ROWS) {
  test(`${name} is given with only its placeholder in the bank, not while carried or banked`, (t) => {
    const id = h.core.ItemIdentifiers[name];
    assert.ok(id > 0);
    const ask = (keep) => {
      const { player } = h.actor(t, { at: [3208, 3214, 0], done });
      keep(player);
      return given(player, t);
    };
    assert.equal(ask((player) => player.getInventory().add(new h.core.Item(id, 1), false)), false, "carried");
    assert.equal(ask((player) => player.getBank(0).setItem(0, new h.core.Item(id, 1))), false, "banked");
    assert.equal(ask((player) => player.getBank(0).setItem(0, new h.core.Item(id, 0))), true, "placeholder");
    assert.equal(ask(() => {}), true, "nowhere");
  });
}

// Wiki, Essence pouch: the pouches come in order of size, a decayed one is still the player's, one on the ground is not given twice
// ("cannot be obtained with the drop trick"), and the owner of a colossal pouch gets none.
for (const [has, next, keep] of [
  ["none", "rcu_pouch_small", () => {}],
  ["a small one carried", "rcu_pouch_medium", (put) => put.pack("rcu_pouch_small")],
  ["a decayed medium one in the bank", "rcu_pouch_large", (put) => { put.pack("rcu_pouch_small"); put.bank("rcu_pouch_medium_degrade"); }],
  ["a decayed large one on the ground", "rcu_pouch_giant", (put) => { put.pack("rcu_pouch_small", "rcu_pouch_medium"); put.ground("rcu_pouch_large_degrade"); }],
  ["all four, three decayed", null, (put) => put.pack("rcu_pouch_small", "rcu_pouch_medium_degrade", "rcu_pouch_large_degrade", "rcu_pouch_giant_degrade")],
  ["a colossal one", null, (put) => put.bank("rcu_pouch_colossal")],
  ["a decayed colossal one", null, (put) => put.pack("rcu_pouch_colossal_degrade")],
]) test(`essence pouches, with ${has}: the Rewards Guardian and the abyssal creatures give ${next ?? "no other"}`, (t) => {
  const { core, PM } = h, { Item } = core;
  const id = (name) => core.CacheDefinitions.getObjId(name);
  const f = h.actor(t, { at: [3208, 3214, 0] }), { player } = f;
  keep({
    pack: (...names) => names.forEach((name) => player.getInventory().add(new Item(id(name), 1), false)),
    bank: (name) => player.getBank(0).setItem(0, new Item(id(name), 1)),
    ground: (name) => {
      const pile = core.ItemOnGroundManager.registerLocation(player, new Item(id(name), 1), player.getLocation().clone());
      t.after(() => core.ItemOnGroundManager.deregister(pile));
    },
  });
  assert.equal(plugin("minigames/guardiansoftherift/RewardsGuardian.GuardiansOfTheRift").missingPouch(player), next);
  const pouches = ["small", "medium", "large", "giant"].map((size) => id(`rcu_pouch_${size}`));
  t.mock.method(Math, "random", () => 0); // every pouch row left in the table comes up
  for (const npcId of [core.NpcIdentifiers.ABYSSAL_LEECH, core.NpcIdentifiers.ABYSSAL_GUARDIAN, core.NpcIdentifiers.ABYSSAL_WALKER]) {
    const npc = h.spawn(f, npcId, [3209, 3214, 0]), request = { player, npc, npcId, rolls: 1, drops: [] };
    PM.emitCustomEvent("npc-drops:extra-rolls", request);
    assert.deepEqual(request.drops.map((drop) => drop.itemId).filter((itemId) => pouches.includes(itemId)), next ? [id(next)] : [], `npc ${npcId}`);
  }
});
