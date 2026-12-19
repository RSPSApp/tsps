// From server/: node --test tests/legends-quest-journal.test.cjs (after yarn build).
//
// Legends' Quest's journal against the eleven different texts the user's capture "Legends' Quest" (rev 243)
// opens (the other seven openings repeat one of them): each line as live wrote it, with live's
// @qj_normal@ / @qj_highlight@ as the navy and dark red they stand for. Then the stages no opening covers:
// only recorded sentences, the history growing with the stage, nothing told before it happened.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { createCommon, STAGE, ITEM, VARP } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const { createJournal, QUEST_COMPLETE } = require("../plugins/quests/legendsquest/Journal.LegendsQuest");

h.key = "legends_quest";
const AXE = 1359; // rune_axe, the capture's
const colours = (line) => line.replace(/@qj_normal@/g, "<col=000080>").replace(/@qj_highlight@/g, "<col=800000>");

// Until the quest's entry file uses this journal, the test builds it on a quest handle of its own.
const ENTRY = require.resolve("../plugins/quests/quests/LegendsQuest.Quest.js");
const STAND_IN = !/legendsquest\/Journal\.LegendsQuest/.test(fs.readFileSync(ENTRY, "utf8"));
let journal = null;
if (STAND_IN) {
  const entry = new Module(ENTRY);
  entry.filename = ENTRY;
  entry.loaded = true;
  entry.exports = function registerLegendsQuestStandIn(api) {
    const common = createCommon(api);
    journal = createJournal(common);
    common.setQuest(QuestRuntime.registerQuest(api, {
      key: "legends_quest", name: "Legends' Quest", varpId: VARP, startedValue: STAGE.STARTED,
      completionValue: STAGE.COMPLETE, questPoints: 4, buildJournal: journal.buildJournal, journalAsSent: true,
    }));
  };
  require.cache[ENTRY] = entry;
}

before(async () => { await h.setup([[2724, 3368]]); });
after(() => h.teardown());

function lines(t, stage, items = []) {
  const f = h.actor(t, { stage, at: [2724, 3368, 0], done: [] });
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  const quest = h.quest();
  return quest.buildJournal(f.player, quest);
}

