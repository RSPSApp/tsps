// Run after `yarn build`: node --test tests/sote-chapter20-varbit.test.cjs
// Song of the Elves: the yR9ETJ action ends the Fragment-defeated transcript and starts chapter 20.
// The progress varbit 9016 must be sent with chapter 20's value (190), not the stale 188 from chapter 19.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadPlugin, makePlayer } = require("./sote-test-env.cjs");

test("Song of the Elves: entering chapter 20 sends progress 190, not the stale 188", () => {
  const { core, handlers, quest } = loadPlugin();
  const player = makePlayer(core);
  quest.setStage(player, 190); // chapter 19 stage; late chapter says 19
  player.setAttribute("quest.song_of_the_elves.late-chapter", 19);
  player.setAttribute("quest.song_of_the_elves.fragment-defeated", true);
  player.setAttribute("quest.song_of_the_elves.camp-defense-complete", true);
  player.sent.length = 0;
  const action = handlers.custom.get("npc-dialogue:action").find((handler) => handler.name === "onAction");
  assert.ok(action);
  const event = { player, kind: "action", stepId: "yR9ETJ", handled: false, steps: [] };
  action(event);
  assert.equal(player.getAttribute("quest.song_of_the_elves.late-chapter"), 20);
  const progress = player.sent.filter(([id]) => id === 9016).at(-1)?.[1];
  assert.equal(progress, quest.varbitValue(quest.getStage(player), player), "the varbit sent matches chapter 20");
  assert.equal(progress, 190, "chapter 20's progress is sent when the chapter starts");
});
