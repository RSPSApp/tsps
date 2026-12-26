// Run after `yarn build`: node --test tests/dragon-slayer-ii-lithkren-crossing.test.cjs
// The first crossing to Lithkren in Dragon Slayer II: every way across lands on the shore and not inside the fortress stairs.
// Every plugin is loaded and the player clicks as a client does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const TO_LITHKREN = 6;
const ROWBOAT = 29916, ROWBOAT_AT = [3658, 3848];
const JARDRIC = 7498, DALLAS = 7494;
const STAIRS = 32081, STAIRS_AT = [3558, 4003];
/** Recorded: rsprox.net 711 tick 5876. */
const SHORE = [3583, 3973, 0];
const BUILT = "dragon-slayer-ii:lithkren-rowboat-built", ARRIVED = "dragon-slayer-ii:lithkren-arrived";

async function atTheBoat(t, { built = true } = {}) {
  const v = await bossVisit(t, { at: [3661, 3849] });
  const { player, core } = v;
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "dragon_slayer_ii");
  quest.setStage(player, TO_LITHKREN);
  player.setAttribute("dragon-slayer-ii:jardric-talked-about-lithkren", true);
  if (built) player.setAttribute(BUILT, true);
  quest.refresh?.(player);
  player.getPacketSender().sendVarbit(6104, built ? 65 : 60);
  v.at = () => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  v.spawn = (id) => {
    const npc = v.PM.spawnNpc({ id, x: 3661, y: 3848, z: 0 });
    t.after(() => core.World.getRemoveNPCQueue().push(npc));
    v.tick();
    return npc;
  };
  v.said = () => player.getDialogueManager().getCurrent()?.getText?.() ?? null;
  v.lands = () => {
    v.until(() => v.at()[0] < 3600, 12, "they land");
    assert.deepEqual(v.at(), SHORE);
    assert.equal(player.getAttribute(ARRIVED), true);
  };
  v.ticks(2);
  return v;
}

test("the rowboat's Travel lands on the shore, from which the player walks up the fortress stairs", async (t) => {
  const v = await atTheBoat(t);
  v.input(() => v.clickObject(ROWBOAT, ROWBOAT_AT, "Travel"));
  v.lands();
  v.ticks(8);
  v.input(() => v.clickObject(STAIRS, STAIRS_AT, "Climb-up"));
  v.until(() => v.at()[2] === 1, 80, "they walk to the stairs and climb");
});

test("Jardric's Travel takes the player over before their first crossing, and only with the boat built", async (t) => {
  const v = await atTheBoat(t);
  const jardric = v.spawn(JARDRIC);
  v.input(() => v.clickNpc(jardric, "Travel"));
  v.lands();
});

test("Dallas's talk rows over and goes on once the player is ashore", async (t) => {
  const v = await atTheBoat(t);
  const dallas = v.spawn(DALLAS);
  v.input(() => v.clickNpc(dallas, "Talk-to"));
  v.ticks(2);
  for (let i = 0; i < 20 && !MultiChatboxPrompt.getPending(v.player); i++) v.player.getDialogueManager().advance();
  assert.deepEqual(MultiChatboxPrompt.getPending(v.player)?.options, ["I'm ready.", "Not yet."]);
  MultiChatboxPrompt.handleInterfaceActionClick({ player: v.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1 });
  assert.equal(v.said(), "I'm ready.");
  v.input(() => v.player.getDialogueManager().advance());
  assert.equal(v.said(), null, "nothing is said on the way over");
  v.lands();
  v.until(() => v.said() !== null, 6, "the talk goes on");
  assert.equal(v.said(), "Look at this place! I'm going to explore and see what I can find.");
});

test("a crossing Dallas started and a death cut short leaves nothing of his talk for the next crossing", async (t) => {
  const v = await atTheBoat(t);
  const dallas = v.spawn(DALLAS);
  v.input(() => v.clickNpc(dallas, "Talk-to"));
  v.ticks(2);
  for (let i = 0; i < 20 && !MultiChatboxPrompt.getPending(v.player); i++) v.player.getDialogueManager().advance();
  MultiChatboxPrompt.handleInterfaceActionClick({ player: v.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1 });
  v.input(() => v.player.getDialogueManager().advance());
  v.ticks(1);
  v.player.setHitpoints(0); // dies on the boat
  v.ticks(10);
  assert.ok(v.at()[0] > 3200 && v.at()[0] < 3300, "respawned");
  v.stand(new v.core.Location(3661, 3849, 0));
  v.ticks(2);
  v.input(() => v.clickObject(ROWBOAT, ROWBOAT_AT, "Travel"));
  v.lands();
  v.ticks(10);
  assert.equal(v.said(), null, "Dallas is not on the shore, so his line is not said");
});
test("a boat not built yet takes nobody over", async (t) => {
  const v = await atTheBoat(t, { built: false });
  const jardric = v.spawn(JARDRIC);
  v.input(() => v.PM.emitNpcInteraction?.({ player: v.player, npc: jardric, npcId: JARDRIC, clickType: 3, definition: jardric.getDefinition(), handled: false }));
  v.ticks(8);
  assert.deepEqual(v.at(), [3661, 3849, 0]);
  assert.equal(v.player.getAttribute(ARRIVED) ?? false, false);
});
