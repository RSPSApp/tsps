// From server/ after `yarn build`: node --test tests/spirits-elid-chat-heads.test.cjs
//
// The chat heads of Spirits of the Elid, as public recordings on normal worlds show them. The quest: rsprox.com, revision 243,
// December 2026, 3bcd4d934dca449cb8999543ee016750, 090b26996c5d49af911eafc5632da7ea, 3b14d17c959d451686c0a768c7e28eab,
// 79a10e326abf447d9a724c0eda50aba9 and 6c40d2b021e84aa0952d3b9f4719dbae. After it: rsprox.net 3023, 3199 and 332, revisions 230
// to 232. Every line two of them share has the same head in both. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const AWUSAH = 4756, GHASLOR = 4745, HALLAK = 4741, GENIE = 4738, SHIRATTI = 4760, NKUKU = 4748, NIRRIE = 4739, TIRRIE = 4740, HABIBAH = 4750;
const SOLE = 6791;
const DEAL = { "quest.spirits_of_the_elid.bits": 1 << 7 };

before(async () => {
  h.key = "spirits_of_the_elid";
  // These ticks land stars; none may reach the world's own save.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3440, 2912], [3353, 9544], [3371, 9311]], { definitions: true });
  new (require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader").GroundItemSpawnDefinitionLoader)().load();
});
after(h.teardown);

/** Plays a talk with an NPC of the test's own; [head, who, words] of every line. */
async function play(t, npcId, stage, picks = [], { items = [], attributes = {} } = {}) {
  const f = h.actor(t, { stage, at: [3439, 2911, 0], items, attributes, done: [] });
  const sender = f.player.getPacketSender(), heads = {};
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  await h.talk(f, h.spawn(f, npcId, [3439, 2912, 0]));
  const seen = [], left = [...picks];
  for (let i = 0; i < 60 && h.shown(f); i++) {
    const line = h.shown(f);
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.who, line.text]);
    await h.continueLine(f);
  }
  return seen;
}

// [talk, NPC, stage, picks, heads in order, options]
const TALKS = [
  // 3bcd4d93 t738-788
  ["the start", AWUSAH, 0, ["I am an adventurer in search of quests.", "Any idea how you got this curse?", "Yes."],
    [568, 567, 591, 554, 613, 610, 554, 595, 595, 567, 567]],
  // 3bcd4d93 t812-861
  ["Ghaslor's ballad", GHASLOR, 10, ["I am trying to find out the cause of this town's curse.", "River spirits, what are they?"],
    [567, 554, 589, 554, 591, 555, 595, 593, 589, 568, 567]],
  // 3bcd4d93 t1303-1370
  ["the spirits", HALLAK, 30, ["I come as an emissary from the people of Nardah.", "Is there anything they can do to get their fountain working again?"],
    [589, 588, 588, 591, 589, 588, 555, 592, 615, 617, 617, 555, 591, 588, 589]],
  // 3bcd4d93 t1540-1594
  ["where the statuette went", AWUSAH, 35, [], [568, 568, 573, 589, 591, 589, 571, 591, 593, 613, 611, 554, 612, 588, 591]],
  // 3bcd4d93 t1675-1715
  ["the genie's deal", GENIE, 40, ["I'm after a statue that was thrown down here.", "Maybe I can make a deal for it?", "Ok I agree to the deal."],
    [616, 554, 594, 569, 554, 594, 606, 588]],
  // After the quest: rsprox.net 3023 t965-2592 (rev 231), 332 t1276-1278 (rev 230) and 3199 t9393-10259 (rev 232).
  ["the spirits' sentences", NIRRIE, 60, ["Wow how do you finish each others sentences like that?"], [567, 567, 589, 571, 589, 589, 588, 614, 589, 589, 588, 588]],
  ["what the spirits are", NIRRIE, 60, ["What manner of beings are you?", "Tell me more of Elidinis."], [567, 567, 589, 554, 591, 588, 591, 588, 588, 570]],
  ["Nardarine's story", NIRRIE, 60, ["Don't many other towns not follow Elidinis?", "Yes I would like to hear this story."],
    [567, 567, 589, 555, 589, 589, 567, 590, 591, 591, 591, 591, 591, 591, 590, 589, 591, 591, 591, 567]],
  ["another day", NIRRIE, 60, ["Don't many other towns not follow Elidinis?", "Maybe another day."], [567, 567, 589, 555, 589, 589, 588]],
  ["Habibah", HABIBAH, 60, [], [554, 567]],
  ["a wish", GENIE, 60, ["You're a genie, grant me a wish.", "Well you seem quite scary."], [616, 567, 616, 594, 567, 568, 615, 575]],
  ["the dark", GENIE, 60, ["Why are you sitting here in the dark?", "Very pleasant, the snakes are a nice touch."], [616, 554, 593, 569, 567, 594]],
  ["looking around", GENIE, 60, ["I'm just looking around."], [616, 567, 589, 595, 575]],
  ["off now", GENIE, 60, ["You're a genie, grant me a wish.", "Well I must be off now."], [616, 567, 616, 594, 588, 606]],
  // The same words on the speakers' other pages (3023 t965-969; 3bcd4d93 t1675).
  ["Tirrie after the quest", TIRRIE, 60, [], [567, 567, 589]],
  ["Hallak after the quest", HALLAK, 60, [], [567, 567, 589]],
  ["the genie before the quest", GENIE, 0, [], [616]],
  ["the genie before the mayor's crevice", GENIE, 35, [], [616]],
  // 3bcd4d93 t1727-1743
  ["the sole", GENIE, 50, [], [555, 567, 567, 556, 591], { items: [SOLE], attributes: DEAL }],
];

