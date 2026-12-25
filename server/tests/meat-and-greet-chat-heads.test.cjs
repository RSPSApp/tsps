// Run after `yarn build`: node --test tests/meat-and-greet-chat-heads.test.cjs
// The quest's words and chat heads as rsprox.com d53c688b24434f6e8f477502f0e8de91, 8b105f45c5924287a09411ccef9d1f0d,
// c610ddfe5d614d4bb1d40b25b10f4007 and 464c82fd0640467b905888cfb0ad4607 show them. HEADS is copied from the recordings, not from the
// plugin's data; every branch of every talk is played with real packets, and every line of the table is heard.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, TALKS, walkThrough, begin, answer } = require("./helpers/meat-and-greet-talks.cjs");

const HEADS = {
  "player": {
    "I don't know? Can you?": 554,
    "What business venture?": 554,
    "Kabit? What's a kabit?": 554,
    "Okay... but what's a kabit?": 575,
    "Oh, you mean a kebab!": 567,
    "But what do kebabs have to do with this business venture?": 555,
    "So you're opening a kebab shop?": 554,
    "I see. So what is it you need help with?": 554,
    "Which ingredients haven't arrived?": 554,
    "Okay, I guess I can go see where they've got to.": 588,
    "I'm here about a missing delivery.": 588,
    "That's right!": 567,
    "Can't get the box open? How come?": 554,
    "Here, let me take a look.": 554,
    "Don't mention it.": 567,
    "I'm guessing you must be Alba? Emelio sent me to check up on his meat order.": 555,
    "A wolf problem? Maybe I could help out with that?": 554,
    "Sounds like we have a deal then. What do you need me to do?": 555,
    "Okay, I'll head over there and deal with this wolf.": 567,
    "It's been dealt with.": 567,
    "Perfect! Thank you for sorting that.": 567,
    "Where did these connoisseurs come from?": 554,
    "I see. Are you sure they're going to give us the most reliable opinions?": 576,
    "If you're sure.": 575,
    "I'll get right on it.": 567,
    "I think that's perfect!": 567,
    "Sounds good to me.": 567,
    "What do you make of this?": 567,
    "Fantastic! I'll let Emilio know right away!": 567,
    "They loved it!": 567,
    "So are we all ready to start selling now?": 567,
    "How do we do that?": 554,
    "Are you Lelia? Emelio sent me to speak to you.": 588,
    "Is this a common occurance?": 575,
    "He wants to bring a new type of food to Varlamore: kebabs. We have them over in the east. Here, he sent one for you to try.": 590,
    "So you'll help?": 554,
    "Excellent! So how does this work exactly.": 567,
    "And would our kebabs be considered suitable?": 554,
    "Great! So, er... What do I do with this minotaur?": 575,
    "Will the minotaur be okay with that?": 575,
    "I guess I don't really know much about minotaurs.": 575,
    "What? Right now?": 575,
    "What? No, it's a kebab. The meat is... buffalo... I think.": 575,
    "No. It's buffalo.": 575,
    "Oh boy...": 596,
    "What about that minotaur?": 571,
    "But it could have killed me! You said it would be safe.": 571,
    "But...": 575,
    "Fine.": 610,
    "Do I not get to share in any of the profits, given I helped set it all up?": 576,
    "Right...": 575,
    "Well, I suppose I am.": 575,
    "Well, he seems very confident about this one.": 575,
    "Well, I did run into a slight complication, but apart from that, it went very well.": 589,
  },
  "Emelio": {
    "Hello? Can I help you?": 575,
    "Hang on... You're one of them easterners, aren't you?": 567,
    "Kuani! I'm Emelio, and you might be just the person I need to help me out with an exciting new business venture!": 569,
    "You don't know? But how could you not know? My life was changed forever when I tried one!": 576,
    "But then I tried a kabit, and it changed everything! If that's the kind of food you easterners can make, then as far as I'm concerned, you're welcome here any day of the week!": 570,
    "A kabit! The amazing blend of meat, spices and salad, all wrapped in bread! Genius!": 568,
    "Yes, kebab! Brilliant!": 567,
    "Well, quite simply, I wish to bring the kebab to Varlamore. Everyone here deserves a chance to taste their brilliance!": 569,
    "Exactly!": 567,
    "My hope is to blend ingredients from the east with ones from right here in Varlamore. The end result will be a mighty kebab just like you easterners make, but with a Varlamorian twist!": 570,
    "Problem is, some of the ingredients I've ordered haven't arrived yet. Would you be able to go and see what the delay is?": 590,
    "We're still missing the Kharidian spices I ordered in. The Spice Merchant in the Bazaar was sorting that out for me. We don't have the buffalo meat either. That was coming from Alba at Ortus Farm.": 591,
    "Kuani! I look forward to your return.": 588,
    "Nilsal, friend. Thanks to your good work out there, all the ingredients have now arrived! Now we move on to the critical step: The recipe!": 569,
    "Outside, I have gathered the finest group of connoisseurs who will assist us in finding the perfect ratio of ingredients to achieve the ultimate kebab!": 569,
    "Oh, I just went into the local pub and promised a free drink to anyone who would help.": 568,
    "Of course! People like them are going to be our top customers!": 568,
    "Imagine, you've been out late at your local establishment, and before heading home, you find yourself in need of the perfect late-night meal. That is where we come in!": 570,
    "Absolutely! Now, before we get our recipe sorted, I've allowed our friends outside to try the ingredients individually. They'll have already formed some opinions on how much of each is right.": 570,
    "Head on out there and have a chat with them to see if you can work out the perfect ratio of meat, salad, spice and sauce.": 569,
    "Kuani!": 567,
    "Nilsal, friend. Have you worked out the ingredient ratios yet?": 568,
    "Kuani! I've currently got one portion each of meat, salad, spice and sauce, but I reckon we can fit in up to four portions of each. What are we going for?": 569,
    "Very well. Anything else?": 567,
    "Have you seen what our connoisseurs reckon of that kebab?": 568,
    "Excellent!": 567,
    "Not quite, iknami. There is one final thing we must do. We now know we have a winning recipe, but we need the rest of Varlamore to know as well!": 569,
    "One word, iknami: Marketing! And I know just the place to do it.": 568,
    "You must visit Lelia at the Colosseum at once. Take her a sample of our fine kebabs, and she will beg us to let her help sell them to the people of Varlamore!": 569,
    "Nilsal, friend. Given that I've already served our first customers, I take it your trip to the Colosseum was a success?": 569,
    "You have done a great service to Varlamore, friend. Thanks to you, all here will be able to indulge in the joy that is kebabs. As thanks, I will offer you a special price for any kebabs you buy!": 570,
    "Sorry, friend, but I must prepare some more kebabs for our next customers! Until next time.": 568,
    "Well, as an easterner, I've no doubt you're all too familiar with the wonder that is the kabit!": 568,
    "Believe it or not, I never used to be keen on opening the kingdom to outsiders. In fact, I even spent some time as part of the Varlaless movement.": 590,
    "Well, in that case, why don't you take this kebab to one of our connoisseurs outside and see what they reckon.": 568,
  },
  "Spice Merchant": {
    "A little bit of spice makes everything taste nice! Come and get it here!": 568,
    "Ah, I'm betting Emelio sent you, right?": 567,
    "Thing is, he's gone and locked the box to make sure the goods can't be stolen, but hasn't told me how to unlock it again!": 569,
    "Sure thing!": 567,
    "Kuani! You did it! I'll have these sent over to Emelio right away. Thanks for the help.": 568,
    "Well, the good news is that his spices arrived this morning. The bad news is that I can't get the box open.": 569,
    "Well, this is the first time I've ever had to order in spices from the east, so I needed to find a reputable supplier. I ended up going with a guy called Ali Morrisane who seemed like he knew his stuff.": 570,
  },
  "Alba": {
    "Nilsal, iknami. What can I do for you today?": 567,
    "Ah, yes. Apologies, iknami, but we've been dealing with a bit of a wolf problem recently and it's delayed some of our orders.": 590,
    "The wolves have a den directly west of here. Most of them don't cause too much of a problem, but there's a big one that we've been struggling with.": 590,
    "Thank you, iknami.": 567,
    "Nilsal, iknami. Any luck with that wolf?": 567,
    "Kuani! Thank you so much for the help, iknami. While you were gone, I was able to get Emelio's order finished. It's on the way to him now.": 569,
    "Not a problem. Until next time, iknami.": 567,
    "Well, we'd never say no to some extra help, and it would mean we'd be able to get working on Emelio's order faster.": 556,
  },
  "Renata": {
    "This is brilliant! Amazing stuff!": 567,
  },
  "Vincens": {
    "This is brilliant! Amazing stuff!": 567,
  },
  "Lelia": {
    "Need something?": 554,
    "Looking to market another one of his business ideas is he? It will cost him double this time. We still haven't cleaned up the mess made by his last great idea.": 556,
    "Emelio having ideas, or said ideas not being very good? Yes to both, I suppose.": 555,
    "Alright, let's hear it then.": 588,
    "Hmm... I must admit, I'm somewhat impressed. Emelio might finally be on to something here.": 589,
    "Yes, and it's your lucky day. We have an advertising spot open before the next contest. The last promoter had to pull out suddenly.": 590,
    "Nice and simple really. Before the contest starts, we run a couple of adverts for local businesses. You get a few minutes to promote your product however you feel suitable.": 591,
    "In some cases we allow promoters to make use of some of the Colosseum creatures as part of their advert, provided I deem it suitable.": 590,
    "You want to convince people to buy these kebabs, right? I'd suggest you head on in, take a bite out of one and then give the minotaur a good kick.": 590,
    "He'll pretend to go down in one. The audience will love it.": 589,
    "Why wouldn't he be?": 554,
    "If the crowd is happy, he'll be happy. Now, are you ready?": 589,
    "Yup. Next contest starts soon and we don't have another slot for weeks.": 589,
    "Right, get to it then.": 588,
    "You put on a good performance in there. The crowd seemed very impressed.": 589,
    "What about it? It got out of control and you killed it. Saves the beastmaster a job.": 555,
    "You survived, didn't you? I don't see the problem.": 588,
    "Now, I need to get things ready for the next slot. Why don't you go and tell Emelio about the good impression his kebabs made.": 590,
    "Well, I suppose they did impress me, and we do have a young minotaur spare from that promoter who had to pull out. Very well, you can make use of him.": 590,
  },
  "Colosseum Announcer": {
    "Welcome, one and all, to the Fortis Colosseum! We have a thrilling event lined up for you today, but first, we have something new to show you!": 569,
    "Introducing the kebab! This delicacy comes straight from the east and is just the thing to give you the strength you need after a hard day of work.": 569,
    "Indeed, observe the strength provided by a single bite of one!": 568,
  },
  "Minotaur": {
    "Huh? Human... eat... friend?": 575,
    "Kebab... is... minotaur?": 575,
    "Human... eat... minotaur! Human... die!": 614,
  },
};
/** Lines with a head of their own by who hears them, or with the portions in them. */
const SPLIT = [
  ["Emelio, the recipe", "I think so.", 567], // d53c688b24434f6e8f477502f0e8de91 t2012, 8b105f45c5924287a09411ccef9d1f0d t7304
  ["Lelia, ready", "I think so.", 588], // d53c688b24434f6e8f477502f0e8de91 t2351, 8b105f45c5924287a09411ccef9d1f0d t7720
  ["Emelio, the recipe", "Let's try four portions of meat.", 588], // 464c82fd0640467b905888cfb0ad4607 t430
  ["Emelio, the recipe found", "Kuani! That gives us four portions of meat, two portions of salad, one portion of spice and three portions of sauce. Definitely happy with that?", 569], // the same, t468
];
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2, DEFAULT_HEAD = 589;

