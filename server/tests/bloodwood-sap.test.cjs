// What a bucket of bloodwood sap makes, and the Aranei bucket dealers who hand out the buckets.
// Real player, packets, plugins and cache. From server/: node --test tests/bloodwood-sap.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MET = 15451; // bucket_aranei_met
const DEALER = 15736;
const AT = [2603, 7782, 0];
const MENU = 270 << 16;
const PAGE = require("../data/definitions/npc-dialogues.json")["Aranei bucket dealer"].variants;
let I;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2603, 7784]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const xp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.FLETCHING);
const count = (f, name) => f.player.getInventory().getAmount(I[name]);
const varbit = (f) => f.player.getPacketSender().getVarbit(MET);

function player(t, { items = {}, level = 99, attributes = {} } = {}) {
  const f = h.actor(t, { at: AT, stage: h.quest().completionValue, attributes });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  f.player.getInventory().resetItems();
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.FLETCHING, level);
  skills.setCurrentLevel(h.core.Skill.FLETCHING, level, false);
  for (const [name, n] of Object.entries(items)) f.player.getInventory().adds(I[name], n);
  f.messages.length = 0;
  return f;
}
const slotOf = (f, name) => f.player.getInventory().getItems().findIndex((item) => item.getId() === I[name]);
/** Uses one item on another as a client does, then makes everything its menu offers (or `amount`). */
async function use(f, used, target, amount = null) {
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: I[used], slot: slotOf(f, used), widgetId: 149 << 16,
    target: { kind: "inventory", itemId: I[target], slot: slotOf(f, target) } }]);
  h.tick(f);
  const menu = f.player.getCreationMenu?.();
  if (!menu) { h.ticks(f, 4); return null; }
  const most = menu.getOptions().maxAmount;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MENU | 15, childIndex: amount ?? most }]);
  h.ticks(f, 4 * (amount ?? most) + 4);
  return { title: menu.getTitle(), most };
}

test("sap treats each kind of log, one bucket a log, and a knife cuts it into seeking arrow shafts", async (t) => {
  const kinds = [["LOGS", 1, 15, 5], ["OAK_LOGS", 15, 30, 10], ["WILLOW_LOGS", 30, 45, 15], ["MAPLE_LOGS", 45, 60, 20],
    ["YEW_LOGS", 60, 75, 25], ["MAGIC_LOGS", 75, 90, 30], ["REDWOOD_LOGS", 90, 105, 35]];
  for (const [log, level, shafts, each] of kinds) {
    const f = player(t, { level, items: { KNIFE: 1, BUCKET_OF_BLOODWOOD_SAP: 2, [log]: 2 } });
    const start = xp(f);
    await use(f, "BUCKET_OF_BLOODWOOD_SAP", log);
    assert.deepEqual([count(f, `SAP_TREATED_${log}`), count(f, log), count(f, "BUCKET_OF_BLOODWOOD_SAP")], [2, 0, 0], log);
    assert.equal(xp(f), start, "treating gives no XP");
    await use(f, "KNIFE", `SAP_TREATED_${log}`);
    assert.deepEqual([count(f, "SEEKING_ARROW_SHAFT"), count(f, `SAP_TREATED_${log}`)], [shafts * 2, 0], log);
    assert.ok(Math.abs(xp(f) - start - each * 2 * h.core.GameConstants.EXPERIENCE_MULTIPLIER) < 1e-6, `${log} XP`);
    if (level > 1) {
      const low = player(t, { level: level - 1, items: { KNIFE: 1, [`SAP_TREATED_${log}`]: 1 } });
      await use(low, "KNIFE", `SAP_TREATED_${log}`);
      assert.equal(count(low, "SEEKING_ARROW_SHAFT"), 0, `${log} below its level`);
    }
  }
});

test("feathers and arrowtips finish seeking arrows; seeking headless arrows upgrade made arrows 150 at a time", async (t) => {
  const f = player(t, { items: { SEEKING_ARROW_SHAFT: 45, BLACK_FEATHER: 30, BROWN_FEATHER: 15, STEEL_ARROWTIPS: 15 } });
  await use(f, "BLACK_FEATHER", "SEEKING_ARROW_SHAFT", 2);
  await use(f, "BROWN_FEATHER", "SEEKING_ARROW_SHAFT");
  assert.deepEqual([count(f, "SEEKING_HEADLESS_ARROW"), count(f, "BLACK_FEATHER"), count(f, "BROWN_FEATHER")], [45, 0, 0]);
  await use(f, "STEEL_ARROWTIPS", "SEEKING_HEADLESS_ARROW");
  assert.deepEqual([count(f, "SEEKING_STEEL_ARROW"), count(f, "SEEKING_HEADLESS_ARROW")], [15, 30]);

  const low = player(t, { level: 1, items: { SEEKING_HEADLESS_ARROW: 300, DRAGON_ARROW: 300 } });
  const start = xp(low);
  await use(low, "SEEKING_HEADLESS_ARROW", "DRAGON_ARROW", 1);
  assert.deepEqual([count(low, "SEEKING_DRAGON_ARROW"), count(low, "DRAGON_ARROW"), count(low, "SEEKING_HEADLESS_ARROW")], [150, 150, 150]);
  assert.equal(xp(low), start);

  // Fewer than 150: one smaller set, nothing lost.
  const few = player(t, { level: 1, items: { SEEKING_HEADLESS_ARROW: 40, RUNE_ARROW: 60 } });
  await use(few, "SEEKING_HEADLESS_ARROW", "RUNE_ARROW");
  assert.deepEqual([count(few, "SEEKING_RUNE_ARROW"), count(few, "RUNE_ARROW"), count(few, "SEEKING_HEADLESS_ARROW")], [40, 20, 0]);
});