const RECORDED = [
  {
    name: "stage 1 without the notes (t317)", stage: STAGE.STARTED, items: [AXE, ITEM.MACHETE],
    lines: [
      "@qj_highlight@Radimus Erkle@qj_normal@ asked me to map the @qj_highlight@Kharazi jungle@qj_normal@ and bring",
      "@qj_highlight@@qj_normal@back a @qj_highlight@gift@qj_normal@ to display in the @qj_highlight@Legends' Guild@qj_normal@.",
      "@qj_normal@To get into the @qj_highlight@Kharazi jungle@qj_normal@ I'll need:-",
      "<str>An Axe",
      "<str>A Machete",
      "@qj_normal@The @qj_highlight@Radimus notes@qj_normal@.",
    ],
  },
  {
    name: "stage 1 with everything to map (t549)", stage: STAGE.STARTED, items: [AXE, ITEM.MACHETE, ITEM.RADIMUS_NOTES, ITEM.PAPYRUS, ITEM.CHARCOAL],
    lines: [
      "@qj_highlight@Radimus Erkle@qj_normal@ asked me to map the @qj_highlight@Kharazi jungle@qj_normal@ and bring",
      "@qj_highlight@@qj_normal@back a @qj_highlight@gift@qj_normal@ to display in the @qj_highlight@Legends' Guild@qj_normal@.",
      "@qj_normal@To get into the @qj_highlight@Kharazi jungle@qj_normal@ I'll need:-",
      "<str>An Axe",
      "<str>A Machete",
      "<str>The Radimus notes",
      "<str>I have the Machete, Axe and Radimus notes which I need to",
      "<str>get into the Kharazi jungle.",
      "@qj_normal@To map the @qj_highlight@Kharazi jungle@qj_normal@ I'll need:",
      "<str>Papyrus",
      "<str>Charcoal",
      "<str>I have the papyrus and the charcoal which I need to map the",
      "<str>Kharazi jungle.",
      "@qj_normal@I need to @qj_highlight@map@qj_normal@ the @qj_highlight@Kharazi jungle@qj_normal@.",
    ],
  },
  {
    name: "stage 2 (t656)", stage: STAGE.MAPPED, items: [ITEM.RADIMUS_NOTES_COMPLETE],
    lines: [
      "@qj_highlight@Radimus Erkle@qj_normal@ asked me to map the @qj_highlight@Kharazi jungle@qj_normal@ and bring",
      "@qj_highlight@@qj_normal@back a @qj_highlight@gift@qj_normal@ to display in the @qj_highlight@Legends' Guild@qj_normal@.",
      "<str>I have mapped the Kharazi jungle for Radimus Erkle.",
      "@qj_normal@I need to make friends with a @qj_highlight@Kharazi tribesperson@qj_normal@ and bring",
      "@qj_highlight@@qj_normal@back",
      "@qj_normal@a @qj_highlight@gift@qj_normal@ which can be displayed in the @qj_highlight@Legends' Guild@qj_normal@.",
    ],
  },
  {
    name: "stage 5 (t1398)", stage: STAGE.AGREED, items: [],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "@qj_normal@I agreed to help @qj_highlight@Gujuo@qj_normal@ by releasing @qj_highlight@Ungadulu the shaman@qj_normal@,",
      "@qj_highlight@@qj_normal@who is being held in some @qj_highlight@caves@qj_normal@ in @qj_highlight@North West Kharazi@qj_normal@.",
    ],
  },
  {
    name: "stage 7 (t1624)", stage: STAGE.MET_UNGADULU, items: [],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "@qj_highlight@Ungadulu@qj_normal@ is acting weird and talking a lot of nonsense,",
      "@qj_highlight@@qj_normal@perhaps someone else can help me understand what he's",
      "@qj_highlight@@qj_normal@talking about.",
      "@qj_normal@I need to get some @qj_highlight@Yommi tree seeds@qj_normal@ from @qj_highlight@Ungadulu@qj_normal@.",
    ],
  },
  {
    name: "stage 8 with no bowl (t1885)", stage: STAGE.VESSEL, items: [],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "<str>Ungadulu acted strange, but he mentioned sacred water.",
      "@qj_normal@Gujuo mentioned a @qj_highlight@blessed vessel@qj_normal@ made from @qj_highlight@metal@qj_normal@ of the",
      "@qj_normal@@qj_highlight@@qj_highlight@sun@qj_normal@. @qj_normal@Perhaps I can get some @qj_highlight@sacred water@qj_normal@ with this?",
    ],
  },
  {
    name: "stage 8 with a gold bowl and the Book of Binding (t2778)", stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL, ITEM.BINDING_BOOK],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "<str>Ungadulu acted strange, but he mentioned sacred water.",
      "<str>Gujuo said I need a blessed vessel of sun metal.",
      "@qj_normal@I have a @qj_highlight@golden bowl@qj_normal@, now it needs to be @qj_highlight@blessed@qj_normal@.",
      "@qj_normal@I found a @qj_highlight@Book of Binding@qj_normal@ which may provide some clue as to",
      "@qj_highlight@@qj_normal@how I can release @qj_highlight@Ungadulu@qj_normal@.",
    ],
  },
  {
    name: "stage 8 with a blessed bowl and the book (t3231)", stage: STAGE.VESSEL, items: [ITEM.BLESSED_BOWL, ITEM.BINDING_BOOK],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "<str>Ungadulu acted strange, but he mentioned sacred water.",
      "<str>Gujuo said I need a blessed vessel of sun metal.",
      "@qj_normal@I have a @qj_highlight@blessed golden bowl@qj_normal@, now I need some @qj_highlight@sacred water@qj_normal@.",
      "@qj_normal@I found a @qj_highlight@Book of Binding@qj_normal@ which may provide some clue as to",
      "@qj_highlight@@qj_normal@how I can release @qj_highlight@Ungadulu@qj_normal@.",
    ],
  },
  {
    name: "stage 20 (t5549)", stage: STAGE.DAGGER, items: [],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "<str>Ungadulu acted strange, but he mentioned sacred water.",
      "<str>I used sacred water on the flames to get into the octogram.",
      "<str>I used the book of binding on Ungadulu and ",
      "<str>a demon called Nezikchened appeared! I think Ungadulu is",
      "<str>possessed by this demon.",
      "<str>I used the Book of Binding to force the demon Nezikchened",
      "<str>out of Ungadulu. Then I slew the demon.",
      "<str>Ungadulu studies supernatural spirits!",
      "<str>I used sacred water to germinate the Yommi tree seeds that",
      "<str>Ungadulu gave me.",
      "<str>Gujuo said the sacred water source is in the Viyeldi Caves. I",
      "<str>had to make a Bravery Potion in order to enter the caves. The",
      "<str>Viyeldi Caves are under the caves where Ungadulu is.",
      "<str>I fixed chunks of crystal into a dragon heart shape.",
      "<str>I made a glowing dragon heart stone from chunks of crystal",
      "<str>which gave me access to a strange cave.",
      "<str>A strange spirit seems to be guarding the sacred water.",
      "<str>The spirit gave me a dagger and said I have to kill Viyeldi with",
      "<str>it if I want to get some sacred water.",
      "@qj_normal@The @qj_highlight@spirit@qj_normal@ said I should return the @qj_highlight@dagger@qj_normal@ to him once I had",
      "@qj_normal@@qj_highlight@@qj_highlight@killed Viyeldi@qj_normal@.",
      "@qj_normal@I have a death dagger from the @qj_highlight@spirit@qj_normal@, @qj_highlight@Echned Zekin@qj_normal@, who",
      "@qj_highlight@@qj_normal@asked me to kill @qj_highlight@Viyeldi@qj_normal@.",
      "@qj_normal@I need to find a way to get some @qj_highlight@sacred water@qj_normal@.",
    ],
  },
  {
    name: "stage 45 (t8183)", stage: STAGE.GILDED, items: [ITEM.GILDED_TOTEM],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "<str>Ungadulu acted strange, but he mentioned sacred water.",
      "<str>I used sacred water on the flames to get into the octogram.",
      "<str>I used the book of binding on Ungadulu and ",
      "<str>a demon called Nezikchened appeared! I think Ungadulu is",
      "<str>possessed by this demon.",
      "<str>I used the Book of Binding to force the demon Nezikchened",
      "<str>out of Ungadulu. Then I slew the demon.",
      "<str>Ungadulu studies supernatural spirits!",
      "<str>I used sacred water to germinate the Yommi tree seeds that",
      "<str>Ungadulu gave me.",
      "<str>Gujuo said the sacred water source is in the Viyeldi Caves. I",
      "<str>had to make a Bravery Potion in order to enter the caves. The",
      "<str>Viyeldi Caves are under the caves where Ungadulu is.",
      "<str>I fixed chunks of crystal into a dragon heart shape.",
      "<str>I made a glowing dragon heart stone from chunks of crystal",
      "<str>which gave me access to a strange cave.",
      "<str>A strange spirit seems to be guarding the sacred water.",
      "<str>The spirit gave me a dagger and said I have to kill Viyeldi with",
      "<str>it if I want to get some sacred water.",
      "<str>The spirit Echnid Zekin gave me a dagger and asked me to kill",
      "<str>Viyeldi. The spirit turned out to be a demon in disguise. I",
      "<str>wasn't tricked, though and I defeated the demon with",
      "<str>Ungadulu's help.",
      "<str>I made a Yommi tree totem pole by growing a Yommi tree and",
      "<str>watering it with sacred water.",
      "<str>I used the totem pole on the Kharazi's polluted totem pole",
      "<str>and the demon Nezikchened appeared again.",
      "<str>I tried to replace the Kharazi's polluted totem pole with the",
      "<str>new one but Nezikchened appeared.",
      "<str>I fought Nezikchened and finally defeated him.",
      "<str>I replaced the Kharazi's polluted totem pole with the new one.",
      "<str>Gujuo gave me a fine gilded totem pole for freeing the",
      "<str>Kharazi jungle from Nezikchened's demonic power.",
      "@qj_normal@This @qj_highlight@gilded totem pole@qj_normal@ will make a fine addition to the @qj_highlight@Legends'",
      "@qj_normal@@qj_highlight@Guild@qj_normal@!",
    ],
  },
  {
    name: "stage 50 (t8332)", stage: STAGE.RETURNED, items: [],
    lines: [
      "<str>Radimus Erkle asked me to map the Kharazi jungle, establish",
      "<str>friendly relations with the Kharazi tribe, and bring back a gift",
      "<str>to display in the Legends Guild.",
      "<str>I've mapped the Kharazi Jungle for Radimus Erkle.",
      "<str>A jungle forester took a copy of my Kharazi map and gave me",
      "<str>a bullroarer which I used to attract Gujuo's attention.",
      "<str>I agreed to help Gujuo by freeing Ungadulu the shaman. He is",
      "<str>in some caves in North West Kharazi.",
      "<str>The Shaman Ungadulu is trapped in a flaming octagram.",
      "<str>Ungadulu acted strange, but he mentioned sacred water.",
      "<str>I used sacred water on the flames to get into the octogram.",
      "<str>I used the book of binding on Ungadulu and ",
      "<str>a demon called Nezikchened appeared! I think Ungadulu is",
      "<str>possessed by this demon.",
      "<str>I used the Book of Binding to force the demon Nezikchened",
      "<str>out of Ungadulu. Then I slew the demon.",
      "<str>Ungadulu studies supernatural spirits!",
      "<str>I used sacred water to germinate the Yommi tree seeds that",
      "<str>Ungadulu gave me.",
      "<str>Gujuo said the sacred water source is in the Viyeldi Caves. I",
      "<str>had to make a Bravery Potion in order to enter the caves. The",
      "<str>Viyeldi Caves are under the caves where Ungadulu is.",
      "<str>I fixed chunks of crystal into a dragon heart shape.",
      "<str>I made a glowing dragon heart stone from chunks of crystal",
      "<str>which gave me access to a strange cave.",
      "<str>A strange spirit seems to be guarding the sacred water.",
      "<str>The spirit gave me a dagger and said I have to kill Viyeldi with",
      "<str>it if I want to get some sacred water.",
      "<str>The spirit Echnid Zekin gave me a dagger and asked me to kill",
      "<str>Viyeldi. The spirit turned out to be a demon in disguise. I",
      "<str>wasn't tricked, though and I defeated the demon with",
      "<str>Ungadulu's help.",
      "<str>I made a Yommi tree totem pole by growing a Yommi tree and",
      "<str>watering it with sacred water.",
      "<str>I used the totem pole on the Kharazi's polluted totem pole",
      "<str>and the demon Nezikchened appeared again.",
      "<str>I tried to replace the Kharazi's polluted totem pole with the",
      "<str>new one but Nezikchened appeared.",
      "<str>I fought Nezikchened and finally defeated him.",
      "<str>I replaced the Kharazi's polluted totem pole with the new one.",
      "<str>After mapping the Kharazi jungle for Radimus Erkle I freed",
      "<str>the jungle from the power of a foul demon called",
      "<str>Nezikchened.",
      "<str>In return for this heroic action, Gujuo of the Kharazi tribe",
      "<str>presented me with a gilded totem pole.",
      "<str>I've handed the totem pole and map over to Radimus.",
      "@qj_highlight@Radimus@qj_normal@ asked me to join him inside the @qj_highlight@Legends' Guild@qj_normal@ to",
      "@qj_highlight@@qj_normal@discuss my reward.",
    ],
  },
];

