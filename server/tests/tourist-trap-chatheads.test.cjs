// Run after `yarn build`: node --test tests/tourist-trap-chatheads.test.cjs
//
// The Tourist Trap's chat heads as six rsprox.com recordings (rev 243) show them; they agree on every line. The ticks
// are c4d5249a9b7c4705a3eb9f0c0816b148's. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, PASS, GATE, CAMP, BEDABIN, setup, enter, play, roll, useOnLoc, useOnNpc } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const IRENA = 6233, HAPPY_IRENA = 6234, CAPTAIN = 4635, SLAVE = 4632, ESCAPING_SLAVE = 4633, CAVE_GUARD = 4663, AL_SHABIM = 4637, SIAD = 15049;
const BEDABIN_GUARD = 4638, ANA = 6230, DRIVER = 4653;
/** Only the guards the map puts at the cave opening take the pineapple. */
const CAVE_GUARD_TILE = [3279, 9416, 0];
const AT_CAVE = [3279, 9415, 0], OFFICE = [3291, 3031, 1], AT_CART = [3286, 3022, 0], BY_ANA = [3302, 9465, 0], AT_LIFT = [3292, 9424, 0], AT_WINCH = [3280, 3018, 0];
const CLOTHES = ["DESERT_SHIRT", "DESERT_ROBE", "DESERT_BOOTS"];
const MATERIALS = ["TECHNICAL_PLANS", "HAMMER", "BRONZE_BAR"];
const GO = "Yeah, okay, let's give it a go.";
const AT_TENT = [3169, 3045, 0], TENT_DOOR = [2700, [3169, 3046], 1];
const beside = ([x, y, z]) => [x + 1, y, z];

/** [talk, npc, options for the player, picks, how many lines are spoken]. */
const TALKS = [
  ["Irena, ticks 14487-14534", IRENA, { stage: 0, at: PASS }, ["What's the matter?", "Yes."], 10],
  ["the captain, ticks 14601-14667", CAPTAIN, { stage: 1, at: GATE },
    ["Wow! A real captain!", "I'd love to work for a tough guy like you!", "Can't I do something for a strong Captain like you?",
      "Sorry Sir, I don't think I can do that.", "It's a funny captain who can't fight his own battles!"], 11],
  ["the slave, ticks 14855-14966 and 15266-15298", SLAVE, { stage: 5, at: CAMP, items: CLOTHES },
    ["I've just arrived.", "Oh yes, that sounds interesting.", "What's that then?", "I can try to undo them for you.", "It's funny you should say that...", GO, "Yes, I'll trade."], 27],
  ["the slave again, ticks 15181-15266", SLAVE, { stage: 6, at: CAMP, items: CLOTHES }, [GO], 4],
  ["the cave guard, ticks 15380-15427", CAVE_GUARD, { stage: 9, at: AT_CAVE, robes: true },
    ["I'd like to mine in a different area.", "Yes sir, you're quite right sir.", "Yes sir, we understand each other perfectly."], 9],
  ["Al Shabim, ticks 15676-15730", AL_SHABIM, { stage: 10, at: BEDABIN }, ["I am looking for a pineapple.", "Yes, I'm interested."], 11],
  ["Captain Siad, ticks 15844-15895", SIAD, { stage: 11, at: OFFICE, robes: true, attributes: { "the-tourist-trap:searched-bookcase": true } },
    ["I wanted to have a chat?", "You seem to have a lot of books!", "So, you're interested in sailing?", "I could tell by the cut of your jib."], 10],
  ["Al Shabim and the plans, ticks 16074-16115", AL_SHABIM, { stage: 12, at: BEDABIN, items: MATERIALS, feathers: 50 },
    ["Yes, I'm very interested.", "Yes, I'm kind of curious."], 8],
  ["Al Shabim and the dart, ticks 16246-16312", AL_SHABIM, { stage: 15, at: BEDABIN, items: ["PROTOTYPE_DART", "TECHNICAL_PLANS", "BEDABIN_KEY"] }, [], 8],
  ["the pineapple, ticks 16496-16514", CAVE_GUARD, { stage: 16, at: AT_CAVE, robes: true, items: ["TENTI_PINEAPPLE"] }, [], 4],
  ["the driver, ticks 17151-17253", DRIVER, { stage: 25, at: AT_CART, robes: true },
    ["Nice cart.", "One wagon wheel says to the other, 'I'll see you around'.", "'One good turn deserves another'", "Fired... no, shot perhaps!",
      "In for a penny in for a pound.", "Well, you see, it's like this...", "Prison riot in ten minutes, get your cart out of here!", "You can't leave me here, I'll get killed!"], 17],
  ["Irena and Ana, ticks 17339-17392", IRENA, { stage: 26, at: PASS, items: ["ANA_IN_A_BARREL"] }, ["Fletching.", "Fletching."], 8],
];

