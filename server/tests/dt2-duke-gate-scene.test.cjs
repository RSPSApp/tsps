// Run after `yarn build`: node --test tests/dt2-duke-gate-scene.test.cjs
// Desert Treasure II, Ghorrock Prison: the scene behind the Duke's gate belongs to the prison. A player who teleports out
// or dies while it plays isn't moved by it any more, and the gate plays it again on their return.
// Every plugin is loaded and the world ticks; the gate and the tablet are the player's own clicks. Supplied, not played:
// the account, its quest progress and where it stands.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const GATE = 49138, PRISON_DOOR = 49513, VARROCK_TELEPORT = 8007;
/** The scene's length in ticks, and a few more. */
const SCENE = 22, AFTER = SCENE + 8;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** A player with the prison behind them, in front of the Duke's gate. */
async function atGate(t) {
  const v = await bossVisit(t, {
    at: [2927, 10353], quests: { all: "complete", [QUEST]: CHAPTERS_STAGE }, inventory: [{ item: VARROCK_TELEPORT, amount: 2 }],
  });
  const progress = {
    "sucellus-captain-accepted": true, "sucellus-prison-entered": true, "sucellus-cell-entered": true,
    "sucellus-cell-escaped": true, "sucellus-prison-complete": true, "sucellus-prison-gear-returned": true,
  };
  for (const [key, value] of Object.entries(progress)) v.player.setAttribute(PREFIX + key, value);
  v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  v.prison = () => v.player.getAttribute(`${PREFIX}sucellus-area`);
  v.toGate = () => {
    v.player.moveTo(v.prison().tile(167, 96, 0));
    v.ticks(1);
  };
  v.openGate = () => v.input(() => v.clickObject(GATE, v.prison().tile(167, 97, 0), "Open"));
  v.at = () => { const at = v.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  v.duke = () => [...v.core.World.getNpcs()].find((npc) => npc?.__dt2Sucellus && npc.getPrivateArea() === v.prison());
  v.toGate();
  return v;
}

test("the scene ends in the asylum, with the Duke there", async (t) => {
  const v = await atGate(t);
  const prison = v.prison();
  v.openGate();
  v.ticks(AFTER);
  const inside = prison.tile(167, 97, 0);
  assert.deepEqual(v.at(), [inside.getX(), inside.getY(), inside.getZ()]);
  assert.equal(v.player.getPrivateArea(), prison);
  assert.ok(v.duke(), "the Duke sleeps in the asylum");
});

/** The two ways out of the scene. Each returns once the player is out of the prison. */
const WAYS_OUT = {
  "who teleports out": (v) => {
    v.input(() => v.clickItem(VARROCK_TELEPORT, "Break"));
    v.until(() => v.player.getPrivateArea() === null, 10, "the tablet takes the player out of the prison");
  },
  "who dies in it": (v) => {
    v.player.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(200, v.core.HitMask.RED)]);
    v.until(() => v.player.getPrivateArea() === null && v.player.getHitpoints() > 0, 15, "the player respawns outside the prison");
  },
};
for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the scene moves no player ${who}, and the gate plays it again`, async (t) => {
    const v = await atGate(t);
    v.openGate();
    leave(v);
    const landed = v.at();
    v.ticks(AFTER);
    assert.deepEqual(v.at(), landed, "nothing more moves them");
    assert.equal(v.player.getPrivateArea(), null);

    // Back through Ghorrock's door, the gate plays the scene again and the Duke is there.
    v.player.moveTo(new v.core.Location(2927, 10353, 0));
    v.ticks(2);
    v.input(() => v.clickObject(PRISON_DOOR, [2926, 10354], "Enter"));
    v.until(() => v.player.getPrivateArea() !== null, 18, "the prison lets them back in");
    v.ticks(4);
    v.toGate();
    v.openGate();
    v.ticks(AFTER);
    const inside = v.prison().tile(167, 97, 0);
    assert.deepEqual(v.at(), [inside.getX(), inside.getY(), inside.getZ()]);
    assert.ok(v.duke(), "the Duke sleeps in the asylum");
  });
}
