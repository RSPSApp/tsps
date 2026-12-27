// Run after `yarn build`: node --test tests/another-slice-of-ham-capture.test.cjs
//
// Another Slice of H.A.M. against its public recordings (docs/quests/another-slice-of-ham/README.md): 70d and f46 are
// rsprox.com 70d75f90624e4db28046ffbd5c264556 and f46dc50168b44648b4c41aea7090c7d0. Real Player, PlayerSession and
// ClientConnection, the real plugins, cache and map; the clicks are packets and every tick is World.process. No client ran.
// The fixtures set the stage, the levels, the items and the starting tile by hand.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { StatementDialogue } = require("../dist/game/model/dialogues/entries/impl/StatementDialogue");
const Noticeboard = require("../plugins/skills/shootingstars/Noticeboard.ShootingStars");

const KEY = "quest.another_slice_of_ham.";
const REQUIRED = ["death_to_the_dorgeshuun", "giant_dwarf", "the_dig_site"];
const UR_TAG = 2315, TEGDAK = 5182, SCRIBE = 2302, OLDAK = 11398, MOSSFISTS = 5161, WARTFACE = 670;
const TROWEL = 676, BRUSH = 670, COINS = 995, MACE = 11061;
const FAR = [3222, 3218, 0];
let core;

before(async () => {
  Noticeboard.resetForTests(); // in memory, so a star landing writes no save
  h.key = "another_slice_of_ham";
  await h.setup([[2730, 5360], [2700, 5280], [2510, 5560], [2510, 5600], [2960, 3500], [2440, 5420], [3170, 3172], [3170, 9570], [2400, 5540], [2540, 5510], [2480, 5540], [2480, 5515], FAR], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function actor(t, { at, stage = 0, items = [], attributes = {}, level = 90 }) {
  const f = h.actor(t, { at, stage, items, done: REQUIRED, attributes: { "account:onboarded": true, ...Object.fromEntries(Object.entries(attributes).map(([key, value]) => [KEY + key, value])) } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS, core.Skill.MAGIC, core.Skill.RANGED, core.Skill.PRAYER]) skills.setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  go(f, 2);
  return f;
}

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
const send = (f, packet) => f.connection.dispatch([packet]);
const stage = (f) => h.stage(f);
const count = (f, id) => f.player.getInventory().getAmount(id);
const box = (f) => h.shown(f)?.text ?? null;
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const pending = (f) => h.MultiChatboxPrompt.getPending(f.player);
const teleTo = (f, at) => f.player.moveTo(new core.Location(...at));
const place = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
function until(f, done, what, limit = 25) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks; the chat: ${box(f)}`); }

/** Continues the box that is up, or takes the option (its words, or a pattern) of the menu that is. */
function goOn(f, option = /./) {
  if (pending(f)) {
    const childIndex = pending(f).options.findIndex((text) => typeof option === "string" ? text === option : option.test(text)) + 1;
    return send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
  }
  const group = chatbox(f);
  return send(f, { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 });
}
async function talkTo(f, id, tile) {
  const npc = f[id] ??= h.spawn(f, id, tile);
  go(f);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  until(f, () => box(f), "the first line");
}

/** Every talk that moves the quest on or hands something over: who, where, from what state, and the menu options it takes. */
const TALKS = {
  "Ur-tag's start": { npc: UR_TAG, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 0, picks: [/arguing/, "Yes."], to: 1 },
  "Alvijar's start": { npc: 5177, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 0, picks: ["Yes."], to: 1 },
  "Tegdak's tools": { npc: TEGDAK, by: [2511, 5568, 0], at: [2512, 5568, 0], stage: 1, to: 2 },
  "Tegdak and the last two finds": { npc: TEGDAK, by: [2511, 5568, 0], at: [2512, 5568, 0], stage: 2, items: [11050, 11058], attributes: { spots: 63, "handed-in": 4, delivered: 0b1111 }, to: 3 },
  "the scribe": { npc: SCRIBE, by: [2712, 5368, 1], at: [2713, 5368, 1], stage: 3, attributes: { "zanik-following": true }, to: 4 },
  "Oldak": { npc: OLDAK, by: [2704, 5368, 0], at: [2705, 5368, 0], stage: 4, attributes: { "zanik-following": true }, to: 5 },
  "the generals' price for a lost mace": { npc: WARTFACE, by: [2956, 3512, 0], at: [2957, 3512, 0], stage: 8, items: [], coins: 1000, attributes: { "received-mace": true }, picks: [/rescue Zanik/, /^Fair/], to: 8 },
  "the sergeants": { npc: MOSSFISTS, by: [3170, 3173, 0], at: [3171, 3173, 0], stage: 8, items: [MACE], attributes: { "received-mace": true }, to: 9 },
};
const held = (f) => [TROWEL, BRUSH, COINS, MACE, 11050, 11058, 10972].map((id) => count(f, id)).join();

async function begin(t, talk) {
  const f = actor(t, talk);
  if (talk.coins) f.player.getInventory().adds(COINS, talk.coins);
  await talkTo(f, talk.npc, talk.by);
  return f;
}
/** Plays on through `boxes` boxes or menus; how many there were. */
async function read(f, talk, boxes = Infinity) {
  const picks = [...(talk.picks ?? [])];
  let read = 0;
  for (; read < boxes && (box(f) || pending(f)); read++) {
    await goOn(f, pending(f) ? picks.shift() : undefined);
    go(f);
    f.nextPick = picks[0];
    if (!box(f) && !pending(f)) go(f, 3);
  }
  return read;
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: the talk ends for a player who has been moved away, at every box`, async (t) => {
    const whole = await begin(t, talk);
    const boxes = await read(whole, talk);
    until(whole, () => stage(whole) === talk.to, "the stage it leads to");
    assert.ok(boxes >= 4, `${boxes} boxes`);
    // A long talk is cut at its last boxes, where its stages and items are.
    for (let cut = Math.max(0, boxes - 14); cut < boxes; cut++) {
      const f = await begin(t, talk);
      await read(f, talk, cut);
      if (!box(f) && !pending(f)) continue;
      const was = [stage(f), held(f)];
      teleTo(f, FAR);
      await goOn(f, pending(f) ? f.nextPick ?? talk.picks?.[0] : undefined);
      go(f, 4);
      assert.deepEqual([stage(f), held(f)], was, `box ${cut}: nothing more comes of it`);
      assert.equal(box(f), null, `box ${cut}: the talk is closed`);
      assert.deepEqual(place(f), FAR);
    }
  });
}

test("another feature's box, or the bank, over a talk ends it and stays; a Continue on that box is its own", async (t) => {
  const talk = TALKS["Tegdak's tools"];
  const f = await begin(t, talk);
  await read(f, talk, 5);
  assert.equal(box(f), "Okay.");
  StatementDialogue.send(f.player, "Somebody else's box.");
  await goOn(f);
  go(f, 3);
  assert.deepEqual([stage(f), count(f, TROWEL)], [1, 0]);

  const banker = await begin(t, talk);
  await read(banker, talk, 5);
  banker.player.getBank(0).open();
  go(banker, 2);
  assert.ok(banker.player.getInterfaceId() > 0, "the bank is open");
  assert.deepEqual([stage(banker), count(banker, TROWEL), box(banker)], [1, 0, null]);
});
