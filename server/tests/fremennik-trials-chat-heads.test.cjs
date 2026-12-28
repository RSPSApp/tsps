// Run after `yarn build`: node --test tests/fremennik-trials-chat-heads.test.cjs
// The Fremennik Trials' chat heads, as the rsprox.com recordings in docs/quests/fremennik-trials/README.md show them.
// Every branch of the talks below is played with real packets; each line the client is sent has its recorded head
// (HEADS is copied from the recordings, not from the plugin's data), and every line of the table is heard.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const HEADS = {
  "player": {
    "I was wondering if I could persuade you to vouch for me as a member of your clan?": 555,
    "How can I prove my hunting skills to you? I can go kill, like, a hundred chickens for you right now!": 555,
    "Cows then? I can kill cows until, er, the cows come home.": 555,
    "Not... Giant Rats?!?!": 554,
    "What's a Draugen? Some kind of cheap barbarian rip- off of a dragon?": 555,
    "...Let me get this straight; You want me to hunt an unkillable, invincible, and invisible enemy? How am I supposed to do that?": 616,
    "Well, I need every vote I can get in the council of elders, but this certainly sounds impossible to do...": 589,
    "Actually, I would be very interested to hear what you have to offer.": 589,
    "What would that involve exactly?": 554,
    "Well, I think I've missed the first way, but how can I get the council of elders to vote to let me join your clan?": 556,
    "I think I would enjoy the challenge of becoming an honorary Fremennik. Where and how do I start?": 568,
    "Well, I ask because I am currently doing the Fremennik trials so as to join your clan. I need seven of the twelve council of elders to vote for me.": 590,
    "So how would I do that?": 588,
    "Sure! This certainly sounds pretty easy to accomplish - I'll have your vote in no time!": 568,
    "Actually, I'm not after your golden apples. I was wondering if I could have some golden wool; I need it to string a lyre.": 556,
    "Yes, yes, you are incredibly clever. Now please can I have some golden wool?": 589,
    "Other human? You mean someone else has been there and you gave them wool?": 555,
    "I see... okay, well, bye!": 588,
    "Hello there. I understand you managed to get some golden wool from Lalli?": 589,
    "So how did you manage to get the wool?": 554,
    "Indeed he is. So how did you manage to get some golden wool from him?": 589,
    "What pet is this then?": 554,
    "Do you have any spare rocks then?": 554,
    "Indeed it is. Try it and see.": 588,
    "Indeed it is. But I'm willing to trade it.": 588,
    "That's right! Why, are you on the council?": 567,
    "A drinking contest? Easy. Set them up, and I'll knock them back.": 589,
    "Didn't you used to sell poison?": 554,
    "Uh, yeah, I've already heard the sales pitch.": 588,
    "So you don't sell poison any more?": 554,
    "Into alcohol?": 554,
    "So... when you say 'all good stockists'...": 554,
    "How many inns actually sell this stuff?": 554,
    "So what is the point?": 554,
    "Actually, I would like some. How much do you want for it?": 568,
    "So how would I go about writing this epic?": 554,
    "How do I make an instrument?": 554,
    "Then what do I need to do?": 588,
    "Who or what is Fossegrimen?": 554,
    "So what would be a worthy offering?": 554,
    "Okay, what else do I need to do?": 554,
    "Wait! I have something that might interest you... a pet rock!": 589,
    "Please... all I want is some of your golden wool...": 610,
    "Hmm... So you're hungry? I think I will have the perfect thing for you to eat... I just need to get myself an onion, a potato and a cabbage...": 590,
  },
  "Askeladden": {
    "HAHAHA! Yeah, that Lalli... what a maroon!": 605,
    "Well, as you know, I am doing the same trials that you are as part of my test of manhood, and that troll is the only one who can get that wool.": 590,
    "You might have noticed he's kind of... messed in the head buddy! He's real paranoid about people stealing his golden apples, isn't he?": 590,
    "It was easy buddy! I persuaded him he needed a pet to help him guard his apples. A pet that would never sleep! A pet that would never need food, or exercise!": 590,
    "A pet that would never need him to clean up its... well, you know, buddy. A pet that would always be loyal to him! A faithful companion for life!": 590,
    "A pet ROCK!": 605,
    "Man, can you believe that stupid troll traded me some of his golden wool for a worthless ROCK?": 568,
    "Buddy, I hafta say; if brains were explosives, that troll wouldn't have enough to blow his nose!": 568,
    "Sure thing buddy, although I have to say, I doubt even that troll is stupid enough to fall for the SAME trick TWICE in a row! You can try anyway though!": 590,
  },
  "Lalli": {
    "It am ready now?": 554,
    "Bah! Puny humans always try steal Lallis' golden apples! You go away now!": 615,
    "Ha! You not fool me human! Me am smart! Other trolls so jealous of how brainy I are, they kick me out of camp and make me live down here in cave! But me have last funny!": 591,
    "Me find golden apples on tree and me build wall to stop anyone who not Lalli eating lovely golden apples! Did me not tell you I are smart?": 590,
    "Hum, me think you not really think I are clever. Me think you is trying trick Lalli. Me not like you as much as other human. He give me present. I give him wool.": 590,
    "Human call itself Askeladden! It not trick Lalli, Lalli do good deal with human! Stupid human get some dumb wool, but did not get golden apples!": 590,
    "Hmm... YUM! That are delicious! Me never know human know to make soup out of stone? It some special stone?": 590,
    "Let me think about that, me like to think.": 588,
    "Hah! You think me stupid or something human? Me already got one! Me don't want lotta baby rocks either, so me don't want another one around the place!": 590,
    "Stupid human think he can trick me into giving away some golden apples! Hah! Golden apples is all me got to eat, you not get them, no way!": 590,
  },
  "Olaf the Bard": {
    "Hello? Yes? You want something, outerlander?": 554,
    "Why, indeed I am, outerlander! My talents as an exemplary musician made it difficult for them not to accept me! Why do you wish to know this?": 569,
    "Ahhh... and you wish to earn my vote? I will gladly accept you as a Fremennik should you be able to prove yourself to have a little musical ability!": 590,
    "Why, by playing in our longhall! All you need to do is impress the revellers there with a few verses of an epic of your own creation!": 590,
    "So what say you outerlander? Are you up for the challenge?": 555,
    "That is great news outerlander! We always need more music lovers here!": 568,
    "Well, first of all you are going to need an instrument. Like all true bards you are going to have to make this yourself.": 590,
    "Well, it is a long and drawn-out process. Just east of this village there is an unusually musical tree that can be used to make very high quality instruments.": 590,
    "Cut a piece from it, and then carve it into a special shape that will allow you to string it. Using a knife as you would craft any other wooden object would be best for this.": 591,
    "Next you will need to string your lyre. There is a troll to the South-east who has some golden wool. I would not recommend using anything else to string your lyre with.": 591,
    "Well, when you have crafted your lyre you will need the blessing of Fossegrimen to tune your lyre to perfection before you even consider a public performance.": 591,
    "Fossegrimen is a lake spirit that lives just a little way South-west of this village. Make her an offering of fish, and you will then be ready for your performance.": 590,
    "Make sure you give her a suitable offering however. If the offering is found to be unworthy, then you may find yourself unable to play your lyre with any skill at all!": 591,
    "A raw shark, manta ray, or sea turtle should be sufficient as an offering.": 589,
    "When you have crafted your lyre and been blessed by Fossegrimen, then you will finally be ready to make your performance to the revellers at the longhall.": 590,
    "Head past the bouncers and onto the stage, and then begin to play. If all goes well, you should find the music spring to your mind and sing your own epic on the spot.": 591,
    "I will observe both you and the audience, and if you show enough talent, I will happily vote in your favour at the council of elders.": 590,
  },
  "Brundt the Chieftain": {
    "Greetings outerlander!": 588,
    "Quests, you say outerlander? Well, I would not call it a quest as such, but if you are brave of heart and strong of body, perhaps...": 590,
    "No, you would not be interested. Forget I said anything, outerlander.": 589,
    "You would? These are unusual sentiments to hear from an outerlander! My suggestion was going to be that if you crave adventure and battle,": 590,
    "and your heart sings for glory, then perhaps you would be interested in joining our clan, and becoming a Fremennik yourself?": 590,
    "Well, there are two ways to become a member of our clan and call yourself a Fremennik: be born a Fremennik, or be voted in by our council of elders.": 590,
    "Well, that I cannot answer myself. You will need to speak to each of them and see what they require of you as proof of your dedication.": 590,
    "There are twelve council members around this village; you will need to gain a majority vote of at least seven councillors in your favour.": 590,
    "So what say you? Give me the word, and I will tell all of my tribe of your intentions, be they yea or nay.": 589,
    "As I say outerlander, you must find and speak to the twelve members of the council of elders, and see what tasks they might set you.": 590,
    "If you can gain the support of seven of the twelve, then you will be accepted as one of us without question.": 589,
  },
  "Manni the Reveller": {
    "Hello outerlander. I overheard your conversation with Brundt just now. You wish to become a member of the Fremennik?": 590,
    "Do not let my drink-soused appearance fool you, I earnt my place on the council many years past. I am always glad to see new blood enter our tribe, and will happily vote for you.": 591,
    "...Providing you can pass a little test for me. As a Fremennik, you will need to show cunning, stamina, fortitude, and an iron constitution. I know of only one way to test all of these.": 591,
    "Why, a drinking contest!": 567,
    "The task is simple enough! You versus me, a stiff drink each, last man standing wins the trial. So what say you?": 589,
    "When you are ready to begin, go and pick up a keg from that table over there, and come back here.": 589,
    "We start when you have your keg of beer with you, and finish when one of us can drink no more and yields.": 590,
  },
  "Poison Salesman": {
    "Howdy! You seem like someone with discerning taste! Howsabout you try my brand new range of alcohol?": 589,
    "That I did, indeed! Peter Potter's Patented Multipurpose poison! A miracle of modern apothecarys! My exclusive concoction has been tested on...": 590,
    "Sorry stranger, old habits die hard I guess.": 610,
    "Well, I would, but I ran out of stock. Business wasn't helped with that stuff that happened up at the Sinclair Mansion much either, I'll be honest.": 590,
    "So, being the man of enterprise that I am I decided to branch out a little bit!": 589,
    "Absolutely! The basic premise between alcohol and poison is pretty much the same, after all! The difference is that my alcohol has a unique property others do not!": 590,
    "Ever been too drunk to find your own home? Ever wished that you could party away all night long, and still wake up fresh as a daisy the next morning?": 569,
    "Thanks to the miracles of modern magic we have come up with just the solution you need! Peter Potter's Patented Party Potions!": 590,
    "It looks just like beer! It tastes just like beer! It smells just like beer! But... it's not beer!": 589,
    "Our mages have mused for many moments to bring you this miracle of modern magic! It has all the great tastes you'd expect, but contains absolutely no alcohol!": 590,
    "That's right! You can drink Peter Potters Patented Party Potion as much as you want, and suffer absolutely no ill effects whatsoever!": 590,
    "The clean fresh taste you know you can trust, from the people who brought you; Peter Potters Patented multipurpose poison, Peter Potters peculiar paint packs": 590,
    "and Peter Potters paralysing panic pins. Available now from all good stockists! Ask your local bartender now, and experience the taste revolution of the century!": 590,
    "Yes?": 567,
    "Well... nobody has actually bought any yet. Everyone I try and sell it to always asks me what exactly the point of beer that has absolutely no effect on you is.": 590,
    "Well... Um... Er... Hmmm. You, er, don't get drunk.": 575,
    "Aw man... You don't want any now do you? I've really tried to push this product, but I just don't think the world is ready for beer that doesn't get you drunk.": 612,
    "I'm a man ahead of my time I tell you! It's not that my products are bad, it's that they're too good for the market!": 590,
    "Y-you would??? Um, okay! I knew I still had the old salesmans skills going on!": 572,
    "I'll sell you a keg of it for only 250 gold pieces! So what do you say?": 589,
  },
  "Sigli the Huntsman": {
    "What do you want outerlander?": 554,
    "The Fremennik council of elders? I am pleased to say that I am. My value as a huntsman is recognised by my position there.": 590,
    "You? ... well... I am not totally against the idea outerlander. If you can demonstrate some hunting skills then perhaps I may offer my vote.": 590,
    "Chickens? You think that would impress me?": 571,
    "No. The prey I have in mind for you to prove your worth to me is something far more dangerous. Far more difficult. Far more deadly.": 590,
    "I suspect you are mocking me outerlander. You will need to prove your skill as a hunter to me by tracking and defeating... The Draugen.": 590,
    "Hmmm. No, the words are slightly similar I suppose, but they are very different creatures.": 589,
    "The Draugen is an evil ghost from Fremennik mythology, that devours the souls of those brave warriors who meet their ends at sea.": 590,
    "It stalks the coastlines, invisible to all. It brings us bad fortunes, and curses our journeys across the seas. It is also unkillable by normal means.": 590,
    "Well outerlander, should you accept my challenge I will show you a special hunter's trick that will help you. Do you accept the challenge?": 590,
    "Not at all outerlander. The Draugen is indeed impossible to kill, but that is not the same as being impossible to fight against.": 590,
    "Every time he takes a Fremennik life, he gains in power, so to keep it from becoming too powerful we hunters hunt it and steal its life force.": 590,
    "We do this with a special talisman. Here, take it; it will let you track the Draugen while it's invisible, and when you defeat it will absorb its essence.": 590,
    "I want you to track the Draugen, defeat it, and store its essence in that talisman for me. If you can do this important task for my clan, I will vote for you.": 590,
    "Take care of the talisman, and see me when you have completed this task.": 589,
  },
  "Peer the Seer": {
    "Yes, outerlander?": 554,
  },
};