for (const opening of RECORDED) {
  test(`recorded journal: ${opening.name}`, (t) => {
    assert.deepEqual(lines(t, opening.stage, opening.items), opening.lines.map(colours));
  });
}

test("the journal is the quest's own and is sent as written", () => {
  const quest = h.quest();
  assert.equal(quest.journalAsSent, true);
  assert.equal(typeof quest.buildJournal, "function");
});

test("stage 1: what is not held is asked for, what is held is struck; the map's needs come once the jungle's are met", (t) => {
  const bare = lines(t, STAGE.STARTED, []);
  assert.deepEqual(bare.slice(3), [
    "<col=000080>An <col=800000>Axe<col=000080>.", "<col=000080>A <col=800000>Machete<col=000080>.",
    "<col=000080>The <col=800000>Radimus notes<col=000080>.",
  ]);
  const ready = lines(t, STAGE.STARTED, [AXE, ITEM.MACHETE, ITEM.RADIMUS_NOTES]);
  assert.deepEqual(ready.slice(3, 6), ["<str>An Axe", "<str>A Machete", "<str>The Radimus notes"]);
  assert.equal(ready.some((line) => line.includes("To map the")), true);
  assert.deepEqual(ready.slice(-2), ["<col=000080><col=800000>Papyrus<col=000080>.", "<col=000080><col=800000>Charcoal<col=000080>."]);
  assert.equal(ready.some((line) => line.includes("I need to <col=800000>map")), false, "not before the papyrus and charcoal");
  // A pickaxe is no axe.
  assert.equal(lines(t, STAGE.STARTED, [1275])[3], "<col=000080>An <col=800000>Axe<col=000080>.");
});