test("a bucket of sap coats 15 arrows, headless arrows or shafts; never poisoned or burning ones", async (t) => {
  const f = player(t, { level: 1, items: { BUCKET_OF_BLOODWOOD_SAP: 5, RUNE_ARROW: 40, HEADLESS_ARROW: 15, ARROW_SHAFT: 15 } });
  const start = xp(f);
  await use(f, "BUCKET_OF_BLOODWOOD_SAP", "RUNE_ARROW");
  assert.deepEqual([count(f, "SEEKING_RUNE_ARROW"), count(f, "RUNE_ARROW"), count(f, "BUCKET_OF_BLOODWOOD_SAP")], [30, 10, 3]);
  await use(f, "HEADLESS_ARROW", "BUCKET_OF_BLOODWOOD_SAP");
  await use(f, "BUCKET_OF_BLOODWOOD_SAP", "ARROW_SHAFT");
  assert.deepEqual([count(f, "SEEKING_HEADLESS_ARROW"), count(f, "SEEKING_ARROW_SHAFT"), count(f, "BUCKET_OF_BLOODWOOD_SAP")], [15, 15, 1]);
  assert.equal(xp(f), start);

  for (const [arrow, line] of [["RUNE_ARROW_P_", "Nothing interesting happens."],
    ["RUNE_FIRE_ARROW_LIT_", "The sap begins to violently shrivel from the fire. You cannot apply it to this arrow."]]) {
    const other = player(t, { items: { BUCKET_OF_BLOODWOOD_SAP: 1, [arrow]: 15 } });
    await use(other, arrow, "BUCKET_OF_BLOODWOOD_SAP");
    assert.deepEqual([count(other, arrow), count(other, "BUCKET_OF_BLOODWOOD_SAP")], [15, 1]);
    assert.deepEqual(other.messages.map((m) => m.text), [line]);
  }
});

test("both dealers are spawned as the multi-NPC that waits for the first talk", () => {
  const spawns = require("../data/definitions/npc-spawns.json").filter((spawn) => spawn.name === "Aranei bucket dealer");
  assert.deepEqual(spawns.map((spawn) => spawn.id), [DEALER, DEALER]);
});

test("a dealer hands out buckets once the player has talked to him, up to a full inventory", async (t) => {
  const f = player(t);
  const dealer = h.spawn(f, DEALER, [2603, 7784, 0]);
  assert.deepEqual([varbit(f), dealer.getContentId(f.player)], [0, 15737]);
  await h.talk(f, dealer);
  assert.equal(varbit(f), 0, "opening the talk is not having had it");
  f.player.getDialogueManager().reset();
  f.said.length = 0;
  const said = await h.converse(f, () => h.talk(f, dealer));
  assert.equal(said.length, PAGE["standard-dialogue"].length);
  assert.deepEqual([varbit(f), dealer.getContentId(f.player), count(f, "BUCKET")], [1, 15738, 0]);

  const box = (variant, full) => PAGE[variant][full ? 0 : 1].steps[0].text;
  const click = async (option) => (await h.converse(f, () => h.talk(f, dealer, option))).at(-1);
  assert.match(await click(1), new RegExp(`^ItemStatementDialogue: ${box("using-take-option", false)}$`));
  assert.equal(count(f, "BUCKET"), 1);
  assert.match(await click(3), new RegExp(`^DoubleItemStatementDialogue: ${box("using-take-many-option", false)}$`));
  assert.equal(count(f, "BUCKET"), 28);
  for (const [option, variant] of [[1, "using-take-option"], [3, "using-take-many-option"]]) {
    f.said.length = 0; // the same words twice running are one line to the harness
    assert.equal(await click(option), `StatementDialogue: ${box(variant, true)}`);
    assert.equal(count(f, "BUCKET"), 28);
  }
  // The other dealer knows the player too, as does a later login.
  assert.equal(h.spawn(f, DEALER, [2604, 7783, 0]).getContentId(f.player), 15738);
  f.player.getPacketSender().sendVarbit(MET, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f), 1);
  assert.ok((await h.converse(f, () => h.talk(f, dealer, 4))).some((line) => line.includes("I distribute buckets.")));
});
