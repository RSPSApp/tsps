// Run after `yarn build`: node --test tests/enlightened-journey-chat-heads.test.cjs
//
// The chat heads of Enlightened Journey as public recordings on normal worlds show them
// (docs/quests/enlightened-journey/README.md lists them). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const DATA = path.resolve(__dirname, "../plugins/quests/data/enlightened-journey-chatheads.json");

const PAGE = "Enlightened Journey", AFTER = "Auguste";
const AUGUSTE = 4715, BESIDE = [2809, 3355, 0], AUGUSTE_AT = [2810, 3356, 0];
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const P = "player", A = "npc";
const RETURN_CHECK = "quest.enlightened_journey.return_check"; // Auguste has told of his enterprise
const heard = new Set();
let I;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([[2808, 3355], [2938, 3421]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** Talk -> how it starts, the menus' picks, and every line live said with its head. */
const TALKS = {
  // f25e24421fd04274975bcbc9cc9dfa95 ticks 21844-21916
  "the start": [{ stage: 0 }, ["Yes."], [
    [569, A, "Greetings! Would you like to be my number one accomplice? I mean, assistant?"],
    [554, P, "Who are you?"],
    [568, A, "I am Auguste. I am going to be the first balloonist in all of Gielinor!"],
    [575, P, "Balloo-what? I thought only monks lived on Entrana."],
    [593, A, "Well, they do... I was a monk. But I'm so sick of living on this island! I want to explore new frontiers!"],
    [605, P, "And go where no man has gone before?"],
    [568, A, "Maybe! That sounds good. I was thinking just over to Taverley, though."],
    [554, P, "Why not take the boat then?"],
    [615, A, "Ugh! Ocean! Don't talk to me about the ocean...oh dear...I feel ill."],
    [572, P, "Whoa, ok, no ocean. How exactly are you going to get off the island, then?"],
    [589, A, "I have devised a new way to travel. But I need an assistant balloonist to help me build my design."],
    [554, A, "Are you an experienced adventurer willing to help me?"],
    [567, P, "Yes! Sign me up."],
    [567, A, "Wonderful! Let's get started."],
    [575, P, "Wait, I still don't know exactly what we're doing."],
    [572, A, "Of course, of course, how foolish of me. Well, we are going to make a balloon."],
    [575, P, "Which is what exactly?"],
    [567, A, "Let me show you!"],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1215-1277
  "his explanation": [{ stage: 6 }, ["Umm, yes. What's your point?"], [
    [606, P, "How exactly do you plan to get to Taverley in that? How will it work?"],
    [568, A, "Have you noticed how ashes float above fires for long periods of time?"],
    [575, P, "What's your point?"],
    [568, A, "Don't you see? It's the hot air! It rises, taking the ashes with it."],
    [569, A, "I had this epiphany while I was at the glass blower's house. If we pump hot air into an envelope it will rise because it is lighter than the cold air around it."],
    [575, P, "Come again?"],
    [590, A, "We are going to sew a big sack and light a fire under it. Once the sack fills with hot air it will begin to rise, taking us along with it in the basket."],
    [597, P, "You seem pretty confident about this. Have you tested it?"],
    [611, A, "Well, no. You see, I don't have the materials here to make any test balloons."],
    [567, A, "That's where you come in!"],
    [568, A, "You are going to collect materials for two test runs of the balloon."],
    [568, A, "You will need to get three sheets of papyrus, one ball of wool, one full sack of potatoes, and one unlit candle."],
    [575, P, "What am I supposed to do with all of that junk?"],
    [589, A, "When you have all of it, bring it to me and I'll explain what to do next. Any questions?"],
    [588, P, "Where do I get all this stuff?"],
    [615, A, "You're the adventurer, you should know! Think of logical places, like, churches; they have tons of candles."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1283-1307
  "the materials gathered": [{ stage: 10, items: () => [I.PAPYRUS, I.PAPYRUS, I.PAPYRUS, I.BALL_OF_WOOL, I.POTATOES_10_, I.CANDLE] }, ["Yes."], [
    [554, A, "Have you gotten the materials?"],
    [567, P, "Yes."],
    [568, A, "Good, you have everything! Now, I need you to create an origami balloon."],
    [575, P, "How do you make the origami balloon?"],
    [569, A, "First, use the papyrus on the ball of wool. The papyrus is folded into an origami box and the yarn will support the heat source."],
    [568, A, "Next, add the unlit candle to the balloon structure. It will act as the heat source."],
    [568, A, "Once you have done that let me know and we will begin our experiment."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1325-1363
  "the first experiment": [{ stage: 20, items: () => [I.ORIGAMI_BALLOON] }, [], [
    [567, P, "I finished the origami balloon!"],
    [568, A, "Wonderful! I'll take that, and we'll conduct our first experiment."],
    [567, A, "That was perfect. My hypothesis was right!"],
    [596, P, "Did you not see the burning?"],
    [567, A, "One more test. Then we shall proceed."],
    [596, P, "Burning? Fire? Hello?"],
    [568, A, "We shall meekly go! No...no...it needs to sound grander. We shall cautiously go..."],
    [596, P, "We're doomed."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1377-1415
  "the second experiment": [{ stage: 40, items: () => [I.PAPYRUS, I.PAPYRUS, I.POTATOES_10_] }, ["Yes, I have them here."], [
    [568, A, "Do you have the other two sheets of papyrus and a full sack of potatoes?"],
    [567, P, "Yes, I have them here."],
    [568, A, "Commendable. If I may have those, I will construct this experiment."],
    [588, P, "Well, that went down like a lead balloon."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1430-1502
  "after the experiments": [{ stage: 60 }, [], [
    [575, P, "Those peasants...where did they come from?"],
    [590, A, "Ahh, the flash mob phenomenon. Many have hypothesized that they are beings of great power sent to smite those who question the gods."],
    [575, P, "And this isn't worrying because...?"],
    [567, A, "Don't worry! I know exactly what I'm doing."],
    [567, A, "Those experiments went extraordinarily well."],
    [597, P, "Was I the ONLY one who saw them burning? BURNING???"],
    [568, A, "Yes, very well indeed. Now we will start building the balloon that will carry us off the island."],
    [568, A, "This task will be much greater than the last two. I hope you are prepared for it."],
    [588, P, "This is madness."],
    [567, A, "You need to get the following items:"],
    [570, A, "Yellow dye Red dye Ten pieces of silk A clay bowl"],
    [567, A, "and eight sandbags."],
    [568, A, "Sandbags can be made by getting empty sacks and filling them at the sand pit here on Entrana."],
    [569, A, "However, there are other sand pits around the world that will work as well; there is one in Yanille, Rellekka, and Zanaris."],
    [589, A, "You can bring items back to me as you get them, while you are waiting for the tree to grow."],
    [575, P, "What tree?"],
    [590, A, "I am going to give you a willow sapling and a basket of apples. You must plant the willow sapling at a tree patch."],
    [590, A, "If you give the basket of apples to the gardener near the patch, he will look after the tree for you while it grows."],
    [590, A, "Don't lose the sapling! It took me a long time to save up enough for one. If you do, you'll have to pay me 30,000 coins for a new one."],
    [591, A, "Once the tree is fully grown, cut twelve branches from it using secateurs. Bring the branches back here and use them on the metal frame on the platform to create the basket."],
    [567, A, "Here you go. Now be very careful not to lose it!"],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 1859-1922
  "the hand-ins": [{ stage: 70, flags: 32, items: () => [I.YELLOW_DYE, I.RED_DYE, ...Array(8).fill(I.SANDBAG), ...Array(10).fill(I.SILK), I.BOWL] }, ["Yes, I want to give you some items.", "Dye.", "Sandbags.", "Silk.", "Bowl.", "Fine thanks."], [
    [567, A, "Do you have anything for me?"],
    [588, P, "Yes, I want to give you some items."],
    [567, P, "Here's the dye."],
    [567, A, "Ah, wonderful, yellow dye. Thank you."],
    [567, A, "Red dye! Thank you."],
    [567, P, "Here are the sandbags."],
    [568, A, "Sandbags, thank you. This will allow us to change height."],
    [567, P, "Here's the silk."],
    [567, A, "Silk for the balloon, thank you."],
    [567, P, "Here's the bowl."],
    [568, A, "Ah the bowl. This will be used to hold the fuel while it heats the air in the balloon."],
    [567, A, "That's the last of it!"],
    [568, A, "You just need to build the basket and I can finish the balloon! How are you getting on with the willow?"],
    [567, P, "Fine thanks."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 2175-2175
  "the basket": [{ stage: 80, flags: 63, items: () => Array(12).fill(I.WILLOW_BRANCH), variant: "making-the-basket-frame" }, [], [
    [568, A, "Great! Let me just put it all together and we'll be ready for lift off! Speak to me again in a moment."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 2442-2448
  "the first flight": [{ stage: 90, flags: 63, items: () => [I.TINDERBOX, ...Array(10).fill(I.LOGS)] }, ["Okay."], [
    [567, A, "Well, let's get going!"],
    [567, P, "Okay."],
  ]],
  // bcc1c3e98acf4e3ebfe2ab5190bfe919 ticks 2700-2708
  "the landing": [{ stage: 100, flags: 63, at: [2939, 3420, 0], auguste: [2940, 3420, 0] }, [], [
    [569, A, "We have travelled in a way that no man has travelled before! The next step will be to go where no men have gone before."],
    [567, A, "[player name], it has been a privilege flying with you."],
    [568, A, "For all your hard work, I give you this jacket and cap for future ballooning adventures."],
  ]],
};

const RETURNED = { stage: 200, flags: 63, returned: true, page: AFTER };
Object.assign(TALKS, {
  // rsprox.net submission 3225 ticks 17775-17779
  "after the quest, no flight": [RETURNED, ["No."], [
    [569, A, "Do you want to use the balloon? Just so you know, some locations require special logs and high Firemaking skills."],
    [588, P, "No."],
  ]],
  // rsprox.net submission 3225 ticks 17793-17801
  "after the quest, the origami balloon": [RETURNED, ["Could you tell me how to make an origami balloon?"], [
    [569, A, "Do you want to use the balloon? Just so you know, some locations require special logs and high Firemaking skills."],
    [575, P, "Could you tell me how to make an origami balloon?"],
    [569, A, "First, use the papyrus on the ball of wool. The papyrus is folded into an origami box and the yarn will support the heat source."],
    [568, A, "Next, add the unlit candle to the balloon structure. It will act as the heat source."],
    [567, A, "Now you have an origami balloon!"],
    [568, A, "If you use your origami balloon with any dye, you can change the colour."],
    [568, A, "You can release the balloon and watch it float in the air, just use a tinderbox on it."],
  ]],
  // rsprox.net submission 3225 ticks 17863-17868
  "after the quest, the lost cap and jacket": [RETURNED, ["Could you replace some items for me?"], [
    [569, A, "Do you want to use the balloon? Just so you know, some locations require special logs and high Firemaking skills."],
    [588, A, "Here's your cap. Try to keep better track of it."],
    [588, A, "Here's your jacket, to keep you warm during flight."],
  ]],
});

/** Plays a talk; each spoken line with the head its box is sent. */
async function play(t, { stage, flags = 0, items = () => [], at = BESIDE, auguste = AUGUSTE_AT, variant, returned = false }, picks) {
  const f = h.actor(t, { stage, at, done: [], items: items(), attributes: { "quest.enlightened_journey.flags": flags, [RETURN_CHECK]: returned } });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 20);
  for (const skill of [h.core.Skill.CRAFTING, h.core.Skill.FARMING, h.core.Skill.FIREMAKING]) f.player.getSkillManager().setCurrentLevel(skill, 60, false);
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender), heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  if (variant) h.QuestRuntime.startTranscript(h.PM.createApi("EnlightenedJourneyHeadsTest"), f.player, AUGUSTE, PAGE, variant);
  else await h.talk(f, h.spawn(f, AUGUSTE, auguste));
  const seen = [], left = [...picks];
  for (let i = 0, idle = 0; i < 200 && idle < 30; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    if (line.who === "PLAYER") seen.push([heads[PLAYER_HEAD], P, line.text]);
    else if (line.npcId !== undefined) seen.push([heads[NPC_HEAD], A, line.text.replace(f.player.getUsername(), "[player name]").replace(/^Fairy\d+/i, "[player name]")]);
    await h.continueLine(f);
  }
  return { f, seen };
}

for (const [name, [start, picks, recorded]] of Object.entries(TALKS)) {
  test(`${name}: every recorded line has its head`, async (t) => {
    const { seen } = await play(t, start, picks);
    assert.deepEqual(seen, recorded);
    for (const [, who, text] of recorded) heard.add(`${start.page ?? PAGE}|${who}|${text}`);
  });
}

test("every line in the data is one of those above", () => {
  assert.ok(fs.existsSync(DATA), "the recorded heads");
  const CHATHEADS = JSON.parse(fs.readFileSync(DATA, "utf8"));
  const lines = [PAGE, AFTER].flatMap((page) => [P, A].flatMap((who) =>
    Object.keys(CHATHEADS[page][who]).map((text) => `${page}|${who}|${text.replace(/\s+/g, " ").trim()}`)));
  assert.equal(lines.length, 104);
  assert.deepEqual(lines.filter((line) => !heard.has(line)), []);
});

test("a line no recording read shows keeps the default head", async (t) => {
  const { seen } = await play(t, { stage: 10 }, ["No."]);
  assert.deepEqual(seen.at(-1), [589, A, "Failure is not an option."]);
});
