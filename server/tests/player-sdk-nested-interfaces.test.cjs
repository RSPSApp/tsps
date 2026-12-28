// Run after `yarn build`: node --test tests/player-sdk-nested-interfaces.test.cjs
// What is mounted in an interface closes with it, as in the client (client/widgets/WidgetManager.ts closeSubInterface): a hit closes the
// Doom of Mokhaiotl's loot screen under its popup, and a script that still saw the popup waited for it for good.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const [SCREEN, POPUP, OTHER] = [919, 289, 270];
const uid = (group, child) => (group << 16) | child;

test("an interface mounted in one that closes is closed too, and so is what is mounted in that", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const sender = s.player.getPacketSender();
  const open = () => [SCREEN, POPUP, OTHER].filter((group) => s.sdk.client.read.isInterfaceOpen(group));
  const show = () => {
    sender.sendInterface(SCREEN);
    sender.sendSubInterface(uid(SCREEN, 1), POPUP, 1);
    sender.sendSubInterface(uid(POPUP, 1), OTHER, 1);
  };
  assert.deepEqual(open(), []);
  show();
  assert.deepEqual(open(), [SCREEN, POPUP, OTHER]);
  sender.sendInterfaceRemoval(true);
  assert.deepEqual(open(), []);

  show();
  sender.closeSubInterface(uid(SCREEN, 1));
  assert.deepEqual(open(), [SCREEN], "only what was in it");
});
