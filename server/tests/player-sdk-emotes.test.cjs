"use strict";
// An emote is found by its name or its picture, as a player finds it in the tab, and the index it has is the one the game plays.
// Run: node --test tests/player-sdk-emotes.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("data.cache.emotes lists the emote tab, and write.emote plays the one a script picked by name", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const emotes = s.sdk.data.cache.emotes();
  const named = (name) => emotes.find((emote) => emote.name === name);
  // Enum 1000 (names) and 1001 (sprites), which the tab's own scripts 5186 and 4104 read (cache dump).
  assert.deepEqual({ ...named("Bow") }, { index: 2, name: "Bow", sprite: 703, loopFirst: false });
  assert.deepEqual({ ...named("Goblin Bow") }, { index: 22, name: "Goblin Bow", sprite: 726, loopFirst: false });
  assert.deepEqual(emotes.map((emote) => emote.index), emotes.map((_, index) => index), "one row per place in the tab, in order");
  assert.ok(emotes.every((emote) => emote.name && emote.sprite > 0));

  // Bow; Sit down (54), whose first option is Loop: Perform is its second.
  const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk.js");
  const click = (name, loop) => { const { widgetId, slot, buttonNum } = Messages.emote(named(name).index, loop, named(name).loopFirst); return [widgetId, slot, buttonNum]; };
  assert.deepEqual([click("Bow", false), click("Bow", true)], [[(216 << 16) | 2, 2, 1], [(216 << 16) | 2, 2, 2]]);
  assert.deepEqual([click("Sit down", false), click("Sit down", true)], [[(216 << 16) | 2, 54, 2], [(216 << 16) | 2, 54, 1]]);

  assert.throws(() => s.sdk.client.write.emote(emotes.length), /emote tab/, "a place the tab does not have is refused, not sent");

  const played = async (pick, loop) => {
    const seen = [];
    const run = await s.run(async (sdk) => {
      await sdk.client.actions.waitForTicks(3);
      sdk.client.write.emote(pick(sdk.data.cache.emotes()).index, loop);
      for (let tick = 0; tick < 4; tick++) {
        await sdk.client.actions.waitForTicks(1);
        seen.push(sdk.client.read.getPlayer().animation);
      }
    });
    assert.equal(run.status, "finished", run.why);
    return seen;
  };
  // What the client is sent: its own character's animation.
  const bow = (emotes) => emotes.find((emote) => emote.sprite === 703);
  assert.ok((await played(bow, false)).includes(858), "Perform plays the bow");
  assert.ok((await played(bow, true)).includes(192), "Loop plays the looping bow");
  assert.ok((await played((emotes) => emotes.find((emote) => emote.name === "Sit down"), false)).includes(10053), "Perform on an emote whose first option is Loop");
});
