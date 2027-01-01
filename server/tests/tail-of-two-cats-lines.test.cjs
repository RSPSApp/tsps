// Run after `yarn build`: node --test tests/tail-of-two-cats-lines.test.cjs
// The chatheads and line breaks of A Tail of Two Cats' talks: rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 (t16604-16705,
// t16726-16813, t17444-17532, t17579-17671, t17772-17882) and 91ccd60ef3f64047adcb3029131b470a (t501-508, t717, t738-763), revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, REGIONS, actor } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());

// Independent packet expectations from A and C. Tick, group, head (null for the player), animation, wire text.
// Local dialogue heads differ for Gertrude (7723 vs 3500), Reldo (4242 vs 6203) and final Unferth (4241 vs 4237).
const expected = [
  ["A16604", 231, 4237, 610, "Hello, I see you have a cat."],
  ["A16607", 231, 5597, 588, "Meow."],
  ["A16610", 217, null, 588, "Indeed I do! Do you have a cat?"],
  ["A16613", 231, 4237, 571, "I do! His name is Bob but I can't find him!"],
  ["A16616", 217, null, 610, "Oh dear..."],
  ["A16618", 231, 4237, 610, "I haven't seen him for a week! What am I to do?!"],
  ["A16621", 231, 5597, 614, "What a wet blanket, Bob can look after himself."],
  ["A16625", 217, null, 588, "I know puss, but he is in distress."],
  ["A16628", 231, 4237, 575, "Whaa..."],
  ["A16630", 217, null, 588, "Never mind."],
  ["A16635", 217, null, 567, "Tell you what. I'll help you!"],
  ["A16637", 231, 4237, 567, "Would you? Oh that would be so great!"],
  ["A16640", 231, 4237, 588, "I don't want to leave the house in case Bob comes back."],
  ["A16643", 231, 4237, 610, "He must be hungry by now!"],
  ["A16646", 231, 5597, 614, "This guy gets on my nerves."],
  ["A16649", 217, null, 614, "Shh!"],
  ["A16651", 231, 4237, 575, "Huh?"],
  ["A16653", 217, null, 588, "Er... Where did you see Bob last?"],
  ["A16656", 231, 4237, 611, "Well he usually comes back to me once a week. Usually<br>a Wednesday a bit before lunchtime."],
  ["A16659", 217, null, 554, "I wonder why it's on a Wednesday."],
  ["A16662", 231, 4237, 611, "Hmph, well, this week he hasn't come back for his food<br>and I'm worried."],
  ["A16666", 217, null, 554, "So he could be anywhere?"],
  ["A16669", 231, 4237, 610, "I guess so."],
  ["A16671", 231, 4237, 588, "I've just had an idea!"],
  ["A16674", 231, 5597, 605, "Oh my, you win... a biscuit!"],
  ["A16676", 217, null, 614, "Puss!"],
  ["A16678", 231, 4237, 614, "Do you want to help or not?!"],
  ["A16681", 217, null, 588, "I said I would, didn't I?"],
  ["A16683", 231, 4237, 588, "Ok."],
  ["A16685", 231, 4237, 588, "My friend Hild is cleverer than me..."],
  ["A16688", 231, 5597, 605, "ANYONE would be 'cleverer'!"],
  ["A16691", 217, null, 605, "Hehe!"],
  ["A16693", 231, 4237, 614, "This isn't funny!"],
  ["A16695", 217, null, 610, "Sorry!"],
  ["A16697", 231, 4237, 612, "Where was I? Oh yes... my friend Hild might be able<br>to locate where Bob is, she lives in the house just up the<br>road."],
  ["A16701", 217, null, 567, "Ok. I'll go speak to her!"],
  ["A16703", 231, 4237, 610, "Please hurry!"],
  ["A16726", 231, 4112, 589, "Greetings Adventurer, why have you come to me in my<br>abode?"],
  ["A16729", 217, null, 588, "Greetings Hild, I am trying to find Unferth's cat..."],
  ["A16732", 231, 5597, 614, "Unferth's cat? Pfft! Unferth is Bob's human!"],
  ["A16735", 217, null, 588, "What are you talking about?"],
  ["A16738", 231, 4112, 568, "Your cat speaks some truth, it is humans that<br>misinterpret their relationship with cats."],
  ["A16742", 217, null, 571, "You understand what my cat is saying?!"],
  ["A16745", 231, 4112, 567, "Indeed."],
  ["A16747", 217, null, 575, "Er..."],
  ["A16749", 231, 5597, 588, "Bob didn't come home this week."],
  ["A16751", 231, 4112, 589, "Hmm. This is not like Bob, I wonder what could be the<br>problem?"],
  ["A16754", 231, 5597, 615, "I don't think there is a problem, Bob is probably chasing<br>females again!"],
  ["A16758", 217, null, 575, "Hello? I'm still here!"],
  ["A16760", 231, 4112, 568, "I am sorry [player name]. I will help Unferth find Bob, he<br>has been a friend of mine for many years."],
  ["A16764", 217, null, 575, "Ah... good! He could be anywhere though!"],
  ["A16767", 231, 4112, 570, "I see you have an Amulet of Catspeak. If you open the<br>amulet up, you will see contained inside is a mechanism.<br>If this is enchanted correctly it can be used to locate a<br>cat, in our case Bob. If you bring me five death runes"],
  ["A16773", 231, 4112, 567, "then I will be able to perform the enchantment for you."],
  ["A16777", 217, null, 588, "I have the death runes with me now."],
  ["A16781", 231, 4112, 589, "Good. Give me the amulet so that I may perform the<br>enchantment."],
  ["A16793", 231, 4112, 591, "Using the enchanted amulet is easy; open up the amulet<br>and you'll see a cat's face, use the whiskers to rotate<br>the cats nose. You'll see the nose move and the new<br>direction highlighted. When the nose points in the"],
  ["A16800", 231, 4112, 591, "direction that Bob is in, the eyes will light up and the<br>mouth will open. You'll need to head in that direction<br>and then check the direction again. If you are very<br>close to Bob then the eyes and mouth will animate no"],
  ["A16809", 231, 4112, 589, "matter which way the nose is pointing. That's all there is<br>to it, good luck!"],
  ["A16813", 217, null, 567, "Thanks!"],
  ["A17444", 217, null, 567, "Bob! I've found you at last!"],
  ["A17447", 231, 5597, 567, "Hi Bob!"],
  ["A17449", 231, 4113, 588, "Hi there son."],
  ["A17452", 217, null, 571, "Don't start that again!"],
  ["A17454", 231, 5597, 589, "The humans have been looking for you, they get<br>worried too easily."],
  ["A17457", 231, 4113, 610, "Ah. I should've realised Unferth would miss me."],
  ["A17460", 231, 5597, 588, "What's up?"],
  ["A17463", 231, 4113, 610, "Sigh. I can't believe it but I've fallen for Neite!"],
  ["A17466", 217, null, 575, "Neite...now, I'm sure I've heard that name before..."],
  ["A17469", 231, 4113, 613, "What a beauty she is! It's the way the shimmer from<br>the hot sand makes her eyes sparkle, the way she flicks<br>her tail as she leaps gracefully across the pyramids, the<br>way she cleans herself after a good rat. As you humans"],
  ["A17476", 231, 4113, 613, "would say, she's the cat's whiskers. Oh how I long to be<br>curled up with her in front of a log fire and a big bowl<br>of tuna. Menaphos would be a great place to start a<br>family."],
  ["A17482", 231, 5597, 572, "Wow! He's got it bad! Real bad! I never thought I'd<br>see the day!"],
  ["A17486", 231, 4113, 613, "I know but there is something about her. The way<br>she...well, it's everything! Oh, the hidden pain of love.<br>Love lies not with the eyes but with the mind, and<br>therefore is the winged Cupid painted blind."],
  ["A17493", 217, null, 575, "I'm starting to feel sick..."],
  ["A17497", 231, 4113, 610, "I haven't been home because I've wanted to be alone."],
  ["A17500", 231, 5597, 588, "Does Neite feel the same way about you?"],
  ["A17503", 231, 4113, 612, "She said she has feelings for me but would never get<br>involved with someone like me that has no family or<br>status."],
  ["A17509", 231, 5597, 588, "Don't you know who your parents are?"],
  ["A17512", 231, 4113, 611, "All I know is that Gertrude found me on her doorstep<br>one day. She looked after me when I was a kitten."],
  ["A17516", 217, null, 575, "The crazy cat lady?"],
  ["A17519", 231, 5597, 588, "Don't you have any memory of your parents?"],
  ["A17522", 231, 4113, 611, "Nothing! The furthest back I can remember is<br>Gertrude looking after me."],
  ["A17526", 231, 5597, 589, "[player name] let's go and talk to Gertrude! Perhaps she<br>knows who Bob's parents are!"],
  ["A17530", 217, null, 614, "Do I look like a match maker?!"],
  ["A17532", 231, 5597, 614, "Come on! We can help Bob!"],
  ["A17579", 217, null, 567, "Hello again Gertrude!"],
  ["A17581", 231, 7723, 567, "Welcome back adventurer! How is your cat?"],
  ["A17584", 231, 5597, 567, "I'm fine thanks."],
  ["A17586", 217, null, 567, "He says he's fine."],
  ["A17589", 231, 7723, 606, "What can I do for you then? I hope it's not about<br>death runes. I heard a terrible rumour you know."],
  ["A17594", 217, null, 575, "Death runes? No idea.... No, it's not that. I, erm..."],
  ["A17597", 231, 7723, 588, "Come on, spit it out."],
  ["A17599", 217, null, 575, "This is going to sound silly..."],
  ["A17602", 231, 7723, 568, "Why, are you going to talk in a stupid accent? Go on,<br>try me."],
  ["A17605", 217, null, 575, "Ok... Well... Do you know who Bob's parents are?"],
  ["A17608", 231, 7723, 591, "Bob.... you mean the big tomcat who hangs around the<br>Heroes' guild? No, I'm afraid I don't know a lot about<br>him. People round here know I care for sick and<br>abandoned animals, and one day I found a basket with"],
  ["A17614", 231, 7723, 591, "a kitten inside it left on my doorstep. I brought him up<br>as best I could and he soon learnt to take care of<br>himself. He really was an amazing little thing. There<br>was this one time when....."],
  ["A17624", 231, 5597, 589, "We don't have time for this, Bob could be in trouble!<br>Tell her to get on with it."],
  ["A17628", 231, 7723, 568, "Crumbs! Your cat's quite noisy isn't it? Is everything<br>OK?"],
  ["A17631", 217, null, 611, "No, it's erm... It needs to be taken to the vets,<br>URGENTLY. For an emergency AMPUTATION!"],
  ["A17634", 231, 5597, 615, "I do hope you're joking. These claws are real you<br>know, none of your bronze nonsense."],
  ["A17638", 217, null, 569, "See, it just can't stop howling. Allergic to cat hair<br>apparently. Anyway, you were talking about Bob's<br>parents."],
  ["A17644", 231, 7723, 589, "Oh was I... Oh yes, well, I'm afraid I don't know<br>anything about them adventurer."],
  ["A17647", 231, 5597, 590, "Hang on, maybe this is something to do with the<br>legend... yes, it just might. Have you ever heard of<br>Robert the Strong?"],
  ["A17652", 217, null, 575, "Vaguely?"],
  ["A17654", 231, 5597, 588, "Ask Gertrude if she knows anything."],
  ["A17657", 217, null, 576, "Hmm... Gertrude, do you know anything of the legend,<br>Robert the Strong?"],
  ["A17661", 231, 7723, 590, "No, sorry. If it's a legend, it's Reldo you need to talk<br>to. He's in Varrock palace library, knows all about that<br>kind of thing."],
  ["A17666", 231, 5597, 588, "Good old Gertrude! Come on, lets go."],
  ["A17669", 217, null, 575, "But..."],
  ["A17671", 231, 5597, 614, "I'll explain later!"],
  ["A17772", 217, null, 575, "I have a cat related question."],
  ["A17775", 231, 4242, 554, "Yes?"],
  ["A17777", 217, null, 575, "Well..."],
  ["A17779", 231, 5597, 588, "Go on... ask him."],
  ["A17783", 217, null, 588, "Okay, okay. I'm on it."],
  ["A17786", 217, null, 588, "Do you know anything about Robert the Strong?"],
  ["A17789", 231, 4242, 590, "Ah, Robert the Strong. There's some details on him in<br>one of my books on the history of Gielinor. Let's see<br>now..."],
  ["A17794", 231, 4242, 589, "Fourth Age... Popular Lore... Ah here we are, Robert<br>the Strong!"],
  ["A17798", 231, 4242, 591, "'Not much is known about the hero called Robert the<br>Strong. Most folk tales describe him as being taller than<br>the tallest human and far stronger than the strongest<br>warrior.'"],
  ["A17805", 231, 4242, 590, "'He wields a six foot tall longbow and travels with his<br>faithful panther, Odysseus. He is said to have had a<br>personal crusade against the dragonkin...'"],
  ["A17810", 217, null, 575, "Dragonkin?"],
  ["A17812", 231, 4242, 588, "I'm coming to that."],
  ["A17815", 231, 4242, 591, "'The stories tell of the dragonkin being an intelligent<br>race of bird-like creatures that walked rather than using<br>their wings. They are said to be immortal, but cannot<br>reproduce.'"],
  ["A17822", 231, 4242, 589, "'Because of this, they became very afraid of death and<br>shunned all other races.'"],
  ["A17826", 231, 4242, 590, "'Some even say the dragonkin made corrupted versions<br>of themselves for protection, what we now know as<br>dragons. However, this has never been proven.'"],
  ["A17831", 217, null, 575, "Hmm... Doesn't sound very believable."],
  ["A17834", 231, 4242, 590, "There's no doubt that some elements of these tales have<br>been overexaggerated for storytelling purposes, but you<br>should be careful of outright dismissing them."],
  ["A17840", 231, 4242, 591, "Robert the Strong is a name that often comes up in<br>stories from the Fourth Age. There's no reason not to<br>believe that these folk tales are based on events that<br>actually happened."],
  ["A17847", 217, null, 575, "Thank you Reldo, you've been most... helpful."],
  ["A17850", 217, null, 576, "That was a nice tale for mothers to tell their children,<br>but I don't see how this helps Bob?"],
  ["A17854", 231, 5597, 568, "Don't you think it's odd that no one knows where Bob<br>came from?"],
  ["A17857", 217, null, 575, "I guess, but he's just a cat... right?"],
  ["A17860", 231, 5597, 615, "I'd hoped you would've understood by now that there's<br>more to cats than humans believe!"],
  ["A17864", 217, null, 576, "Ok, ok! I get your point, after all I'm being dragged<br>round Gielinor by... my cat!"],
  ["A17868", 231, 5597, 605, "I wouldn't say dragged... let's call it a partnership!"],
  ["A17871", 217, null, 567, "Ok!"],
  ["A17873", 217, null, 575, "So are you saying that Robert the Strong is... is..."],
  ["A17877", 217, null, 571, "Bob?!"],
  ["A17880", 231, 5597, 605, "Let's ask Bob!"],
  ["A17882", 217, null, 605, "Let's go!"],
  ["C501", 217, null, 567, "Hi Bob! How's it hang... going?"],
  ["C504", 231, 4113, 568, "Wonderful! Neite and I have been all over Gielinor!<br>We 'borrowed' a magic carpet..."],
  ["C717", 217, null, 605, "Phew!"],
  ["C738", 217, null, 567, "Hi Unferth!"],
  ["C740", 231, 4241, 567, "Hello! Bob came home today! I'm so happy!"],
  ["C743", 217, null, 567, "That's good news!"],
  ["C745", 231, 4241, 588, "Fat lot of use you were! He came home on his own!"],
  ["C748", 217, null, 571, "Er..."],
  ["C750", 231, 5597, 614, "This guy is unbelievable!"],
  ["C752", 217, null, 588, "You're not wrong."],
  ["C755", 231, 4241, 605, "Of course I'm not wrong."],
  ["C757", 217, null, 610, "I'll be going now."],
  ["C759", 231, 4241, 589, "Before you go, I found the strangest thing. There was<br>a package left under the bed, it's addressed to you."],
];

