// Run after `yarn build`: node --test tests/key-chests-hitpoints.test.cjs
// Key chests and the player's Hitpoints: at 0 a chest gives nothing, and the key stays with the player or comes back to them.
// One chest for each way of opening. Real clicks in a headless world with every plugin loaded.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");

before(boot);

/** [chest, option, beside it, its key, account setup]. */
const CHESTS = [
  ["Closed chest", "Open", [2914, 3451, 0], "Crystal key"],
  ["Brimstone chest", "Unlock", [1309, 3784, 0], "Brimstone key"],
  ["Larran's small chest", "Unlock", [3280, 3659, 0], "Larran's key"],
  ["Larran's big chest", "Unlock", [3018, 3956, 1], "Larran's key"],
  ["Zombie Pirate's Locker", "Open", [3371, 3624, 0], "Zombie pirate key"],
  ["Chest", "Unlock", [3289, 6403, 0], "Smoke quartz", { quests: { "Desert Treasure II - The Fallen Empire": "complete" } }],
];
/** The sound of the loot, at the chests that have one. */
const LOOT_SOUND = 51;
/** Longer than any of them takes to open. */
const OPENED_BY = 5;

const pack = (player) => player.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => item.getDefinition().getName());

/** Opens the chest and has the player at 0 Hitpoints `ticks` after the click; the pack then and once the chest has closed, and the sounds in between. */
async function openAndFall(t, [chest, option, at, key, setup], ticks) {
  const s = await scenario(t, { at, seed: 3, inventory: [[key, 1]], ...setup });
  const sounds = [];
  let then = null;
  const run = await s.run(async (sdk) => {
    sdk.client.actions.interactLoc(chest, option).catch(() => {}); // ends with the player
    await sdk.client.actions.waitForTicks(ticks);
    then = pack(s.player);
    s.player.setHitpoints(0);
    const sender = s.player.getPacketSender(), send = sender.sendSound;
    sender.sendSound = function (id, ...rest) {
      sounds.push(id);
      return send.call(this, id, ...rest);
    };
    await sdk.client.actions.waitForTicks(OPENED_BY);
  }, { maxTicks: 30 });
  assert.equal(run.reached, true, run.why);
  const after = pack(s.player);
  s.leaveWorld();
  return { then, after, sounds };
}

for (const entry of CHESTS) {
  const [chest, , , key] = entry;
  test(`${chest} (${key}): nothing at 0 Hitpoints, and the key is the player's`, async (t) => {
    let opening = 0, opened = 0;
    for (let ticks = 1; ticks <= OPENED_BY; ticks++) {
      const { then, after, sounds } = await openAndFall(t, entry, ticks);
      if (then.some((name) => name !== key)) {
        opened += 1;
        assert.deepEqual(after, then, `loot given before, ${ticks} ticks after the click, stays as it was`);
      } else {
        opening += 1;
        assert.deepEqual(after, [key], `${ticks} ticks after the click`);
        assert.ok(!sounds.includes(LOOT_SOUND), `no sound of loot, ${ticks} ticks after the click`);
      }
    }
    assert.ok(opening > 0 && opened > 0, `while it opens ${opening} times, after it ${opened} times`);
  });
}