/** Speaker -> words -> the recorded head: kept here, apart from the list the server reads. */
const HEADS = {
  Irena: {
    "Boo hoo! Oh dear, my only daughter....": 610,
    "Oh dear... my daughter, Ana, has gone missing in the desert. I fear that she is lost, or perhaps... *sob* even worse.": 612,
    "*Sob* she went in there just a few days ago, *Sob* she said she would be back yesterday.": 611,
    "*Sob* And she's not...": 610,
    "Oh thank you! You've made me a very happy mother, I just hope it's not too late!": 568,
    "I did go looking for her myself and I came across some footprints just a little way south. I'm worried that they lead to the desert mining camp!": 577,
    "Hey, great you've found Ana!": 588,
    "Thank you very much for returning my daughter to me. I'm really very grateful... I would like to reward you for your bravery and daring.": 569,
    "I can offer you increased knowledge in two of the following areas.": 568,
    "Okay, now choose your second skill.": 567,
    "Okay, that's all the skills I can teach you!": 567,
  },
  player: {
    "What's the matter?": 588,
    "When did she go into the desert?": 588,
    "I'll find her for you!": 567,
    "Do you have any ideas on where she may have gone?": 554,
    "Wow! A real captain!": 588,
    "I'd love to work for a tough guy like you!": 588,
    "Can't I do something for a strong Captain like you?": 588,
    "Sorry Sir, I don't think I can do that.": 610,
    "It's a funny captain who can't fight his own battles!": 554,
    "I've just arrived.": 554,
    "Oh yes, that sounds interesting.": 588,
    "What's that then?": 588,
    "I can try to undo them for you.": 588,
    "It's funny you should say that actually.": 588,
    "If I can get the chains off, you have to give me something, okay?": 555,
    "I want your clothes!": 567,
    "I can dress like a slave and gain access to the mine area to scout it out.": 555,
    "Yeah, okay, let's give it a go.": 588,
    "Yes, I'll trade.": 588,
    "Yeah, good luck to you too!": 588,
    "I'd like to mine in a different area.": 588,
    "Yes sir, you're quite right sir.": 588,
    "Yes sir, we understand each other perfectly.": 588,
    "I am looking for a pineapple.": 588,
    "Oh yes?": 592,
    "Yes, I'm interested.": 592,
    "I wanted to have a chat?": 567,
    "You seem to have a lot of books!": 567,
    "So, you're interested in sailing?": 588,
    "I could tell by the cut of your jib.": 588,
    "Yes, I'm very interested.": 588,
    "Yes, I'm kind of curious.": 588,
    "Hey... I have something for you!": 592,
    "So, can I go through now please?": 554,
    "Nice cart.": 588,
    "One wagon wheel says to the other, 'I'll see you around'.": 568,
    "'One good turn deserves another.'": 588,
    "Fired... no, shot perhaps!": 567,
    "In for a penny in for a pound.": 567,
    "Well, you see, it's like this...": 592,
    "Prison riot in ten minutes, get your cart out of here!": 588,
    "You can't leave me here, I'll get killed!": 588,
    "Yes please.": 588,
    "Oh, it was nothing.": 592,
    "I said you were very gregarious!": 567,
    "Al Shabim said I could enter, here are the plans!": 567,
  },
  "Mercenary Captain": {
    "Be off effendi, you are not wanted around here.": 588,
    "Hmmm, oh yes, what can you do?": 588,
    "You could bring me the head of Al Zaba Bhasim.": 588,
    "He is the leader of the notorius desert bandits, they plague us daily. You should find them west of here. You should have no problem in finishing them all off. Do this for me and maybe I will consider helping you.": 591,
    "Hmm, well yes, I did consider that you might not be right for the job. Be off with you then before I turn my men loose on you.": 590,
    "Very well, if you're challenging me, let's get on with it!": 614,
  },
  "Male slave": {
    "You look like a new 'recruit'. How long have you been here?": 589,
    "Yeah, it looks like it as well. It's a shame that I won't be around long enough to get to know you. I'm making a break for it today. I have a plan to get out of here! It's amazing in its sophistication.": 570,
    "Yes, it is actually. I have all the details figured out except for one.": 568,
    "-- The slave rattles the chains on his arms loudly. -- These bracelets, I can't seem to get them off. If I could get them off, I'd be able to climb my way out of here.": 591,
    "Really, that would be great... -- The slave looks at you strangely. -- Hang on a minute... I suppose you want something for doing this?": 556,
    "The last time I did a trade in this place, I nearly lost the shirt from my back!": 576,
    "-- The slave looks at you blankly. --": 13967,
    "Yeah, go on!": 588,
    "Sure, what do you want?": 554,
    "Blimey!": 571,
    "You're either incredibly brave or incredibly stupid. But what would I wear if you take my clothes? Get me some nice desert clothes and I'll think about it?": 590,
    "Do you still want to try and undo the locks for me?": 554,
    "Great!": 588,
    "Great! You did it! Do you want to trade clothes now?": 588,
    "Great! You have the Desert Clothes! -- The slave starts undressing right in front of you -- Okay, here's the clothes, I won't need them anymore.": 569,
    "Hello again, do you want to try and unlock my chains? I'd really appreciate it!": 555,
  },
  "Escaping slave": {
    "Right, I'm off! Good luck!": 588,
  },
  Guard: {
    "Yeah, what do you want?": 614,
    "Oh, you want to work in another area of the mine eh? --The guard seems pleased with his rhetorical question.-- Well, I can understand that! A change is as good as a rest they say.": 570,
    "Of course I'm right. And what goes around comes around as they say. And it's been absolutely ages since I've had anything different to eat.": 569,
    "What I wouldn't give for some whole, fresh, ripe and juicy pineapple for a change. And those Tenti's have the best pineapple in this entire area.": 569,
    "I'm sure you get my meaning...": 588,
    "Okay, good then. And remember, I prefer my pineapples whole, not chopped up with all the juice gone.": 589,
    "Great! Just what I've been looking for! Mmmmmmm... Delicious!! This is soo nice! Mmmmm, *SLURP* Yummmm... Oh yes, this is great.": 569,
    "Yes, yes, of course... a deal's a deal!": 567,
    "Hey, that Barrel looks heavy, do you need a hand?": 554,
    "Blimey! This is heavy!": 588,
    "~ The guard looks around, surprised at Ana's outburst. ~ What was that?": 573,
    "I could have sworn I heard something!": 575,
    "What was that you said?": 614,
    "Oh, right, how very nice of you to say so. -- The guard seems flattered. --": 569,
    "Anyway, let's get this barrel up to the surface, plenty more work for you to do!": 589,
    "Oh, there's no one operating the lift up top, hope this barrel isn't urgent? You'd better get back to work!": 589,
  },
  "Al Shabim": {
    "Hello Effendi!": 588,
    "I am Al Shabim, greetings on behalf of the Bedabin nomads. Now... what can I do for you?": 568,
    "Oh yes, well that is interesting. Our sweet pineapples are renowned throughout the whole of Kharid ! And I'll give you one if you do me a favour?": 556,
    "Captain Siad at the mining camp is holding some secret information. It is very important to us and we would like you to get it for us. It gives details of an interesting, yet ancient weapon.": 591,
    "We would gladly share this information with you. All you have to do is gain access to his private room upstairs. We have a key for the chest that contains this information. Are you interested in our deal?": 591,
    "That's great Effendi!": 567,
    "Here is a copy of the key that should give you access to the chest.": 589,
    "Bring us back the plans inside the chest, they should be sealed. All haste to you Effendi!": 568,
    "Aha! I see you have the plans. This is great! However, these plans do indeed look very technical. My people have further need of your skills.": 590,
    "If you can help us to manufacture this item, we will share its secret with you. Does this deal interest you effendi?": 590,
    "Great, I can see that you have some feathers, a bar of Bronze and a hammer. Are you still willing to help make the weapon?": 569,
    "Okay Effendi, you need to follow the plans. You will need some special tools for this... There is an anvil in the other tent. You have my permission to use it, but show the plans to the guard.": 591,
    "You have the plans and all the items needed. You should be able to complete the item on your own. Please bring me the item when it is finished.": 590,
    "Wonderful, I see you have made the new weapon!": 588,
    "This is truly fantastic Effendi!": 588,
    "We will take the technical plans for the weapon as well.": 588,
    "We are forever grateful for this gift. My advisors have discovered some secrets which we will share with you.": 589,
    "Please accept this selection of six bronze throwing darts as a token of our appreciation.": 568,
    "I'll take that key off your hands as well effendi! Many thanks!": 589,
    "Oh, and here is your pineapple!": 588,
  },
  "Captain Siad": {
    "What are you doing in here?": 614,
    "You don't belong in here, get out!": 614,
    "Yes, I do. Now please get to the point?": 614,
    "Well, yes actually... It's been a passion of mine for some years...": 568,
    "Oh yes? Really?": 567,
    "Well, I was quite a catch in my day you know!": 567,
  },
  "Mine cart driver": {
    "Hmmm.": 554,
    "-- The cart driver smirks a little. --": 567,
    "Are you trying to get me fired?": 567,
    "Ha ha ha! You're funny! -- The cart driver checks that guards aren't watching. -- What're you in fer?": 568,
    "Ha ha ha, oh stop it!": 567,
    "What can I do for you anyway?": 567,
    "Yeah!": 575,
    "Oh, right..yes... yess, okay...": 571,
    "Oh, right... Okay, you'd better jump in the cart then! Quickly!": 576,
    "Hurry up, get in the cart or I'll go without you!": 588,
  },
  "Ana (in a Barrel)": {
    "-- You show Irena the barrel with Ana in it. -- Hey great, there's my Mum!": 13967,
    "-- You manage to squeeze Ana into the barrel, -- -- despite her many complaints. -- I djont fit in dis bawwel... Wet me out!!": 616,
    "Why you cheeky....!": 614,
    "Yes you did you ignoramus.": 614,
    "You creep!": 614,
    "Let me out!": 614,
    "Let me out of here, I feel sick!": 614,
  },
  Ana: {
    "Great! Thanks for getting me out of that mine! And that barrel wasn't too bad anyway! Pop by again sometime, I'm sure we'll have a barrel of laughs!": 569,
    "Oh! I nearly forgot! Here's a key I found in the tunnels. It might be of some use to you, not sure what it opens. Sorry, but I have to go now.": 569,
    "Hey, what do you think you're doing?": 614,
  },
  "Ana (in-a-barrel),": {
    "Get me OUT OF HERE!": 614,
  },
  "Bedabin Nomad Guard": {
    "Okay go ahead.": 567,
  },
};

