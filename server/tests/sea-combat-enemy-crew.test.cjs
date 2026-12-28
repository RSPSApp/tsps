// Run after `yarn build`: node --test tests/sea-combat-enemy-crew.test.cjs
// "That enemy cannot be fired on by boats." (rsprox other-submissions/The_Red_Reef.txt line 13717, tick 640): the captain,
// off the cannons, clicks Attack on Mute Jack (15681) on a pirate ship's deck, 15 tiles off, while their crewmate on a
// cannon follows the captain's target. No cannon takes the target; the captain goes on to attack Mute Jack themselves
// (rsprox 241/900144 ticks 3944-3946; the fight is in sea-combat-enemy-crew-fight.test.cjs).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { start, atShoal, BoatManager, PluginManager } = require("./helpers/trawling.cjs");
const StaticShips = require("../plugins/skills/sailing/StaticShips.Sailing");
const Cannon = require("../plugins/skills/sailing/seacombat/Cannon.SeaCombat");
const cargo = require("../plugins/skills/sailing/Cargo.Sailing");

const PIRATE_SHIP = "red_reef_pirate_2";
const MUTE_JACK = 15681; // sailing_npc_boat_combat_crew_trr_5
const ATTACK = 2; // op2=Attack (cache)
const JITTERY_JIM = 3;
const ADAMANT_CANNONBALL = 31912;
const LINE = "That enemy cannot be fired on by boats.";

before(() => {
  start();
  require("../plugins/skills/sailing/StaticShipHooks.Sailing").register(PluginManager.createApi("Sailing"));
});

test("Attack on an enemy ship's crew while a crewmate follows the captain's target: the line once, no cannon fired", () => {
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const at = atShoal("Port Roberts", { type: "skiff", facilities: ["Adamant cannon"], crew: [JITTERY_JIM] });
  const { captain, boat, owned, hotspots: [hotspot] } = at;
  at.anchored = true;
  const ship = StaticShips.spawn(PIRATE_SHIP, { owner: captain, ownerOnly: true, fineX: boat.fineX + 8 * 128, fineY: boat.fineY });
  try {
    at.assign(0, hotspot);
    const gunner = Cannon._test.gunners.get(Cannon._test.keyOf(boat, hotspot));
    assert.ok(gunner?.crew, "Jittery Jim mans the cannon");
    assert.equal(Cannon.orderOf(boat, hotspot), Cannon.ORDER.CAPTAINS_TARGET);
    cargo.store(owned, ADAMANT_CANNONBALL, 10);
    const jack = ship.npcs.find((npc) => npc.getId() === MUTE_JACK);
    const attacked = [];
    const combat = { setCastSpell() {}, attack: (npc) => attacked.push(npc.getId()), isAutoRetaliating: () => false };
    captain.getCombat = () => combat;
    const click = () => new NPCOptionPacketListener().executeOption(captain, jack.getIndex(), ATTACK);

    captain.chat.length = 0;
    click();
    assert.deepEqual(captain.chat.filter((line) => line === LINE), [LINE], "said once, on the click");
    at.tick(10, () => Cannon.tick());
    assert.deepEqual(captain.chat.filter((line) => line === LINE), [LINE], "and not again after it");
    assert.equal(gunner.target, undefined, "the cannon doesn't take the crewman");
    assert.equal(cargo.countIn(owned, ADAMANT_CANNONBALL), 10, "no cannonball used");
    assert.deepEqual(attacked, [MUTE_JACK], "the captain attacks them");

    // At the helm the same click gets that line only: the helm's "operating a boat facility" refusal doesn't follow it.
    const helm = boat.helmPlayerId;
    boat.helmPlayerId = captain.getIndex();
    captain.chat.length = 0;
    click();
    assert.deepEqual(captain.chat, [LINE], "at the helm, the line alone");
    assert.equal(gunner.target, undefined);
    assert.deepEqual(attacked, [MUTE_JACK], "and doesn't attack from it");
    boat.helmPlayerId = helm;

    // Out of the cannons' reach (16 tiles), no line: only the captain's own attack, which has to come nearer first.
    BoatManager.teleport(boat, { fineX: boat.fineX - 40 * 128, fineY: boat.fineY });
    captain.chat.length = 0;
    click();
    assert.deepEqual(captain.chat, []);
    assert.deepEqual(attacked, [MUTE_JACK, MUTE_JACK]);
  } finally {
    StaticShips.dispose(ship);
    at.leave();
  }
});