before(setup);
after(() => h.teardown());

const clean = (text) => text.replace(/<br>/g, " ").replace(/\s+/g, " ").trim();
/** Every line of a talk through every option, with the head it was sent with. */
async function hear(talk) {
  const heard = [];
  await walkThrough(talk, async (f) => {
    const { who, text } = h.shown(f);
    if (!/Statement|Item|menu/.test(who)) heard.push(shown(f));
  });
  return heard;
}
/** The line up now, with the head it was sent with. */
function shown(f) {
  const { who, text, npcId } = h.shown(f), player = who === "PLAYER";
  return { npcId, who: player ? "player" : who, text: clean(text), head: f.heads[player ? PLAYER_HEAD : NPC_HEAD] };
}
/** The advert's lines, from Lelia's menu to the fight. */
async function advert() {
  const f = await begin(TALKS["Lelia, ready"]), heard = [];
  for (let i = 0; i < 80 && h.stage(f) < 20; i++) {
    if (h.shown(f) && h.shown(f).who !== "menu") heard.push(shown(f));
    await answer(f, "I think so.");
  }
  h.ticks(f, 6);
  f.leave();
  return heard;
}

test("every recorded line has the words and the head it was recorded with", async () => {
  const missing = new Set(Object.entries(HEADS).flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}: ${text}`))), wrong = [];
  for (const [name, talk] of [...Object.entries(TALKS), ["the advert", null]]) {
    for (const { who, text, head } of talk ? await hear(talk) : await advert()) {
      const recorded = HEADS[who]?.[text];
      if (recorded === undefined) continue;
      missing.delete(`${who}: ${text}`);
      if (head !== recorded) wrong.push(`${name}, ${who}: ${text}: ${head}, not ${recorded}`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([...missing], []);
});

test("lines whose head depends on who hears them, and Emelio's portions", async () => {
  for (const [name, text, head] of SPLIT) {
    const heard = (await hear(TALKS[name])).filter((line) => line.text === text);
    assert.ok(heard.length > 0, `${name}: ${text}`);
    for (const line of heard) assert.equal(line.head, head, `${name}: ${text}`);
  }
});

/** `if_setnpchead`: d53c688b24434f6e8f477502f0e8de91 has 14061 on Emelio's 38 lines, 13337, 13807, 13806 and 14064; c610ddfe5d614d4bb1d40b25b10f4007 has 14063. */
const HEAD_IDS = {
  "Emelio, first": 14061, "Emelio, started": 14061, "Emelio, the recipe": 14061, "Emelio, the end": 14061, "Lucas, a bad test kebab": 14062, "Renata, the test kebab": 14063,
  "Vincens, the test kebab used on them": 14064, "the Spice Merchant, first": 13337, "Alba, first": 13807, "Lelia, first": 13806,
};
for (const [name, id] of Object.entries(HEAD_IDS)) test(`the NPC whose head live names on each line: ${name}`, async () => {
  const heard = (await hear(TALKS[name])).filter(({ who }) => who !== "player");
  assert.ok(heard.length > 0);
  assert.deepEqual([...new Set(heard.map(({ npcId, who }) => `${npcId} ${who}`))], [`${id} ${name.startsWith("the ") ? "Spice Merchant" : name.split(",")[0]}`]);
});

test("a line no public recording shows keeps the default head", async () => {
  const heard = await hear(TALKS["Lelia, out of the arena"]);
  assert.ok(heard.length >= 5);
  for (const { text, head } of heard) if (text !== "I think so.") assert.equal(head, DEFAULT_HEAD, text);
});
