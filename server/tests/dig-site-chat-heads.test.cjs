// Run after `yarn build`: node --test tests/dig-site-chat-heads.test.cjs
// The Dig Site's chat heads, as its public recordings (docs/quests/the-dig-site/README.md) show them. Every talk is
// driven with real packets, and each line the client is sent is checked against the recorded head. Every recorded line
// must be heard; a line no recording has is left alone.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_dig_site";

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const EXAMINER = 3636, CURATOR = 5214, GREEN = 3632, ORANGE = 3633, PURPLE = 3634, GUIDE = 3640, TERRY = 3639, DOUG = 3629, WORKMAN = 3628;
const CENTRE = [3362, 3341, 0];
const SEALED = 683, UNSTAMPED = 682, TEDDY = 673, SKULL = 671, CUP = 672, OPAL = 1609, TEA = 1978;
const TALISMAN = 681, INVITATION = 696, TABLET = 699, POWDER = 700, LIQUID = 702, COMPOUND = 707, TINDERBOX = 590, VIAL = 229, MIXTURE = 706, ROOT = 708;
const BRICKS = [2362, [3378, 9824]], WEST_WINCH = [2350, [3352, 3417]], BY_BRICKS = [3378, 9825, 0];
const lost = (item, state) => ({ [`quest.the_dig_site.student.${item}`]: state });
const learnt = (level) => ({ "dig-site:learnt-green": level, "dig-site:learnt-purple": level, "dig-site:learnt-orange": level });

before(() => h.setup([[3362, 3341], [3364, 3378], [3376, 3380], [3352, 3417], [3378, 9824]], { definitions: true }));
after(() => h.teardown());

/** Takes the click of a row: a talk, an item on someone, or whatever `start` does. */
async function begin(f, { npc, use, start }, at) {
  if (start) return start(f);
  const target = h.spawn(f, npc, [at[0] + 1, at[1], at[2]]);
  if (!use) return h.talk(f, target);
  await f.connection.dispatch([{ type: "item_on_npc", widgetId: 149 << 16, itemId: use, slot: f.player.getInventory().getSlotForItemId(use), targetIndex: target.getIndex() }]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
}

/** One talk of `row`: every spoken line as [head, speaker, words, the one talked to]. */
async function hear(t, { at = CENTRE, picks = [], waits = 3, ...options }) {
  const items = [...(options.items ?? []), ...(options.use ? [options.use] : [])];
  const f = h.actor(t, { done: [], at, ...options, items }), heads = {};
  for (const skill of ["THIEVING", "HERBLORE", "AGILITY"]) {
    f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 25);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill[skill], 25, false);
  }
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  await begin(f, options, at);
  const lines = [], queue = [...picks];
  for (let i = 0, idle = 0; i < 160 && idle <= waits; i++) {
    const shown = h.shown(f);
    if (!shown) { idle++; h.tick(f); continue; }
    idle = 0;
    if (shown.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (!/Statement/.test(shown.who)) {
      const speaker = shown.who === "PLAYER" ? "player" : shown.who;
      lines.push([heads[speaker === "player" ? PLAYER_HEAD : NPC_HEAD], speaker, shown.text]);
    }
    await h.continueLine(f);
  }
  assert.deepEqual(queue, [], "every pick was offered");
  return lines;
}

const itemOnBricks = (itemId) => (f) => h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, objectId: BRICKS[0], itemId,
  slot: 0, x: BRICKS[1][0], y: BRICKS[1][1] });
const RIGHT = [
  ["The study of the earth, its contents and history.", "All that have passed the appropriate Earth Sciences exam.", "Gloves and boots to be worn at all times; proper tools must be used."],
  ["Samples taken in rough form; kept only in sealed containers.", "Finds must be carefully handled, and gloves worn.", "Always handle with care; strike cleanly on its cleaving point."],
  ["Samples cleaned, and carried only in specimen jars.", "Brush carefully and slowly using short strokes.", "Handle bones very carefully and keep them away from other samples."],
];
const WRONG = ["The study of gardening, planting and fruiting vegetation.", "Professors, students and workmen only.", "Rubber chickens to be worn on the head at all times."];