/** The council's lines none of those recordings shows: they keep the default head. */
const UNRECORDED = new Set([
  "You're right. I really couldn't care less.",
  "It is as I thought outerlander. Your kind care nothing for the Fremennik, and we feel the same about you. This is the way of the world.",
  "No way do I want to become like YOU! Forget you, and forget your whole stupid town! You're a bunch of stupid primitives, from what I've seen!",
  "I am sorry to say that I expected such a response from an outerlander. I thought perhaps you might have been different to all the others...",
  "Why will no-one talk to me?",
  "Do not take it personally, outerlander! We are a simple people, and it is our experience that keeping ourselves to ourselves is best. This is why speaking to outerlanders is forbidden.",
  "We do not wish to enter war with the outerlanders and their strange magics, so we limit all unauthorised communication.",
  "Then how come you're talking to me?",
  "Ah, this is because I am the chieftain. I am the one who authorises contact. You will not find many of my tribe so forthcoming with you, as I.",
  "Is there a way for you to authorise your tribe to talk to me then?",
  "Well, there is one way... but I doubt it is of any interest to you.",
  "This place? Why, this is Rellekka! Homeland of all Fremennik! I do not recognise your face outerlander; Where do you come from?",
  "That's not important...",
  "Hmmm... I will not press the issue then outerlander. How may my tribe and I help you?",
  "I seek an army to destroy Asgarnia!",
  "We will have no part in the squabbles of outerlander tribes. Their magics are strange and deadly to us, as we learnt long ago.",
  "If this is all that you came here for, then you have had a wasted journey. If you are looking for something else, then speak now for my patience dwindles.",
  "Why do you call me outerlander?",
  "Do not take it as an insult, outerlander. For us, this town is the center of all. Anyone not born here, or that we do not know and trust is an outerlander.",
  "So it basically means stranger?",
  "Aye, but that is an outerlander word. We do not judge someones ways by their name. It simply means one from the outerlands, or one not from Rellekka.",
  "I know our customs are foreign to you; perhaps you would like me to explain something else?",
  "Forget it! This all sounds like way too much work for a stupid vote at a meeting! I'll find someone else instead.",
  "Can I give you a present? Or maybe exchange you something for some wool?",
  "Ha! You stupid human! You think you trick Lalli? Me know you want my golden apples Well! You not get them! HAHAHA!",
  "Erm... okay then.",
  "No, honest, you're REALLY clever. Why, I could not contemplate a mere chicanery with an advanced intellect such as you currently present.",
  "Grrr! Why you insult me stupid human? Me know it are because you jealous of Lalli's huge brain and you try steal apples!",
  "I don't think drinking myself into a stupor is a very good way of testing my worthiness.",
  "Well, perhaps it's not, but it's my way. If you want my vote at the council, I'm afraid you're going to have to drink me under the table.",
  "I'm going to find someone else to vote for me then.",
  "As you wish, outerlander.",
  "You know what? No. This all sounds like a lot of hassle to me, and frankly I just can't be bothered with it right now.",
  "I'll go get someone else to vote for me.",
  "Sorry pal, we do not offer credit for any purchases made of Peter Potter's patented party potion! Come back when you have the cash!",
  "No, thinking about stuff isn't really my 'thing'. I'd rather go kill something. I'll find someone else to vote for me.",
  "As you wish, outerlander.",
]);
const table = require("../plugins/quests/data/chathead-animations.json");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const SIGMUND = 3894, BRUNDT = 9263, OLAF = 802, LALLI = 803, ASKELADDEN = 8403, MANNI = 3920, SIGLI = 3924, POISON = 4227, PEER = 3895;
const PET_ROCK = 3695, POTATO = 1942;
const CAULDRON = { id: 4149, tile: [2772, 3623], stand: [2771, 3622, 0] };
const AT = [2660, 3660, 0];
const BARD = 1, MERCHANT = 2, HUNTER = 6;
const running = (...trials) => ({ "quest.fremennik_trials.trials": trials.reduce((bits, trial) => bits | (1 << (trial * 3)), 0) });
const SOUP = 1 << 2 | 1 << 3 | 1 << 4 | 1 << 5;

