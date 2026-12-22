// Run after `yarn build`: node --test tests/cox-crab-takes-no-damage.test.cjs
// A real solo raid with the crab room and a real player: nothing lowers a Jewelled Crab's hitpoints, and its 0s pay no
// damage XP and no raid points (rsprox 235/03389, 236/911325, 239/930011 and 239/930012: every hitsplat on a crab a 0).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CRAB = 7576;
const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
let core;
let Raid;
let Parties;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
});
after(() => h.teardown());

/** A raider standing beside a crab in a started Challenge Mode raid, whose layout always has the crab room. */
function crabRoom(t) {
  const f = h.actor(t, { at: [1234, 3566, 0], done: [] });
  const { player } = f;
  for (const name of COMBAT_SKILLS) player.getSkillManager().setMaxLevels(core.Skill[name], 90, false).setCurrentLevel(core.Skill[name], 90, false);
  const party = new Parties.Party(player, { key: player.getUsername() });
  party.challenge = true;
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  const room = raid.rooms.find((each) => each.key === "CRAB_PUZZLE");
  const crab = room.crabs[0];
  const at = crab.getLocation();
  player.moveTo(new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  player.needsPlacement = false;
  crab.setNeedsPlacement(false);
  assert.equal(crab.getId(), CRAB);
  assert.equal(raid.roomAt(player.getLocation()), room, "in the crab room");
  return { f, player, raid, room, crab };
}

const experience = (player) => COMBAT_SKILLS.map((name) => player.getSkillManager().getExperience(core.Skill[name]));

/** Lands everything on its way to the crab. */
function land(crab) {
  for (let i = 0; i < 4; i++) {
    core.World.processCycle++;
    crab.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}

test("the rule is the NPC's own: another monster in the raid still takes damage and pays for it", (t) => {
  const { f, player, crab } = crabRoom(t);
  const Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const at = crab.getLocation();
  const man = h.spawn(f, 3106, [at.getX(), at.getY() + 1, at.getZ()]);
  const before = experience(player);
  const hit = new core.PendingHit(player, man, Shared.styleMethod("melee"), { damage: 3, delay: 0, rollAccuracy: false });
  core.CombatFactory.addPendingHit(hit);
  assert.equal(hit.getTotalDamage(), 3);
  assert.notDeepEqual(experience(player), before);
});

/** The crab bites the player for 50. */
function bite(player, crab) {
  const Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const hit = new core.PendingHit(crab, player, Shared.styleMethod("melee"), { damage: 50, delay: 0, rollAccuracy: false });
  core.CombatFactory.executeHit(hit);
}

test("a player's rolled hit on a crab is a 0: its colour changes, with no XP, points or hitpoints lost", (t) => {
  const { player, raid, room, crab } = crabRoom(t);
  room.pointsCap = 1000; // gives the room combat points
  const Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const hitpoints = crab.getHitpoints();
  for (const [style, colour] of [["melee", 7577], ["ranged", 7578]]) {
    const before = experience(player);
    const hit = new core.PendingHit(player, crab, Shared.styleMethod(style), { damage: 30, delay: 0, rollAccuracy: false });
    core.CombatFactory.addPendingHit(hit);
    assert.equal(hit.getTotalDamage(), 0, `${style}: a 0 from the roll`);
    assert.deepEqual(experience(player), before, `${style}: no XP`);
    land(crab);
    assert.equal(crab.getHitpoints(), hitpoints, `${style}: no hitpoints lost`);
    assert.equal(crab.getNpcTransformationId(), colour, `${style}: its colour`);
    assert.equal(raid.pointsOf(player), 0, `${style}: no points`);
  }
});

test("recoil, Vengeance and other direct damage leave a crab's hitpoints alone", (t) => {
  const { player, crab } = crabRoom(t);
  const hitpoints = crab.getHitpoints();
  const sources = {
    "ring of recoil": () => { player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL)); bite(player, crab); },
    Vengeance: () => { player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(-1)); player.setHasVengeance(true); bite(player, crab); },
    "direct damage": () => crab.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(hitpoints, core.HitMask.RED).setSource(player)]),
  };
  for (const [name, hurt] of Object.entries(sources)) {
    player.setHitpoints(90);
    hurt();
    land(crab);
    assert.equal(crab.getHitpoints(), hitpoints, name);
    assert.equal(crab.getCombat().getHitQueue().getLastAppliedHit().getDamage(), 0, `${name}: lands as a 0`);
  }
});

test("a thrall's attack colours the crab: zombified red, skeletal green, ghostly blue, and does no damage", (t) => {
  const { player, crab } = crabRoom(t);
  const { ArceuusThralls } = require("../dist/game/content/combat/magic/ArceuusThralls");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const hitpoints = crab.getHitpoints();
  // Lesser, superior and greater of each kind.
  for (const [first, distance, colour] of [[10884, 1, 7577], [10881, 6, 7578], [10878, 6, 7579]]) {
    for (let id = first; id < first + 3; id++) {
      ArceuusThralls.summon(player, id, 0, 3, distance);
      const thrall = core.World.getAddNPCQueue().pop();
      assert.equal(thrall.getId(), id);
      thrall.setLocation(crab.getLocation().clone());
      thrall.setRegistered(true);
      // It joins in on what its owner is hitting: a style of another colour.
      const owner = colour === 7577 ? "ranged" : "melee";
      core.CombatFactory.addPendingHit(new core.PendingHit(player, crab, Shared.styleMethod(owner), { damage: 1, delay: 0, rollAccuracy: false }));
      land(crab);
      assert.equal(crab.getNpcTransformationId(), colour === 7577 ? 7578 : 7577, "the owner's colour");
      for (let tick = 0; tick < 6; tick++) {
        core.World.processCycle++;
        TaskManager.process();
      }
      assert.equal(crab.getNpcTransformationId(), colour, `thrall ${id}`);
      land(crab);
      assert.equal(crab.getHitpoints(), hitpoints);
      thrall.setRegistered(false);
    }
  }
});
