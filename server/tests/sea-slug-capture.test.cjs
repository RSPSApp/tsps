// Run after `yarn build`: node --test tests/sea-slug-capture.test.cjs
// Sea Slug against the talks in rsprox.com recordings of the quest (revisions 241 to 243, normal worlds): the head and the
// chat animation the client is sent with each line. Ticks are 82ae8a2e56814a0a9da1d437506f487b's. Three lines rest on the
// maintainers' reading of a recording that is not public (revision 242); their test says so.
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPCS = {
  caroline: [5067, 2715, 3303, 0], holgart: [5071, 2718, 3303, 0], kennith: [5065, 2766, 3288, 1],
  platformHolgart: [6241, 2782, 3277, 0], kent: [5074, 2795, 3320, 0], islandHolgart: [5069, 2801, 3319, 0],
  bailey: [5066, 2763, 3276, 0],
};
const CHAT_LEFT_HEAD = (231 << 16) | 2;
const CHAT_RIGHT_HEAD = (217 << 16) | 2;

before(async () => {
  h.key = "sea_slug";
  await h.setup([[2716, 3303], [2782, 3277], [2800, 3320]], { definitions: true });
});
after(() => h.teardown());

/** A player at `stage` beside `who`, with every head and chat animation the client is sent. */
function actor(t, who, stage, { items = [], firemaking = 50 } = {}) {
  const [id, x, y, z] = NPCS[who];
  const f = h.actor(t, { stage, at: [x + 1, y, z], items, done: [] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.FIREMAKING, firemaking);
  skills.setCurrentLevel(h.core.Skill.FIREMAKING, firemaking, false);
  f.npc = h.spawn(f, id, [x, y, z]);
  f.heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation, ...rest) => {
    const sent = typeof animation === "number" ? animation : animation.getId();
    if (uid === CHAT_LEFT_HEAD || uid === CHAT_RIGHT_HEAD) f.heads.push({ uid, animation: sent });
    return animate(uid, animation, ...rest);
  };
  return f;
}

/** Plays the talk; returns [speaker, text, chat animation, head sent] per line. */
async function play(f, picks = []) {
  const from = f.said.length;
  const headCalls = () => f.calls.filter((call) => call.name === "sendNpcHeadOnInterface").map((call) => call.args[0]);
  await h.converse(f, () => h.talk(f, f.npc), picks);
  const npcHeads = headCalls();
  let head = 0;
  const lines = f.said.slice(from).filter((line) => line.who !== "menu" && !/StatementDialogue/.test(line.who));
  assert.equal(f.heads.length, lines.length, "one chat animation a line");
  return lines.map((line, i) => [line.who, line.text, f.heads[i].animation, line.who === "PLAYER" ? null : npcHeads[head++]]);
}
const summary = (lines) => lines.map(([who, , animation, head]) => [who, animation, head]);

test("Caroline's start: each line's chat animation and her head (t258-297)", async (t) => {
  const lines = await play(actor(t, "caroline", 0), ["Yes."]);
  assert.deepEqual(summary(lines), [
    ["PLAYER", 567, null], ["Caroline", 610, 5067], ["PLAYER", 554, null], ["Caroline", 589, 5067], ["Caroline", 576, 5067],
    ["PLAYER", 588, null], ["Caroline", 577, 5067], ["Caroline", 555, 5067], ["PLAYER", 588, null], ["Caroline", 589, 5067],
    ["PLAYER", 588, null], ["Caroline", 589, 5067],
  ]);
});

test("Witchaven's Holgart speaks with his spawn's head 5071, before and after the repair (t315-340, t379-393)", async (t) => {
  const paste = await play(actor(t, "holgart", 1, { items: [h.core.ItemIdentifiers.SWAMP_PASTE] }));
  assert.deepEqual(summary(paste), [
    ["PLAYER", 567, null], ["Holgart", 567, 5071], ["PLAYER", 588, null], ["Holgart", 611, 5071], ["PLAYER", 554, null],
    ["Holgart", 588, 5071], ["Holgart", 589, 5071], ["PLAYER", 554, null], ["Holgart", 588, 5071],
  ]);
  const after = await play(actor(t, "holgart", 3), ["Will you take me there?"]);
  assert.deepEqual(summary(after), [["PLAYER", 567, null], ["Holgart", 589, 5071], ["PLAYER", 554, null], ["Holgart", 588, 5071]]);
});