const TALKS = {
  "Brundt, before the quest": { npc: BRUNDT },
  "Brundt, during it": { npc: BRUNDT, stage: 1 },
  "Olaf": { npc: OLAF, stage: 1 },
  "Olaf, how to go about it": { npc: OLAF, stage: 1, attributes: running(BARD) },
  "Lalli": { npc: LALLI, stage: 1, attributes: running(BARD) },
  "Lalli, with the pet rock": { npc: LALLI, stage: 1, attributes: running(BARD), items: [PET_ROCK] },
  "Lalli, after the soup": { npc: LALLI, stage: 1, attributes: { ...running(BARD), "quest.fremennik_trials.flags": SOUP } },
  "the soup, a vegetable": { stage: 1, attributes: running(BARD), items: [POTATO], pot: POTATO },
  "the soup, the last item": { stage: 1, attributes: { ...running(BARD), "quest.fremennik_trials.flags": SOUP & ~(1 << 4) }, items: [POTATO], pot: POTATO },
  "Askeladden": { npc: ASKELADDEN, stage: 1, attributes: running(BARD) },
  "Manni": { npc: MANNI, stage: 1 },
  "Sigmund": { npc: SIGMUND, stage: 1 },
  "Sigli": { npc: SIGLI, stage: 1 },
  "Sigli, during the hunt": { npc: SIGLI, stage: 1, attributes: running(HUNTER) },
  "the poison salesman": { npc: POISON, stage: 1, attributes: running(0) },
  "Peer": { npc: PEER, stage: 1, attributes: { "quest.fremennik_trials.trials": 2 << (MERCHANT * 3) } },
};