// A missing row can otherwise fall back to the same default animation and automatic break.
function checkRows(data) {
  const speakers = { 4237: "Unferth", 4241: "Unferth", 4112: "Hild", 4113: "Bob", 7723: "Gertrude", 4242: "Reldo", 5597: "Cat" };
  const rows = Object.entries(data).filter(([key]) => key !== "_source").flatMap(([, lines]) => lines);
  assert.equal(rows.length, expected.length);
  for (const [index, [tick, , id, animation, text]] of expected.entries()) {
    assert.deepEqual(rows[index], [animation, text, id === null ? "Player" : speakers[id]], tick);
  }
}

test("every recorded row has its own words, speaker and animation", () => {
  checkRows(require("../plugins/quests/tailoftwocats/data/lines.json"));
});

function watch(f) {
  const sender = f.player.getPacketSender(), sent = [];
  let head, animation;
  for (const method of ["sendPlayerHeadOnInterface", "sendNpcHeadOnInterface", "sendInterfaceAnimation", "sendString"]) {
    const send = sender[method].bind(sender);
    sender[method] = (first, second, ...rest) => {
      if (method === "sendPlayerHeadOnInterface") head = [first, null];
      if (method === "sendNpcHeadOnInterface") head = [second, first];
      if (method === "sendInterfaceAnimation") animation = [first, second];
      if (method === "sendString" && [217, 231].includes(second >>> 16) && (second & 65535) === 6) {
        const group = second >>> 16, widget = (group << 16) | 2;
        assert.equal(head?.[0], widget);
        assert.equal(animation?.[0], widget);
        sent.push([group, head[1], animation[1], first]);
        head = animation = null;
      }
      return send(first, second, ...rest);
    };
  }
  return sent;
}