const TALKS = {
  "the start": { npc: EXAMINER, picks: ["Can I take an exam?", "Yes."] },
  "the curator stamps the letter": { npc: CURATOR, stage: 1, items: [UNSTAMPED] },
  "the curator's news": { npc: CURATOR, stage: 1, items: [SEALED], attributes: { "quest.the_dig_site.letter_stamped": true }, picks: ["Have you any interesting news?"] },
  "the first exam failed": { npc: EXAMINER, stage: 1, items: [SEALED], picks: WRONG },
  "the panning guide": { npc: GUIDE, stage: 2, items: [TEA] },
  "the teddy asked for": { npc: PURPLE, stage: 2 },
  "the teddy": { npc: PURPLE, stage: 2, items: [TEDDY], attributes: lost("teddy", 1) },
  "the cup asked for": { npc: ORANGE, stage: 2 },
  "the cup": { npc: ORANGE, stage: 2, items: [CUP], attributes: lost("special-cup", 1) },
  "the skull asked for": { npc: GREEN, stage: 2 },
  "the skull": { npc: GREEN, stage: 2, items: [SKULL], attributes: lost("animal-skull", 1) },
  "the first exam passed": { npc: EXAMINER, stage: 2, attributes: learnt(1), picks: ["Yes, I certainly am.", ...RIGHT[0]] },
  "the second answers, green": { npc: GREEN, stage: 3 },
  "the second answers, purple": { npc: PURPLE, stage: 3 },
  "the second answers, orange": { npc: ORANGE, stage: 3 },
  "the second exam": { npc: EXAMINER, stage: 3, attributes: learnt(2), picks: ["I am ready for the next exam.", ...RIGHT[1]] },
  "the opal asked for": { npc: PURPLE, stage: 4 },
  "the opal": { npc: PURPLE, stage: 4, items: [OPAL], attributes: { "dig-site:opal-asked": true } },
  "the third answers, green": { npc: GREEN, stage: 4 },
  "the third answers, orange": { npc: ORANGE, stage: 4 },
  "the third exam": { npc: EXAMINER, stage: 4, attributes: learnt(3), picks: ["I am ready for the last exam...", ...RIGHT[2]] },
  "Terry and the talisman": { npc: TERRY, use: TALISMAN, stage: 5 },
  "the invitation": { npc: WORKMAN, use: INVITATION, stage: 5, attributes: { "dig-site:expert-letter": true } },
  "Doug": { npc: DOUG, stage: 6, picks: ["How could I move a large pile of rocks?"] },
  "the powder": { npc: TERRY, use: POWDER, stage: 6 },
  "the liquid": { npc: TERRY, use: LIQUID, stage: 6 },
  "the barrel": { stage: 6, at: [3364, 3379, 0], items: [VIAL], attributes: { "dig-site:barrel-open": true }, start: (f) => h.dispatch(f, { type: "item_on_object",
    widgetId: 149 << 16, objectId: 2359, itemId: VIAL, slot: 0, x: 3364, y: 3378 }) },
  "the last mix": { stage: 6, items: [MIXTURE, ROOT], start: (f) => h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: MIXTURE,
    widgetId: 149 << 16, target: { kind: "inventory", slot: 1, itemId: ROOT, widgetId: 149 << 16 } }) },
  "the bricks": { stage: 6, at: BY_BRICKS, start: itemOnBricks(COMPOUND), items: [COMPOUND] },
  "the blast": { stage: 7, at: BY_BRICKS, start: itemOnBricks(TINDERBOX), items: [TINDERBOX], waits: 20 },
  "the tablet": { npc: TERRY, use: TABLET, stage: 8 },
};
/** The recorded head of each line by who says it, read out of the recordings (f363cd11, the chemicals' last line 97746f92) and written here apart from the plugin's file. */
const RECORDED = {
  player: {
    "Hello.": 567,
    "Earth Sciences?": 575,
    "So if they don't pass the exams they can't dig at all?": 554,
    "Can I take an exam?": 554,
    "Of course.": 588,
    "Why's that then?": 554,
    "But why are you writing the letter? Shouldn't he?": 554,
    "Oh, I see. I'll ask him if he'll approve me, and bring my stamped letter back here. Thanks.": 589,
    "Have you any interesting news?": 588,
    "Oh? That sounds interesting.": 554,
    "Would I qualify then?": 554,
    "Here is the stamped letter you asked for.": 567,
    "The study of gardening, planting and fruiting vegetation.": 589,
    "Professors, students and workmen only.": 588,
    "Rubber chickens to be worn on the head at all times.": 588,
    "Oh dear...": 610,
    "Hello, who are you?": 567,
    "So how do I become invited then?": 588,
    "I've some here that you can have.": 567,
    "Can you help me with the Earth Sciences exams at all?": 588,
    "How can I do that?": 554,
    "Do you know where you dropped him?": 588,
    "Leave it to me, I'll find it.": 567,
    "Guess what I found.": 567,
    "Great, thanks for your advice.": 567,
    "Hello there.": 567,
    "Your what?": 567,
    "Oh, right. So if I find it you'll help me?": 554,
    "Any ideas where it may be?": 588,
    "Okay, I'll see what I can do.": 567,
    "Look what I found!": 567,
    "Thanks for the information.": 567,
    "What does it look like?": 588,
    "Well, that's not too helpful, there are lots of those around here; can you remember where you last had it?": 576,
    "Okay, I'll have a look for you.": 567,
    "Is this your animal skull?": 567,
    "Okay, I'll remember that.": 567,
    "The study of the earth, its contents and history.": 588,
    "All that have passed the appropriate Earth Sciences exam.": 589,
    "Gloves and boots to be worn at all times; proper tools must be used.": 589,
    "Hey! Excellent!": 567,
    "I am stuck on some more exam questions.": 575,
    "There are more exam questions I'm stuck on.": 588,
    "I need more help with the exam.": 567,
    "I am ready for the next exam.": 567,
    "Samples taken in rough form; kept only in sealed containers.": 589,
    "Finds must be carefully handled, and gloves worn.": 588,
    "Great, I'm getting good at this.": 567,
    "Err... Yes please!": 588,
    "Oh, well how much?": 562,
    "Err... OK I'll see what I can do, but I'm not sure where I'd get one.": 576,
    "OK, I'll see what I can turn up for you.": 567,
    "Would an opal look like this by any chance?": 567,
    "Okay, I'll remember that. Thanks for all your help.": 567,
    "I am ready for the last exam...": 567,
    "Samples cleaned, and carried only in specimen jars.": 588,
    "Brush carefully and slowly using short strokes.": 588,
    "Handle bones very carefully and keep them away from other samples.": 589,
    "Hooray!": 567,
    "I can dig wherever I want now!": 567,
    "Take a look at this talisman.": 567,
    "Here, have a look at this...": 567,
    "How do you move a large pile of rocks?": 554,
    "Oh?": 554,
    "Do you know what this powder is?": 575,
    "Do you know what this is?": 567,
    "From one of the barrels at the digsite.": 567,
    "Excellent! This looks just right!": 567,
    "Okay, the mixture is all over the bricks. I need some way to ignite this compound.": 555,
    "Whoa! This is going to blow! I'd better run!": 571,
    "Wow, that was a big explosion! What's that noise I can hear? Sounds like bones moving or something...": 572,
    "I found this in a hidden cavern beneath the digsite.": 567,
    "There is an altar down there. The place is crawling with skeletons!": 589,
    "I'm not sure what this stuff is. I had better be VERY careful with it; I had better not drop it either...": 589,
  },
  Examiner: {
    "Ah hello there! I am the resident lecturer on antiquities and artefacts. I also set the Earth Sciences exams.": 568,
    "That is right dear, the world of Gielinor holds many wonders beneath its surface. Students come to me to take exams so that they may join in on the archaeological dig going on just north of here.": 570,
    "That's right! We have to make sure that students know enough to be able to dig safely and not damage the artefacts.": 569,
    "Are you sure you want to? Our exams are serious business.": 555,
    "Very well. You can if you get this letter stamped by the Curator of Varrock's museum.": 589,
    "Besides, the museum contributes funds to the dig.": 567,
    "He's also a very busy man, so I write the letters and he justs stamps them if he approves.": 589,
    "Hello again.": 567,
    "Good good, we will begin the exam...": 567,
    "Okay, we will start with the first exam: Earth Sciences level 1 - Beginner.": 568,
    "Question 1 - Earth Sciences overview. Can you tell me what Earth Sciences is?": 589,
    "Okay, next question...": 588,
    "Earth Sciences level 1, question 2 - Eligibility. Can you tell me which people are allowed to use the digsite?": 589,
    "Earth Sciences level 1, question 3 - Health and safety. Can you tell me the proper safety points when working on a digsite?": 590,
    "Let's see how you did...": 567,
    "Oh deary me! This is appalling, none correct at all! I suggest you go and study properly.": 615,
    "Why don't you use the resources here? There are books and the researchers, and you could even ask other students who are also studying for these exams.": 590,
    "Hello again. Are you ready for another shot at the exam?": 568,
    "That concludes the exam for Earth Sciences level 1.": 588,
    "You have now passed the Earth Sciences level 1 general exam. Here is your certificate to prove it. You also get a decent trowel to dig with. Of course, you'll want to get studying for your next exam now!": 570,
    "Hi there!": 567,
    "Okay, this is the next part of the Earth Sciences exam: Earth Sciences level 2 - Intermediate.": 568,
    "Question 1 - Sample transportation. Can you tell me how we transport samples?": 589,
    "Earth Sciences level 2, question 2 - Handling of finds. What is the proper way to handle finds?": 589,
    "Earth Sciences level 2, question 3 - Rock pick usage. Can you tell me the proper use for a rock pick?": 589,
    "You got all the questions correct, well done!": 567,
    "You have now passed the Earth Sciences level 2 intermediate exam. Here is your certificate. Of course, you'll want to get studying for your next exam now!": 569,
    "Ah, hello again.": 567,
    "Attention, this is the final part of the Earth Sciences exam: Earth Sciences level 3 - Advanced.": 589,
    "Question 1 - Sample preparation. Can you tell me how we prepare samples?": 589,
    "Earth Sciences level 3, question 2 - Specimen brush use. What is the proper way to use a specimen brush?": 589,
    "Earth Sciences level 3, question 3 - Advanced techniques. Can you describe the technique for handling bones?": 590,
    "Okay, that concludes the level 3 Earth Sciences exam.": 588,
    "Congratulations! You have now passed the Earth Sciences level 3 exam. Here is your level 3 certificate.": 568,
    "Perhaps you should use your newfound skills to find an artefact on the digsite that will impress the archaeological expert.": 569,
  },
  "Curator Haig Halen": {
    "Welcome to the museum of Varrock.": 588,
    "There you go, good luck student... Be sure to come back and show me your certificates. I would like to see how you get on.": 569,
    "Yes, we found a rather interesting island to the North of Morytania. We believe that it may be of archaeological significance.": 590,
    "Indeed. We are making the final preparations for our voyage, in fact, you may be just the person we are looking for... Assuming you've got the necessary qualifications, that is.": 591,
  },
  "Panning guide": {
    "Hello, I am the panning guide. I teach students how to pan in these waters. They're not permitted to do so until after they've had training and, of course, they must be invited to pan here too.": 570,
    "I'm not supposed to let people pan here unless they have permission from the authorities first. Mind you, I could let you have a go if you're willing to do me a favour.": 591,
    "Well, to be honest, what I would really like is... a nice cup of tea!": 589,
    "Ah! Lovely! You can't beat a good cuppa... You're free to pan all you want.": 568,
  },
  Student: {
    "I can if you help me...": 588,
    "I have lost my teddy bear. He was my lucky mascot.": 610,
    "Well, I was doing a lot of walking that day... Oh yes, that's right - we were studying ceramics in fact, near the edge of the digsite.": 556,
    "I found some pottery that seemed to match the design on those large urns.": 589,
    "I was in the process of checking this out, and when we got back to the centre my lucky mascot had gone!": 611,
    "Oh great! Thanks!": 567,
    "Hey! My lucky mascot! Thanks ever so much. Let me help you with those questions now.": 568,
    "The proper health and safety points are: Leather gloves and boots to be worn at all times; proper tools must be used.": 590,
    "I can't do anything unless I find my special cup.": 610,
    "My special cup. I won it for a particularly good find last month.": 589,
    "I sure will!": 567,
    "All I remember is that I was working near the tents when I lost it.": 576,
    "Excellent! I'm so happy. Let me now help you with your exams...": 568,
    "The people eligible to use the digsite are: All that have passed the appropriate Earth Sciences exams.": 589,
    "Well... Maybe I will if you help me with something.": 588,
    "I have lost my recent good find.": 610,
    "Err... Like an animal skull!": 575,
    "It was around here for sure. Maybe someone picked it up?": 611,
    "Oh wow! You've found it! Thank you so much. I'll be glad to tell you what I know about the exam.": 568,
    "The study of Earth Sciences is: The study of the earth, its contents and history.": 589,
    "How's it going?": 567,
    "Okay, I'll tell you my latest notes...": 567,
    "Finds handling: Finds must be carefully handled, and gloves worn.": 589,
    "Hey, I'll tell you what I've learned. That may help.": 567,
    "Correct sample transportation: Samples taken in rough form; kept only in sealed containers.": 589,
    "Well ok, this is what I have learned since I last spoke to you...": 568,
    "Correct rock pick usage: Always handle with care; strike the rock cleanly on its cleaving point.": 589,
    "What, you want more help?": 575,
    "Well... It's going to cost you...": 592,
    "I'll tell you what I would like: a precious stone. I don't find many of them. My favourites are opals; they are beautiful.": 569,
    "Just like me! Tee hee hee!": 567,
    "Well, I have seen people get them from panning occasionally.": 568,
    "Oh, hi again. Did you bring me the opal?": 567,
    "Wow, great, you've found one. This will look beautiful set in my necklace. Thanks for that; now I'll tell you what I know...": 569,
    "Sample preparation: Samples cleaned, and carried only in specimen jars.": 589,
    "The proper technique for handling bones is: Handle bones carefully and keep them away from other samples.": 590,
    "Specimen brush use: Brush carefully and slowly using short strokes.": 589,
  },
  "Terry Balando": {
    "Unusual... This object doesn't appear right...": 575,
    "Hmmm...": 575,
    "I wonder... Let me check my guide... Could it be? Surely not!": 589,
    "From the markings on it, it seems to be a ceremonial ornament to a god named...": 589,
    "...Zaros? I haven't heard much about him before. This is a great discovery; we know very little of the pagan gods that people worshipped.": 569,
    "There is some strange writing embossed upon it - it says, 'Zaros will return and wreak his vengeance upon Zamorak the pretender.'": 590,
    "I wonder what it means by that? Some silly superstition, probably.": 589,
    "Still, I wonder what this is doing around here. I'll tell you what; as you have found this, I will allow you to use the private dig shafts.": 569,
    "You obviously have a keen eye. Take this letter and give it to one of the workmen, and they will allow you to use them.": 569,
    "Really, you do find the most unusual items. I know what this is, it's a strong chemical called ammonium nitrate. Why you want this I'll never know...": 590,
    "Where did you get this?": 571,
    "This is a VERY dangerous liquid called nitroglycerin. Be careful how you handle it. Don't drop it or it will explode!": 573,
    "Incredible!": 567,
    "Yuck!": 588,
    "This is an amazing discovery! All this while we were convinced that no other race had lived here.": 568,
    "It seems the followers of Saradomin have tried to cover up the evidence of the Zaros altar. This whole city must have been built over it!": 569,
    "Thanks for your help; your sharp eyes have spotted what many have missed. Here, take this gold as your reward.": 569,
  },
  "Digsite workman": {
    "I give permission... blah de blah... etc. Okay, that's all in order; you may use the mineshaft now. I'll hang onto this scroll, shall I?": 564,
  },
  "Doug Deeping": {
    "Well, well... I have a visitor. What are you doing here?": 575,
    "There used to be this chap that worked in the other shaft. He was working on an explosive chemical mixture to be used for clearing blocked areas underground.": 590,
    "He left in a hurry one day; something in the shaft scared him to death, but he didn't say what.": 576,
    "Rumour has it he'd been writing a book on his chemical mixture. I'm not sure what goes in it but I'm sure you'll find the stuff he was using scattered around the digsite. He left so quickly he didn't take anything with": 595,
    "him. In fact, I still have a chest key he gave me to look after; perhaps it's more useful to you.": 593,
  },
  "player to Panning guide": {
    "What's that?": 554,
  },
  "player to Student": {
    "What's that?": 588,
  },
};
const heard = new Set();