const plain = (text) => text.replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const missing = new Set(Object.entries(HEADS).flatMap(([speaker, lines]) => Object.keys(lines).map((text) => `${speaker}: ${text}`)));
/** Each line's event, which holds the head the quest asked for: 589 is also what the engine shows unasked. */
const asked = new Map();
const askedKey = (spoken, text) => `${spoken ? "player" : "npc"}: ${plain(text)}`;
before(() => h.PM.createApi("TouristTrapHeadsTest").onCustomEvent("npc-dialogue:line", (event) => {
  // The transcript's misspelling is put right as the line is shown.
  asked.set(askedKey(event.step?.player !== undefined, event.text.replace("them all of.", "them all off.")), event);
}));

/** Every spoken line of `lines` is in the table, and showed its head because the quest asked for it. */
function assertHeads(lines, count) {
  const spoken = lines.filter(({ who, npcId }) => who === "PLAYER" || npcId !== undefined);
  const shown = spoken.map(({ who, text, head }) => [who === "PLAYER" ? "player" : who, plain(text), head]);
  assert.deepEqual(shown, shown.map(([speaker, text]) => [speaker, text, HEADS[speaker]?.[text]]));
  assert.deepEqual(shown.map(([speaker, text]) => asked.get(askedKey(speaker === "player", text))?.expression), shown.map(([, , head]) => head));
  assert.equal(shown.length, count);
  for (const [speaker, text] of shown) missing.delete(`${speaker}: ${text}`);
}
function player(t, { feathers = 0, ...options }) {
  const f = enter(t, { login: true, ...options });
  if (feathers) f.player.getInventory().adds(h.core.ItemIdentifiers.FEATHER, feathers);
  return f;
}