for (const [name, start, end, stage, npc, picks, options] of [
  ["Unferth", 0, 37, 0, NPC.UNFERTH, ["Yes."]],
  ["Hild", 37, 59, 1, NPC.HILD, [], { amulet: ITEM.AMULET, items: [[ITEM.DEATH_RUNE, 5]] }],
  ["Bob found", 59, 84, 2, NPC.BOB, []],
  ["Gertrude", 84, 110, 3, NPC.GERTRUDE, ["Ask about Bob's parents."]],
  ["Reldo", 110, 140, 4, NPC.RELDO, ["I have a cat related question."]],
  ["Bob back", 140, 143, 50, NPC.BOB, []],
  ["Unferth at the end", 143, 153, 60, NPC.UNFERTH, []],
]) {
  test(`${name}: recorded group, head, animation and text`, async (t) => {
    const f = actor(t, stage, options), sent = watch(f);
    const target = h.spawn(f, npc, [2920, 3557, 0]);
    target.getMovementQueue().setBlockMovement(true);
    await h.talk(f, target);
    for (let i = 0, idle = 0; i < (stage === 50 ? 300 : 150) && idle < (stage === 50 ? 130 : 14); i++) {
      if (stage === 50 && h.shown(f)?.text === "Phew!") break;
      if (!h.shown(f)) { idle++; h.tick(f); continue; }
      idle = 0;
      if (h.shown(f)?.who === "menu") await h.choose(f, picks[0]);
      else await h.continueLine(f);
    }
    const actual = sent.filter(([, , , text]) => !text.startsWith("Hello there, "));
    const route = stage === 50 ? [...actual.slice(0, 2), actual.at(-1)] : actual;
    const username = f.player.getDisplayName();
    assert.equal(route.length, end - start);
    for (const [index, [tick, group, head, animation, words]] of expected.slice(start, end).entries()) {
      assert.deepEqual(route[index], [group, head, animation, words.replace("[player name]", username)], tick);
    }
    assert.ok(!f.said.some(({ who }) => who === "Cat"));
    if (stage !== 50) assert.ok(f.said.some(({ who }) => who === "Hell-kitten"));
  });
}