for (const [name, row] of Object.entries(TALKS)) test(`heads: ${name}`, async (t) => {
  const lines = await hear(t, row);
  assert.ok(lines.length > 0);
  const partner = `player to ${row.npc && h.core.NpcDefinition.forId(row.npc).getName()}`;
  for (const [head, who, text] of lines) {
    const key = who === "player" && RECORDED[partner]?.[text] !== undefined ? partner : who;
    const recorded = RECORDED[key]?.[text];
    if (recorded === undefined) continue;
    assert.equal(head, recorded, `${who}: ${text}`);
    heard.add(`${key}|${text}`);
  }
});

test("the plugin's file has each line under its own speaker with the recorded head, and no other line", () => {
  assert.deepEqual(require("../plugins/quests/data/the-dig-site-chatheads.json"), RECORDED);
});

test("the heads are this quest's page only: a student's own page keeps its own", async (t) => {
  const errors = [], logged = console.error;
  t.mock.method(console, "error", (...args) => { errors.push(args.join(" ")); logged(...args); });
  // The same words on the two pages, sent for a real player with nothing of the talk left out.
  const f = h.actor(t, { done: [], at: CENTRE, stage: 9 }), npc = h.spawn(f, GREEN, [CENTRE[0] + 1, CENTRE[1], 0]);
  const [[text, head]] = Object.entries(RECORDED.player), startedOn = f.player.getLocation().clone();
  const say = (page) => {
    const event = { player: f.player, npc, target: npc, npcId: GREEN, definition: h.core.NpcDefinition.forId(GREEN), playing: { page, variant: "standard-dialogue" },
      pages: [page], step: { type: "dialogue", player: text }, text, speaker: "player", startedOn };
    h.PM.createApi("DigSiteHeadsTest").emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  assert.equal(say("The Dig Site"), head);
  assert.notEqual(say("Student"), head);
  assert.deepEqual((await hear(t, { npc: GREEN, stage: 9 })).map(([, , words]) => words),
    ["Oh, hi again. News of your find has spread fast; you are quite famous around here now."]);
  assert.deepEqual(errors, []);
});

test("the winch and the bricks have their recorded heads too (28086fb8 t13884-13900, f363cd11 t3586)", async (t) => {
  const [[winch]] = await hear(t, { stage: 6, at: [3352, 3416, 0], start: (f) => h.clickObject(f, ...WEST_WINCH) });
  assert.equal(winch, 555);
  const [[bricks]] = await hear(t, { stage: 6, at: BY_BRICKS, start: (f) => h.clickObject(f, ...BRICKS) });
  assert.equal(bricks, 557);
});

test("every recorded line is one these talks send", () => {
  const recorded = Object.entries(RECORDED).flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}|${text}`));
  assert.equal(recorded.length, 179);
  assert.deepEqual(recorded.filter((line) => !heard.has(line)), []);
});
