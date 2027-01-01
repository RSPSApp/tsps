// Run after `yarn build`: node --test tests/dragonfire-shield-limits.test.cjs
// Wiki (Dragonfire shield): it absorbs "one charge per adult dragon dragonfire attack and icy breath attack from wyverns",
// and its blast "will not work against chromatic dragons, metal dragons, wyverns, frost dragons, and some boss monsters";
// (Dragonfire ward): not "against chromatic dragons, skeletal wyverns and some boss monsters, although metal dragons below
// mithril are vulnerable to it"; (Dragonfire): neither hurts "both a fiery and draconic creature". Real engine: every plugin loaded, the world's own ticks and the wyverns' own attacks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");

const FIELD = [3275, 3440]; // Open ground east of Varrock.
const ELVARGS_WALL = [2847, 9636]; // Under Crandor.
let core, api, Shield, I, N;
const leaguers = new Set();

before(async () => {
  // The plugin reads the monsters' names at startup, so they are loaded before it, as the server does.
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
  ({ core, api } = await world.start([FIELD, ELVARGS_WALL]));
  api.onCustomEvent("league:profile", (profile) => { if (leaguers.has(profile.player)) profile.league = 6; });
  Shield = require("../plugins/items/DragonfireShield.plugin")._test;
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
});
after(world.stop);

/** A player with `shieldId` and its `charges` worn (null: a shield without any), and `npcId` with two tiles between them. */
function facing(t, npcId, shieldId, charges) {
  const it = world.player(t, [FIELD[0], FIELD[1], 0]);
  const shield = new core.Item(shieldId, 1);
  if (charges !== null) Shield.setCharges(shield, charges);
  it.getEquipment().setItem(core.Equipment.SHIELD_SLOT, shield);
  const { size } = core.CacheDefinitions.getNpc(npcId);
  const npc = core.NPC.create(npcId, new core.Location(FIELD[0] - size - 2, FIELD[1], 0));
  npc.getMovementQueue().setBlockMovement(true);
  core.World.getAddNPCQueue().push(npc);
  core.World.markActiveRegionsDirty();
  world.tick();
  assert.ok(npc.isRegistered());
  npc.setHitpoints(5000);
  t.after(() => { core.World.getRemoveNPCQueue().push(npc); world.tick(); });
  return { it, npc, shield };
}

/** The most one of 200 blasts at `npcId` would deal. */
const strongest = (t, npcId, shieldId) => strongestOf(facing(t, npcId, shieldId, 50));

function strongestOf({ it, npc, shield }) {
  let most = 0;
  for (let i = 0; i < 200; i++) {
    Shield.activate({ player: it, item: shield });
    const method = core.CombatFactory.getMethod(it);
    assert.equal(method.constructor.name, "DragonfireShieldBlast");
    for (const hit of method.hits(it, npc)) most = Math.max(most, hit.getTotalDamage());
    Shield.activate({ player: it, item: shield }); // Disarms it again.
  }
  return most;
}

const NEITHER = ["GREEN_DRAGON", "BABY_BLUE_DRAGON", "BRUTAL_RED_DRAGON", "BLACK_DRAGON", "KING_BLACK_DRAGON", "MITHRIL_DRAGON", "ADAMANT_DRAGON", "RUNE_DRAGON", "FROST_DRAGON", "LAVA_DRAGON", "GALVEK_2", "SKELETAL_WYVERN"];
const WARD_ONLY = ["BRONZE_DRAGON", "IRON_DRAGON", "STEEL_DRAGON"];
const NOT_SHIELD = ["SPITTING_WYVERN", "TALONED_WYVERN", "LONG_TAILED_WYVERN", "ANCIENT_WYVERN"];

for (const name of NEITHER) {
  test(`${name}: neither the shield's blast nor the ward's hurts it`, (t) => {
    assert.equal(strongest(t, N[name], I.DRAGONFIRE_SHIELD), 0);
    assert.equal(strongest(t, N[name], I.DRAGONFIRE_WARD), 0);
  });
}

for (const name of [...WARD_ONLY, ...NOT_SHIELD]) {
  test(`${name}: the ward's blast hurts it, the shield's doesn't`, (t) => {
    assert.equal(strongest(t, N[name], I.DRAGONFIRE_SHIELD), 0);
    assert.ok(strongest(t, N[name], I.DRAGONFIRE_WARD) > 0);
  });
}

test("both blasts still hurt a monster that is no dragon, and the ancient wyvern shield's hurts a dragon", (t) => {
  assert.ok(strongest(t, N.HILL_GIANT, I.DRAGONFIRE_SHIELD) > 0);
  assert.ok(strongest(t, N.HILL_GIANT, I.DRAGONFIRE_WARD) > 0);
  assert.ok(strongest(t, N.GREEN_DRAGON, I.ANCIENT_WYVERN_SHIELD) > 0);
});

