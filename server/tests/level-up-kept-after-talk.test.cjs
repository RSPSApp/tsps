// Level-ups waiting to be announced outlast a TaskManager.cancelTasks(player) elsewhere (docs/settings.md). The real
// plugins, cache and map: the rowboat click is a packet.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BOAT = [3238, 3139];

before(async () => {
  h.key = "misthalin_mystery";
  await h.setup([[3240, 3142]]);
});
after(() => h.teardown());

test("a level gained in a talk is announced when the player leaves by Misthalin Mystery's rowboat before its end", async (t) => {
  const { core } = h;
  const f = h.actor(t, { at: [3240, 3142, 0], stage: 10, done: [] });
  h.ticks(f, 5);
  f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Talk.")));
  h.tick(f);
  f.player.getSkillManager().addExperiences(core.Skill.COOKING, 100);
  h.ticks(f, 2);
  const told = () => f.messages.filter((m) => m.text === "Congratulations, you've just advanced your Cooking level. You are now level 2.").length;
  assert.equal(told(), 0, "it waits for the talk's end");
  await h.dispatch(f, { type: "object_option", id: core.ObjectIdentifiers.ROWBOAT_9, x: BOAT[0], y: BOAT[1], clickType: 1 });
  h.ticks(f, 12);
  assert.equal(f.player.getLocation().getX(), 1637, "on the island");
  assert.equal(told(), 1);
});

test("a combat level is announced a tick after the skill's though the player's tasks are cancelled between", (t) => {
  const { core } = h;
  const f = h.actor(t, { at: [3240, 3142, 0], done: [], attributes: { "level-up:combat-level": 3 } });
  h.ticks(f, 5);
  f.player.getSkillManager().addExperiences(core.Skill.ATTACK, 2000);
  core.TaskManager.cancelTasks(f.player);
  h.ticks(f, 3);
  assert.equal(f.messages.filter((m) => String(m.text).includes("advanced your Combat level")).length, 1);
});
