// Run after `yarn build`: node --test tests/quest-scene-emotes-after-tabs.test.cjs
// A cutscene closes the side tabs and the client drops their click options with them, so the emote tab has to get its
// options back when the tabs are reopened.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

test("emotes can be performed again after a cutscene gives the tabs back", async (t) => {
  h.key = "cooks_assistant";
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  h.ticks(f, 2);
  const sender = f.player.getPacketSender(), flags = [], send = sender.sendInterfaceFlagsRange.bind(sender);
  sender.sendInterfaceFlagsRange = (uid, ...rest) => { flags.push(uid >>> 16); return send(uid, ...rest); };
  const scenes = require("../plugins/quests/QuestScenes");
  scenes.createQuestScenes(require("../dist/plugins/PluginManager").PluginManager.createApi("EmotesAfterSceneTest"), {});
  scenes.hideSideTabs(f.player);
  scenes.restoreSideTabs(f.player);
  await Promise.resolve();
  assert.ok(flags.includes(216), `the emote tab's options were not sent again (got ${flags})`);
});