for (const [name, npcId, stage, picks, heads, options] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const seen = await play(t, npcId, stage, picks, options);
    assert.deepEqual(seen.map(([head]) => head), heads, JSON.stringify(seen));
  });
}

test("Ghaslor's own page after the quest: his recorded greeting (3bcd4d93 t812), and the default head for the rest", async (t) => {
  const seen = await play(t, GHASLOR, 60);
  assert.deepEqual(seen[0], [567, "Ghaslor the Elder", "Good day to you."]);
  assert.deepEqual(new Set(seen.slice(1).map(([head]) => head)), new Set([DEFAULT_HEAD]), JSON.stringify(seen));
});

test("the data holds those lines and no others", async (t) => {
  const data = require("../plugins/quests/data/spirits-of-the-elid-chatheads.json");
  const played = new Map();
  for (const [, npcId, stage, picks, , options] of TALKS) {
    for (const [head, who, words] of await play(t, npcId, stage, picks, options)) played.set(`${who === "PLAYER" ? "player" : who}|${words}`, head);
  }
  // Said at the ancestral doors and at the genie's lamp, not in a talk (rsprox.net 3023 t17, 3199 t9217 and t9303).
  played.set("player|That's odd. I wonder what I can have forgotten.", 554);
  played.set("Genie|Hey get your hands off my house.", 614);
  played.set("Genie|Hey, no casting spells on my house!", 614);
  const stored = Object.entries(data).flatMap(([who, lines]) => Object.entries(lines).map(([words, head]) => [`${who}|${words}`, head]));
  assert.deepEqual(new Map([...stored].sort()), new Map([...played].sort()));
});

test("the lines at the ancestral doors and at the genie's lamp have their recorded heads", async (t) => {
  const { CacheDefinitions } = h.core;
  const headed = (f) => { const heads = {}, sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender); sender.sendInterfaceAnimation = (uid, id) => { heads[uid] = id; return animate(uid, id); }; return heads; };
  const door = h.actor(t, { stage: 25, at: [3353, 9543, 0], items: [6792, 6793], done: [] }), doorHeads = headed(door);
  h.tick(door);
  await door.connection.dispatch([{ type: "object_option", id: 10427, x: 3353, y: 9544, clickType: 1 }]);
  for (let i = 0; i < 10 && !h.shown(door); i++) h.tick(door);
  assert.match(h.shown(door).text, /^The ancestral key seems to fit the lock perfectly/);
  await h.continueLine(door);
  assert.deepEqual([h.shown(door)?.text, doorHeads[PLAYER_HEAD]], ["That's odd. I wonder what I can have forgotten.", 554]);
  const spell = CacheDefinitions.getSpellByName("Telekinetic Grab");
  for (const [packet, words] of [
    [{ type: "ground_item_action", itemId: 6796, x: 3369, y: 9317, option: "Take" }, "Hey get your hands off my house."],
    [{ type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: 6796, x: 3369, y: 9317 }, "Hey, no casting spells on my house!"],
  ]) {
    const f = h.actor(t, { stage: 60, at: [3369, 9317, 0], items: [563, 556, 594], done: [] }), heads = headed(f);
    f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 40);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.MAGIC, 40, false);
    h.ticks(f, 3);
    await f.connection.dispatch([packet]);
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
    assert.deepEqual([h.shown(f)?.text, heads[NPC_HEAD]], [words, 614]);
  }
});

test("lines no public recording read shows keep the default head", async (t) => {
  for (const [npcId, stage, picks] of [[SHIRATTI, 10, ["What is that key on display?"]], [NKUKU, 10, []], [AWUSAH, 10, ["I am working on it."]]]) {
    const seen = await play(t, npcId, stage, picks);
    assert.ok(seen.length > 0);
    // Awusah greets with the same words after the spirits, where they are recorded.
    const unrecorded = seen.filter(([, , words]) => !/^Many salutations/.test(words));
    assert.deepEqual(new Set(unrecorded.map(([head]) => head)), new Set([DEFAULT_HEAD]), JSON.stringify(seen));
  }
});