test("coming back with the paste: Holgart takes it and mends the boat; with only tar he does not (Wiki)", async (t) => {
  const I = h.core.ItemIdentifiers;
  const back = actor(t, "holgart", 2, { items: [I.SWAMP_TAR, I.SWAMP_PASTE] });
  assert.deepEqual((await play(back)).map(([, text]) => text), ["Hello Holgart.",
    "Hello m'hearty. Did you manage to make some swamp paste?", "Yes, I have some here.", "Superb, this looks great."]);
  assert.deepEqual([I.SWAMP_PASTE, I.SWAMP_TAR].map((id) => back.player.getInventory().getAmount(id)), [0, 1]);
  const tar = actor(t, "holgart", 2, { items: [I.SWAMP_TAR] });
  assert.equal((await play(tar))[2][1], "I'm afraid not.");
  assert.equal(tar.player.getInventory().getAmount(I.SWAMP_TAR), 1);
});

test("Kennith speaks with his spawn's head 5065 in all three talks (t453-468, t735-753, t778-793)", async (t) => {
  const N = (animation) => ["Kennith", animation, 5065];
  const P = (animation) => ["PLAYER", animation, null];
  for (const [stage, expected] of [
    [3, [P(554), N(610), P(554), N(610), N(611), P(589)]],
    [7, [P(554), N(610), P(589), N(571), P(575), N(572), P(589)]],
    [9, [P(589), N(554), P(567), N(554), P(588), N(588)]],
  ]) assert.deepEqual(summary(await play(actor(t, "kennith", stage))), expected, `stage ${stage}`);
});

test("the platform's Holgart speaks with his spawn's head 6241, the island's with 5069 (t525-536, t602-606, t856-863)", async (t) => {
  assert.deepEqual(summary(await play(actor(t, "platformHolgart", 4))), [
    ["PLAYER", 575, null], ["Holgart", 576, 6241], ["PLAYER", 576, null], ["Holgart", 576, 6241],
  ]);
  assert.deepEqual(summary(await play(actor(t, "platformHolgart", 11))), [
    ["PLAYER", 554, null], ["Holgart", 589, 6241], ["PLAYER", 567, null],
  ]);
  assert.deepEqual(summary(await play(actor(t, "islandHolgart", 6))), [["PLAYER", 589, null], ["Holgart", 592, 5069]]);
});

test("Kent's talk and his slug scene (t564-591; from his call on, 342140e743014fd5a3a74fe34409a832 t4993-5005)", async (t) => {
  const f = actor(t, "kent", 5);
  await h.converse(f, () => h.talk(f, f.npc)); // to "wait!", which follows three ticks after the talk
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  await h.converse(f, async () => {});
  assert.equal(f.said.at(-1).text, "Yuck! Thanks Kent.");
  assert.deepEqual(f.heads.map((head) => head.animation), [568, 589, 590, 554, 589, 588, 589, 589, 589, 571, 589, 571]);
});

test("Bailey's torch and Caroline's thanks, lines with the player's name included (t632-662, t891-911, t915, t918)", async (t) => {
  assert.deepEqual(summary(await play(actor(t, "bailey", 6))), [
    ["PLAYER", 567, null], ["Bailey", 573, 5066], ["PLAYER", 588, null], ["Bailey", 588, 5066], ["PLAYER", 589, null],
    ["Bailey", 589, 5066], ["Bailey", 588, 5066], ["Bailey", 589, 5066], ["Bailey", 576, 5066],
  ]);
  assert.deepEqual(summary(await play(actor(t, "caroline", 11))), [
    ["PLAYER", 567, null], ["Caroline", 567, 5067], ["Caroline", 611, 5067], ["Caroline", 589, 5067], ["PLAYER", 588, null],
    ["Caroline", 590, 5067], ["Caroline", 590, 5067], ["PLAYER", 567, null], ["Caroline", 567, 5067],
  ]);
});

test("Holgart's talk after the repair turned down, and Kent once the slug is off (the maintainers' reading, revision 242, not public)", async (t) => {
  const holgart = await play(actor(t, "holgart", 3), ["I'm keeping away from there."]);
  assert.deepEqual(holgart.slice(-2), [
    ["PLAYER", "I'm keeping away from there.", 588, null], ["Holgart", "Fair enough m'hearty.", 588, 5071],
  ]);
  const kent = await play(actor(t, "kent", 6));
  assert.deepEqual(kent, [["PLAYER", "Hello.", 567, null], ["Kent", "Oh my, I must get back to shore.", 571, 5074]]);
});

test("a line no recording we know of has keeps the default animation, with the spawn's head", async (t) => {
  const lines = await play(actor(t, "kennith", 5));
  const [, , animation, head] = lines.find(([who]) => who === "Kennith");
  assert.equal(lines.find(([who]) => who === "Kennith")[1], "I want to see daddy!");
  assert.equal(head, 5065);
  assert.ok([588, 589].includes(animation));
});