for (const [name, npc, options, picks, count] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const f = player(t, options);
    roll(t, 0);
    if (npc === IRENA) h.spawn(f, HAPPY_IRENA, beside(beside(options.at)));
    await h.talk(f, h.spawn(f, npc, npc === CAVE_GUARD ? CAVE_GUARD_TILE : beside(options.at)));
    const lines = await play(f, picks);
    assertHeads(lines, count);
  });
}

test("Ana into her barrel, ticks 16724-16729", async (t) => {
  const f = player(t, { stage: 18, at: BY_ANA, robes: true, items: ["BARREL"] });
  await useOnNpc(f, "BARREL", h.spawn(f, ANA, beside(BY_ANA)));
  assertHeads(await play(f), 2);
});

test("the guard at the lift, ticks 16906-16974", async (t) => {
  const f = player(t, { stage: 21, at: AT_LIFT, robes: true, items: ["ANA_IN_A_BARREL"] });
  await useOnLoc(f, "ANA_IN_A_BARREL", 18951, [3292, 9423]);
  assertHeads(await play(f, ["Yes please.", "I said you were very gregarious!"]), 14);
});

test("Ana in her barrel by the cart, up the winch and beside it, ticks 16877, 17097 and 17111", async (t) => {
  for (const [stage, at, id, tile] of [[20, [3302, 9417, 0], 2681, [3303, 9418]], [22, AT_WINCH, 18888, [3279, 3017]], [23, AT_WINCH, 18963, [3278, 3017]]]) {
    const f = player(t, { stage, at, robes: true });
    await h.clickObject(f, id, tile, 2);
    assertHeads(await play(f), 1);
  }
});

test("the driver once he has agreed, 8292afa5a81342a999bd711229848baf tick 6928", async (t) => {
  const f = player(t, { stage: 25, at: AT_CART, robes: true, attributes: { "the-tourist-trap:driver-agreed": true } });
  await h.talk(f, h.spawn(f, DRIVER, beside(AT_CART)));
  assertHeads(await play(f), 1);
});

test("the Bedabin Nomad Guard at the tent, ticks 16152-16156", async (t) => {
  const f = player(t, { stage: 13, at: AT_TENT, items: MATERIALS, feathers: 50 });
  h.spawn(f, BEDABIN_GUARD, beside(AT_TENT));
  await h.clickObject(f, ...TENT_DOOR);
  assertHeads(await play(f), 2);
});

test("the talks above show every line that has a recorded head", () => {
  assert.deepEqual([...missing], []);
});
