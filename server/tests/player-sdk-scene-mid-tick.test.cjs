// The client's scene is decoded once a tick. Something that reads it while the tick is under way (the bots' host does, for
// every player it runs) sees the last tick's, and a script that reads after the tick has to see this one's all the same.
// Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("a read during the tick does not leave the client a tick behind after it", async (t) => {
  const { core, player, sdk, ticks } = await scenario(t, { at: [3222, 3218] });
  await ticks(2);
  const { World } = core;
  const at = () => { const { x, y } = sdk.client.read.getPlayer(); return [x, y]; };
  let during = null;
  const { process } = player;
  t.after(() => { player.process = process; });
  player.process = function read(...args) {
    process.apply(this, args);
    during = at();
  };
  const from = at();
  sdk.client.write.walk(from[0], from[1] + 3, false);
  World.process();
  assert.deepEqual(during, from, "during the tick it has not been sent the step yet");
  assert.deepEqual(at(), [player.getLocation().getX(), player.getLocation().getY()], "after it, it stands where it was sent");
  assert.notDeepEqual(at(), from);
});