test("a Demonic Pacts character's damage owed to the next Magic hit doesn't get past it either", (t) => {
  const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
  const PACT = "talent_firerune_regen_damage_boost";
  for (const [npcId, hurt] of [[N.GREEN_DRAGON, false], [N.SKELETAL_WYVERN, false], [N.HILL_GIANT, true]]) {
    const { it, npc, shield } = facing(t, npcId, I.DRAGONFIRE_SHIELD, 10);
    leaguers.add(it);
    Pacts.forgetLeague(it);
    Pacts.save(it, Pacts.nodes.filter((node) => node.varbit === PACT).map((node) => node.index));
    assert.ok(Pacts.effect(it, PACT));
    api.emitCustomEvent("league:pact-regenerated", { player: it, kind: "rune", itemId: I.FIRE_RUNE, amount: 5, combat: true, first: true });
    const before = it.getSkillManager().getExperience(core.Skill.DEFENCE);
    Shield.activate({ player: it, item: shield });
    it.getCombat().attack(npc);
    assert.ok(world.until(() => { it.setHitpoints(99); return Shield.charges(shield) === 9; }, 10), "the blast left");
    it.getCombat().reset();
    world.tick(6);
    assert.equal(npc.getHitpoints() < 5000, hurt, `npc ${npcId}`);
    assert.equal(it.getSkillManager().getExperience(core.Skill.DEFENCE) > before, hurt);
  }
});

test("Dragon Slayer I's own Elvarg, who has her name only for the player who fights her, isn't hurt by either", (t) => {
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(({ key }) => key === "dragon_slayer_i");
  for (const [name, hurt] of [["DRAGONFIRE_SHIELD", false], ["DRAGONFIRE_WARD", false], ["ANCIENT_WYVERN_SHIELD", true]]) {
    const it = world.player(t, [...ELVARGS_WALL, 0]);
    quest.setStage(it, 9); // On Crandor, before her fight.
    const shield = new core.Item(I[name], 1);
    Shield.setCharges(shield, 50);
    it.getEquipment().setItem(core.Equipment.SHIELD_SLOT, shield);
    const event = { player: it, handled: false, aggressive: true };
    api.emitCustomEvent("elvarg:enter", event);
    assert.equal(event.npc.getId(), 816);
    world.tick(2);
    assert.equal(strongestOf({ it, npc: event.npc, shield }) > 0, hurt, name);
  }
});

test("blasts at a green dragon in a real fight spend their charges and deal nothing", (t) => {
  const { it, npc, shield } = facing(t, N.GREEN_DRAGON, I.DRAGONFIRE_SHIELD, 20);
  for (let left = 19; left >= 8; left--) {
    Shield.setRechargeSteps(it, 0);
    Shield.activate({ player: it, item: shield });
    it.getCombat().attack(npc);
    assert.ok(world.until(() => { it.setHitpoints(99); return Shield.charges(shield) === left; }, 10), "the blast left");
    it.getCombat().reset();
    world.tick(6);
    assert.equal(npc.getHitpoints(), 5000);
  }
});

/** Ticks a wyvern's own fight until it breathes; the lines the breath sent. */
function breathe(t, npcId, shieldId, charges) {
  const { it, npc, shield } = facing(t, npcId, shieldId, charges);
  it.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 250).setCurrentLevel(core.Skill.HITPOINTS, 250, false);
  const slots = [];
  const inSlot = it.performGraphicInSlot.bind(it);
  t.mock.method(it, "performGraphicInSlot", (slot, graphic) => { slots.push([slot, graphic?.id]); return inSlot(slot, graphic); });
  npc.getCombat().attack(it);
  const absorbed = () => it.messages.filter((line) => line === "Your shield absorbs most of the wyvern's icy breath!").length;
  assert.ok(world.until(() => { it.heal?.(250); return absorbed() === 1; }, 400), "the wyvern breathed");
  npc.getCombat().reset();
  return { it, shield, slots };
}

for (const [name, glow] of [["DRAGONFIRE_SHIELD", "Your dragonfire shield glows more brightly."], ["DRAGONFIRE_WARD", "Your dragonfire shield glows more brightly."]]) {
  for (const wyvern of ["SKELETAL_WYVERN", "SPITTING_WYVERN", "ANCIENT_WYVERN"]) {
    test(`${wyvern}: its icy breath charges a worn ${name}`, (t) => {
      const { it, shield, slots } = breathe(t, N[wyvern], I[`${name}_2`], 0);
      assert.equal(shield.getId(), I[name], "the uncharged shield becomes the charged one");
      assert.equal(Shield.charges(shield), 1);
      const at = it.messages.indexOf("Your shield absorbs most of the wyvern's icy breath!");
      assert.equal(it.messages[at + 1], glow);
      assert.deepEqual(slots, [[1, 1160]], "it glows in slot 1, as the breath's own impact is in slot 0");
    });
  }
}

test("a full shield, an ancient wyvern shield and an elemental shield take no charge from the breath", (t) => {
  assert.equal(Shield.charges(breathe(t, N.SKELETAL_WYVERN, I.DRAGONFIRE_SHIELD, 50).shield), 50);
  assert.equal(Shield.charges(breathe(t, N.SKELETAL_WYVERN, I.ANCIENT_WYVERN_SHIELD_2, 0).shield), 0);
  const { it, slots } = breathe(t, N.SKELETAL_WYVERN, I.ELEMENTAL_SHIELD, null);
  assert.deepEqual(slots, []);
  assert.ok(!it.messages.some((line) => /glows/.test(line)));
});