before(() => h.setup([AT, CAULDRON.stand], { definitions: true }));
after(() => h.teardown());

/** One way through a talk: the picks to make; it stops at the first menu after them. */
async function walk(t, { npc, pot, ...options }, picks) {
  const f = h.actor(t, { done: [], at: pot ? CAULDRON.stand : AT, ...options }), heads = {}, lines = [];
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  if (pot) {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === pot);
    await h.dispatch(f, { type: "item_on_object", objectId: CAULDRON.id, x: CAULDRON.tile[0], y: CAULDRON.tile[1], itemId: pot, slot, widgetId: 149 << 16 });
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  } else await h.talk(f, h.spawn(f, npc, [AT[0] + 1, AT[1], AT[2]]));
  const queue = [...picks];
  for (let i = 0; i < 150 && h.shown(f); i++) {
    const { who, text } = h.shown(f);
    if (who === "menu") {
      if (!queue.length) return { lines, menu: text.split("|") };
      await h.choose(f, queue.shift());
      continue;
    }
    if (!/Statement|Item/.test(who)) lines.push({ who: who === "PLAYER" ? "player" : who, text, head: heads[who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD] });
    await h.continueLine(f);
  }
  return { lines, menu: null };
}

/** Every line of a talk, through every option of its menus (an option already taken on the way is not taken again). */
async function hear(t, talk) {
  const heard = [], ways = [[]], menus = new Set();
  while (ways.length) {
    const picks = ways.pop();
    const { lines, menu } = await walk(t, talk, picks);
    heard.push(...lines);
    for (const option of menu ?? []) {
      const key = `${menu.join("|")}>${option}`;
      if (menus.has(key)) continue;
      menus.add(key);
      ways.push([...picks, option]);
    }
  }
  return heard;
}

