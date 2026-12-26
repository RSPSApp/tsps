// Run after `yarn build`: node --test tests/blood-fury-life-leech.test.cjs
// Which monsters an amulet of blood fury heals from (docs/blood-fury.md, "Monsters it doesn't heal from"). Every plugin
// loaded, real players, clicks and hits, ticked by World.process().
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");

const ROOM = [3440, 3562, 2];
const PROC_GRAPHIC = 1542;
const DAMAGE = 20;
let core, api;
before(async () => { ({ core, api } = await world.start([ROOM])); });
after(() => world.stop());

/** The player clicks Attack on `name` with an amulet that always procs; one hit of 20 lands. */
async function swing(t, name) {
  const player = world.player(t, [...ROOM]);
  player.setCurrentInteractingMobile?.(null);
  world.wear(player, "ABYSSAL_WHIP", "AMULET_OF_BLOOD_FURY");
  player.setHitpoints(40);
  const id = Number.isInteger(name) ? name : core.CacheDefinitions.getNpcId(name);
  const npc = api.spawnNpc({ id, x: ROOM[0] + 1, y: ROOM[1], z: ROOM[2], wanderRadius: 0 });
  t.after(() => api.removeNpc(npc));
  npc.setHitpoints(500);
  npc.setFlag?.("combat:no-retaliate");
  const graphics = [];
  const show = npc.performGraphic.bind(npc);
  t.mock.method(npc, "performGraphic", (graphic) => { graphics.push(graphic.getId()); return show(graphic); });
  const roll = core.Misc.getRandom;
  t.mock.method(core.Misc, "getRandom", (max) => (max === 4 ? 0 : roll.call(core.Misc, max)));
  world.fixDice(player, npc, [DAMAGE]);
  const charges = () => player.getEquipment().get(core.Equipment.AMULET_SLOT).getMetaValue("blood-fury")?.charges ?? 10000;
  const start = charges();
  // A totem's own option for it is Charge.
  const option = core.CacheDefinitions.getNpc(npc.getId()).actions.findIndex((action) => /^(Attack|Charge)$/.test(action)) + 1;
  assert.ok(option > 0, `${name} can be attacked`);
  await world.send(player, { type: "npc_option", index: npc.getIndex(), clickType: option });
  assert.ok(world.until(() => npc.getHitpoints() < 500, 12), `${name} was hit: ${player.messages.at(-1)}`);
  player.getCombat().reset();
  assert.equal(npc.getHitpoints(), 500 - DAMAGE);
  return { healed: player.getHitpoints() - 40, charges: start - charges(), proc: graphics.includes(PROC_GRAPHIC) };
}

const NOTHING = { healed: 0, charges: 1, proc: false };
const HEALED = { healed: 6, charges: 1, proc: true }; // 30% of 20

for (const name of ["toa_zebak", "toa_zebak_enraged", "dt2_assassin_wight_combat", "dt2_ketla_wight_combat", "dt2_ketla_wight_combat_clone",
  "dt2_kasonde_wight_combat", "dt2_persten_wight_combat", "dt2_wight_persten_npc", "myq6_lowerniel_combat_2", "myq6_lowerniel_combat_3", "myq6_lowerniel_final_combat"]) {
  test(`the amulet doesn't heal from ${name}, and the hit still spends a charge`, async (t) => {
    assert.deepEqual(await swing(t, name), NOTHING);
  });
}

// Blood spells don't heal from these, but the amulet does (Wiki: Nightmare strategies; the Wardens since 22 July 2026).
for (const name of ["nightmare_totem_1_ready", "toa_warden_tumeken_phase3", "toa_warden_elidinis_phase3", "tob_sotetseg_combat"]) {
  test(`the amulet heals from ${name}, unlike a Blood spell`, async (t) => {
    assert.deepEqual(await swing(t, name), HEALED);
  });
}

test("on any other monster it heals 30% of the damage", async (t) => {
  assert.deepEqual(await swing(t, core.NpcIdentifiers.GIANT_RAT), HEALED);
});