test("not started: nothing of the quest's own", (t) => {
  assert.deepEqual(lines(t, STAGE.NOT_STARTED), []);
});

test("unrecorded stages: recorded sentences only, a history that only grows, nothing told early", (t) => {
  const known = new Set(RECORDED.flatMap((opening) => opening.lines.map(colours)));
  const strike = (line) => line.replace(/^<str>/, "").replace(/<col=[0-9a-f]+>/g, "");
  const knownPlain = new Set([...known].map(strike));
  let previous = [];
  for (let stage = STAGE.BULLROARER; stage <= STAGE.COMPLETE; stage++) {
    const text = lines(t, stage);
    assert.equal(text.length > 0, true, `stage ${stage}`);
    for (const line of text) {
      if (line === QUEST_COMPLETE) continue;
      assert.equal(known.has(line) || knownPlain.has(strike(line)), true, `stage ${stage}: "${line}" is no recorded sentence`);
    }
    const history = text.filter((line) => line.startsWith("<str>"));
    if (stage < STAGE.GILDED) {
      assert.deepEqual(history.slice(0, previous.length), previous, `stage ${stage} keeps what ${stage - 1} told`);
      previous = history;
    }
  }
  // The stage-5 opening's history is exactly what 3 and 4 have reached.
  const five = RECORDED.find((opening) => opening.stage === STAGE.AGREED).lines.filter((line) => line.startsWith("<str>"));
  assert.deepEqual(lines(t, STAGE.AGREED).filter((line) => line.startsWith("<str>")), five);
  assert.equal(lines(t, STAGE.BULLROARER).some((line) => line.includes("Gujuo")), false, "Gujuo is not met at stage 3");
  // Demon and totem: told only once done.
  assert.equal(lines(t, STAGE.DAGGER).some((line) => line.includes("I wasn't tricked")), false);
  assert.equal(lines(t, STAGE.GILDED - 1).some((line) => line.includes("gilded totem pole")), false);
});

test("training and the finished quest: Radimus's line stays open until the last claim, then the quest is complete", (t) => {
  const open = RECORDED.at(-1).lines.slice(-2).map(colours);
  for (const stage of [STAGE.TRAINED_1, STAGE.TRAINED_2, STAGE.TRAINED_3, STAGE.TRAINED_4]) {
    assert.deepEqual(lines(t, stage), RECORDED.at(-1).lines.map(colours), `stage ${stage} reads as 50`);
    assert.deepEqual(lines(t, stage).slice(-2), open);
  }
  const done = lines(t, STAGE.COMPLETE);
  assert.equal(done.at(-1), QUEST_COMPLETE);
  assert.deepEqual(done.slice(-3, -1), ["<str>Radimus asked me to join him inside the Legends' Guild to", "<str>discuss my reward."]);
  assert.equal(done.slice(0, -1).every((line) => line.startsWith("<str>")), true, "all struck");
});
