// Run after `yarn build`: node --test tests/sote-siege-elena.test.cjs
// Song of the Elves' camp siege (chapter 18): talking to Elena must be answered by the quest.
// Otherwise the generic dialogue picker chooses Elena's only chapter-18 line, the post-Essyllt
// scene, whose FK0kOz action advances to chapter 19 and skips the siege.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadPlugin, makePlayer } = require("./sote-test-env.cjs");

test("Song of the Elves: Elena in the siege chapter does not start the post-Essyllt scene", () => {
  const { core, handlers, calls, quest } = loadPlugin();
  const player = makePlayer(core);
  quest.setStage(player, 180); // chapter 17: preparations at the dwarf camp
  const baxtorian = { getName: () => "Baxtorian" };
  handlers.npcInteractions.get("Baxtorian")["Talk-to"]({
    player, npcId: core.NpcIdentifiers.BAXTORIAN, option: "Talk-to", definition: baxtorian, target: baxtorian,
  });
  assert.equal(player.getArea()?.constructor.name, "DwarvenCampArea", "the chapter 17 talk brings the player to the camp");
  quest.setStage(player, 190); // chapter 18: sealing-the-underground-pass
  const before = calls.length;
  const elena = { getName: () => "Elena" };
  const result = handlers.npcInteractions.get("Elena")["Talk-to"]({
    player, npcId: core.NpcIdentifiers.ELENA_3, option: "Talk-to", definition: elena, target: elena,
  });
  assert.equal(result, true, "Elena's Talk-to is handled by the quest instead of falling through to the generic picker");
  const started = calls.slice(before).at(-1);
  assert.equal(started?.[4], "preparations-at-the-dwarf-camp-talking-to-elena-after-placing-the-explosives");
  assert.notEqual(started?.[4], "sealing-the-underground-pass-attack-of-the-iorwerth-upon-killing-essyllt");
  assert.equal(quest.getStage(player), 190, "the siege chapter is not advanced");
});