/** The player's lines whose head depends on who hears them, and the ticks that show it. */
const TO = [
  ["Manni", "Hello there!", 567], // 1ceb8397 t1751
  ["Manni", "Great!", 567], // 1ceb8397 t1766
  ["Manni", "And what's that?", 554], // 1ceb8397 t1774
  ["Sigmund", "Hello there!", 588], // b1a6e22d t3115
  ["Lalli", "Hello there.", 588], // b1a6e22d t1278
  ["the soup, a vegetable", "Not just yet...", 588], // b1a6e22d t738
  ["the poison salesman", "I see...", 588], // b1a6e22d t2227
  ["Olaf, how to go about it", "Anything else?", 554], // c79d4cad t11697
];

test("the player's short lines have the head recorded with each of the council", async (t) => {
  for (const [name, text, head] of TO) {
    const sent = (await hear(t, TALKS[name])).filter((line) => line.who === "player" && line.text === text);
    assert.ok(sent.length > 0, `${name}: ${text}`);
    for (const line of sent) assert.equal(line.head, head, `${name}: ${text}`);
  }
});

test("Olaf names Fossegrimen as revision 243 does (rsprox.com c79d4cad t11700)", async (t) => {
  const lines = (await hear(t, TALKS["Olaf, how to go about it"])).filter(({ who, text }) => who === "Olaf the Bard" && text.startsWith("Well, when you have crafted your lyre"));
  assert.ok(lines.length > 0);
  for (const { text, head } of lines) {
    assert.equal(text, "Well, when you have crafted your lyre you will need the blessing of Fossegrimen to tune your lyre to perfection before you even consider a public performance.");
    assert.equal(head, 591);
  }
});

test("every recorded line of the council's talks is sent with its recorded head", async (t) => {
  const missing = new Set(Object.entries(HEADS).flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}: ${text}`))), unlisted = new Set();
  for (const [name, talk] of Object.entries(TALKS)) {
    for (const { who, text, head } of await hear(t, talk)) {
      const recorded = HEADS[who]?.[text];
      if (recorded === undefined) {
        // The default head on a line that is not known to be unrecorded: a recorded one was passed over.
        if (HEADS[who] && head === 589 && table[who]?.[text] === undefined && !UNRECORDED.has(text)) unlisted.add(`${who}: ${text}`);
        continue;
      }
      missing.delete(`${who}: ${text}`);
      assert.equal(head, recorded, `${name}, ${who}: ${text}`);
    }
  }
  assert.deepEqual([...missing], []);
  assert.deepEqual([...unlisted], []);
});
