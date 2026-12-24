// The quest list's order of the quests in progress: which moved last, as live's varbits hold them. The numbers are the quests' ids in
// the cache's quest table, from the recordings named at each test. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
const { questMetadata } = require("../plugins/quests/QuestList.QuestRuntime");

const RECENT = [16741, 16742, 16746, 16747, 16748, 16749, 16753, 16754, 16755, 16756];
const STARTED = [16760, 16761, 16762, 16763];
const COMPLETED = [16767, 16768, 16772, 16773];

let CacheDefinitions;
test.before(async () => { ({ CacheDefinitions } = await boot()); });

const named = (name) => {
  const quest = getRegisteredQuests().find((one) => one.name === name);
  assert.ok(quest, `${name} is a registered quest`);
  return quest;
};
const idOf = (quest) => questMetadata(quest, CacheDefinitions).id[0];
/** A list as the player's client was told it. */
const shown = ({ sdk }, varbits) => varbits.map((id) => sdk.client.read.getVarbit(id));
const quietly = { scroll: false, announce: false, prompts: false };

test("a quest started goes to the front of the ten and the oldest drops off", async (t) => {
  // rsprox.com c8df92f4 t438 starts The Ascent of Arceuus (152) with these before it, and a tenth added.
  const s = await scenario(t);
  s.player.setAttribute("quests:recent", [74, 79, 77, 187, 46, 98, 80, 64, 31, 92]);
  s.player.setAttribute("quests:last-started", [182, 74, 161, 129]);
  const ascent = named("The Ascent of Arceuus");
  assert.equal(idOf(ascent), 152);
  ascent.setStage(s.player, ascent.startedValue ?? 1);
  assert.deepEqual(shown(s, RECENT), [152, 74, 79, 77, 187, 46, 98, 80, 64, 31]);
  assert.deepEqual(shown(s, STARTED), [152, 182, 74, 161]);
});

test("a quest finished leaves the ten, closes the gap and heads the finished ones", async (t) => {
  // rsprox.com 521d9861 t1875 finishes The Ascent of Arceuus.
  const s = await scenario(t);
  const ascent = named("The Ascent of Arceuus");
  ascent.setStage(s.player, ascent.startedValue ?? 1);
  s.player.setAttribute("quests:recent", [152, 92, 31, 196, 207, 72, 79, 218, 88, 80]);
  s.player.setAttribute("quests:last-started", [152, 182, 74, 161]);
  s.player.setAttribute("quests:last-completed", [74, 51, 77, 98]);
  assert.equal(ascent.complete(s.player, quietly), true);
  assert.deepEqual(shown(s, RECENT), [92, 31, 196, 207, 72, 79, 218, 88, 80, 0]);
  assert.deepEqual(shown(s, COMPLETED), [152, 74, 51, 77]);
  assert.deepEqual(s.player.getAttribute("quests:last-started"), [152, 182, 74, 161], "a finished quest stays among the started");
});

test("a finished quest and the next one it starts change places", async (t) => {
  // rsprox.com 82ff82a5 t1957: Rag and Bone Man I (109) ends and Rag and Bone Man II (110) starts on one tick.
  const s = await scenario(t);
  const [one, two] = [named("Rag and Bone Man I"), named("Rag and Bone Man II")];
  assert.deepEqual([idOf(one), idOf(two)], [109, 110]);
  one.setStage(s.player, one.startedValue ?? 1);
  one.complete(s.player, quietly);
  two.setStage(s.player, two.startedValue ?? 1);
  assert.deepEqual(shown(s, RECENT).slice(0, 2), [110, 0]);
  assert.deepEqual(shown(s, STARTED), [110, 109, 0, 0]);
  assert.deepEqual(shown(s, COMPLETED), [109, 0, 0, 0]);
});

test("progress brings an older quest back to the front; a stage set again changes nothing", async (t) => {
  const s = await scenario(t);
  const [client, ascent] = [named("Client of Kourend"), named("The Ascent of Arceuus")];
  client.setStage(s.player, 1);
  ascent.setStage(s.player, 1);
  assert.deepEqual(shown(s, RECENT).slice(0, 3), [152, 142, 0]);
  client.setStage(s.player, 1);
  assert.deepEqual(shown(s, RECENT).slice(0, 3), [152, 142, 0], "the same stage again");
  client.setStage(s.player, 2);
  assert.deepEqual(shown(s, RECENT).slice(0, 3), [142, 152, 0]);
  assert.deepEqual(shown(s, STARTED), [152, 142, 0, 0], "progress isn't another start");
});

test("what a finished quest still counts doesn't bring it back, and a reset takes it off every list", async (t) => {
  const s = await scenario(t);
  const quest = named("Client of Kourend");
  quest.setStage(s.player, 1);
  quest.complete(s.player, quietly);
  quest.setStage(s.player, quest.completionValue + 1);
  assert.deepEqual(shown(s, RECENT), RECENT.map(() => 0));
  assert.deepEqual(shown(s, COMPLETED), [142, 0, 0, 0]);
  quest.setStage(s.player, 0);
  assert.deepEqual([shown(s, STARTED), shown(s, COMPLETED)], [[0, 0, 0, 0], [0, 0, 0, 0]]);
});

test("the lists are saved with the account and sent at the next login", async (t) => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const before = await scenario(t);
  named("The Ascent of Arceuus").setStage(before.player, 1);
  named("Client of Kourend").setStage(before.player, 1);
  named("The Ascent of Arceuus").complete(before.player, quietly);
  const after = await scenario(t);
  PlayerSave.fromPlayer(before.player).applyToPlayer(after.player);
  PluginManager.emitPlayerLogin({ player: after.player, username: after.username });
  assert.deepEqual(shown(after, RECENT).slice(0, 2), [142, 0]);
  assert.deepEqual(shown(after, STARTED), [142, 152, 0, 0]);
  assert.deepEqual(shown(after, COMPLETED), [152, 0, 0, 0]);
});

test("every quest played here has its own id in the client's quest table", () => {
  const ids = new Map();
  for (const quest of getRegisteredQuests()) {
    const id = questMetadata(quest, CacheDefinitions)?.id?.[0];
    if (id === undefined) continue;
    assert.ok(id > 0 && id < 65536, `${quest.name}: ${id} fits the sixteen-bit varbits`);
    assert.equal(ids.get(id), undefined, `${quest.name} and ${ids.get(id)} share ${id}`);
    ids.set(id, quest.name);
  }
});
