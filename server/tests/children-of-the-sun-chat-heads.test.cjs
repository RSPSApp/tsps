// Run after `yarn build`: node --test tests/children-of-the-sun-chat-heads.test.cjs
//
// The chat heads of Children of the Sun, as its public recordings (docs/quests/children-of-the-sun/README.md) show them. Every
// talk of the quest is driven with real packets, every plugin and the real transcripts, and each line the client is sent is
// checked against the recorded head; a recorded line that no talk sends any more fails too.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const SQUARE = [3224, 3426, 0], POST = [3211, 3436, 0], ROOF = [3203, 3474, 2], HOUSE = [3259, 3400, 0];
const HOUSE_DOOR = 50048;
const FAILED = "quest.children_of_the_sun.tail-fail", GUARDS = "quest.children_of_the_sun.guards", MET = "quest.children_of_the_sun.met-alina";
/** Lines no public recording shows; both sites were searched for each. */
const UNRECORDED = [
  "What can you tell me about Varlamore?",
  "It's far across the western sea, over the mountains south of Great Kourend. Between the sea and the mountains, it's totally isolated! No one is allowed to come or go without good reason.",
  "Sounds like a prison.",
  "Quite the opposite! It's a beautiful and prosperous kingdom, ruled over by the Sun Queen!",
  "The Sun Queen?",
  "Yes! She rules from her palace in their capital, Civitas illa Fortis. The sun plays an important role in Varlamorian life. In fact, they worship it!",
  "What... the sun?",
  "That's right! They have their own religion over there dedicated to the sun and the moon. Isn't that fascinating?",
  "I don't know... It all sounds a bit odd to me.",
  "How come you know so much about Varlamore?",
  "A while back, a group of travellers came through here, on their way to the dark lands of Morytania. They said they were from the College of Bards!",
  "College of Bards?",
  "Yes! It's found in the floating city of Tempestus! Members of the College are some of the only people allowed to travel to and from Varlamore.",
  "They stayed the night in the Blue Moon Inn and spent hours telling us all about their homeland. I've been dying to visit ever since!",
  "Sorry, but I need to head off.", "Fair enough.",
  "I'm not sure. Doesn't really sound like my kind of thing.", "Well... suit yourself, I guess.",
  "Hello again! So what do you think? Reckon you'll be one of the first to head over to Varlamore?",
  "Get out there and point out the four bandits. They're in disguise, so be sure to keep a close eye out for any guard who looks or acts differently to the others.",
  "Remember, if they intend to attack the delegation, they'll either be here in the square or on the eastern road between the square and the bank.",
  "Alright, I'll be back soon.",
  "Are you sure? I definitely recognise at least one of them as one of my guards. Maybe you should try again.",
];
/**
 * The chat animation (if_setanim) sent with each line, read from the recordings and kept apart from the plugin's own data, so that a
 * wrong number there fails here: fd0123f7 t62-833, and 7c77a94f t8144 for Noah's line after a failed tail. The words are our transcript's.
 */
const RECORDED = {
  player: [
    [575, "What are you talking about?"],
    [575, "Delegation?"],
    [567, "Well I'm actually something of an adventurer myself."],
    [554, "When will this delegation arrive?"],
    [575, "Hmm... Now where might you be going with that...?"],
    [575, "What are you up to in there...?"],
    [576, "This doesn't sound good. I'd better let that sergeant know."],
    [588, "Wait! I have some information that you need to hear."],
    [590, "There are some bandits disguising themselves as guards! I think they're planning to attack the delegation from Varlamore!"],
    [590, "It's true! One of them infiltrated your guards and stole some uniforms. He came right through here earlier with them."],
    [554, "So what do we do? Should we warn the delegation?"],
    [588, "Four in total."],
    [588, "Alright, I'll get to it."],
    [588, "Alright, I've pointed out all the bandits."],
    [554, "So what happens now?"],
    [567, "Of course! Where do you need me?"],
    [567, "Hello there. I'm [player name]."],
    [567, "That's right."],
    [589, "Yes, we have chickens. The farms around here have loads."],
    [575, "I can't tell if you're joking or not..."],
    [555, "Not every day the heir to a far-off land comes and interrogates one of your prisoners?"],
  ],
  "Noah": [
    [575, "So they're from the west?"],
    [576, "See! It's not just me who doesn't know what's happening."],
    [576, "Why would I be excited about a place I never even knew existed?"],
    [576, "Adventure? Sounds dangerous. I'll be staying right here, thank you very much!"],
    [575, "Hang on... what's going on over there?"],
    [575, "Teokan? What's a Teokan?"],
    [575, "Huh..."],
    [575, "That's an unusually big bag he's carrying."],
    [576, "That was quite a large bag that guard was carrying. I wonder where he's taking it..."],
  ],
  "Alina": [
    [569, "Yes! They call it Varlamore, the Shining Kingdom! It's meant to be one of the most beautiful places in the world!"],
    [567, "Oh, hello! Are you here to see the delegation?"],
    [569, "The delegation from Varlamore, of course! After all these years, they're finally opening up the kingdom for travel and trade! Isn't it exciting?"],
    [569, "A whole land locked off for hundreds of years! Do you not want to be one of the first outsiders to step foot there? Think of the adventure!"],
    [567, "Bah! Boring! What about you, stranger?"],
    [568, "That's the spirit! I bet you'll want to be one of the first to head over to Varlamore!"],
    [567, "Well it should be any time now!"],
    [567, "Wait! That's them! They're here!"],
    [569, "There they are: The children of the sun! That's Itzla Arkan, heir to the throne of Varlamore! And there's Servius, the Teokan of Ralos!"],
    [568, "It means High Priest. He's the religious leader in Varlamore."],
  ],
  "Sergeant Tobyn": [
    [575, "What are you doing with that bag?"],
    [588, "Well hurry back. We need everyone at their posts."],
    [588, "Move along, citizen."],
    [554, "What is it?"],
    [575, "Surely you can't be serious?"],
    [578, "The one with the large bag? I thought I didn't recognise him, but then it's so hard to keep up. We get through guards so quickly around here for some reason..."],
    [556, "And risk a panic? No. Better we deal with this now while they're safe in the palace. Do you know how many bandits there are?"],
    [591, "Right, we can work with that. You get out there and point them out. With them being disguised, you'll need to keep a close eye out for any guard who looks or acts differently to the others."],
    [590, "Don't go too far. If the bandits intend to attack the delegation, they'll either be here in the square or on the eastern road between the square and the bank."],
    [589, "Return to me once you've found all four and we'll take them all at the same time."],
    [588, "Good work. I'll signal my guards to bring them in..."],
    [589, "That could have ended up quite nasty if not for you. Once again, good work."],
    [589, "The bandits will be interrogated. If all goes well, we'll get some useful information out of them."],
    [577, "Speaking of which... given it was you who found them in the first place, you might be able to offer some support. Would you be willing to help?"],
    [589, "Come with me. We'll use the cell on the palace roof for the interrogations. It's nice and out of the way."],
    [572, "Prince Itzla! I... I'm sorry, but I wasn't expecting you here."],
    [571, "Well no, it's just..."],
    [575, "Not at all, but..."],
    [575, "You're sure he told you everything?"],
    [575, "Well, that was interesting..."],
    [577, "Oddly enough, no. This will be an interesting report to write. And on that note, I'd best get to it. All the best, adventurer. Thank you for your help."],
  ],
  "Guard": [
    [593, "Oh... Er... Just delivering some supplies to the guards at the gates."],
    [615, "I'm here aren't I? If you're not happy, maybe you should have been the one to steal the uniforms!"],
    [588, "Mostly."],
    [614, "I grabbed what I could!"],
    [588, "Good luck. You're going to need it."],
  ],
  "Bandit": [
    [588, "You're late."],
    [615, "Enough! We don't have much time. Do you have everything?"],
    [614, "Mostly?"],
    [590, "We're just going to have to make do. The delegation is already in the palace. We need to be ready to strike as they leave."],
    [589, "Indeed. You all know the target. Get changed quick and be ready to take your positions."],
    [589, "You lot panic too much. It's going to be fine. Now, let's get going."],
    [614, "I'm not telling you anything."],
    [575, "You're asking me how you should interrogate me?"],
    [575, "If I want?"],
    [575, "Chicken?"],
    [614, "I know what a chicken is!"],
    [615, "I don't know what game you're playing, but it won't work on me!"],
    [596, "You're going to cook me?"],
    [596, "Alright, enough! I'll tell you what you want!"],
    [598, "I don't know their name. They just paid us to attack the delegation. They didn't look to be from around here. I reckon it was one of your lot!"],
    [596, "They didn't say, but that priest... he was the target!"],
    [596, "That's all I know!"],
  ],
  "Prince Itzla Arkan": [
    [567, "Ah, nilsal, sergeant."],
    [570, "Well all that politics downstairs was getting a bit dry, but then I heard there'd been a bit of a commotion. I thought I'd come see what the fuss was all about. You don't mind, do you?"],
    [567, "Wonderful! And you! Who are you?"],
    [568, "[player name]? Kuaini! Pleased to meet you. Crown Prince Itzla Arkan, heir to the Sun Throne, at your service."],
    [568, "Tell me, [player name], are you the one who caught these would-be assassins?"],
    [568, "Well then, why don't you and I ask this one a few little questions. You don't mind, do you, sergeant?"],
    [567, "Excellent! Let's get started then."],
    [568, "Nilsal to you, iknami. I hear you managed to get yourself into a spot of bother."],
    [568, "Ah, tetamo! Such a shame. No matter though! We'll have you talking in no time."],
    [570, "Now, you'll need to forgive me, but I'm a bit new around here, so your customs are not familiar to me. Tell me, iknami, what's the preferred method of interrogation in these parts?"],
    [569, "Well it just seemed polite to ask. We have all sorts of fun methods back home in Varlamore. We could give one or two of them a go if you want?"],
    [567, "Absolutely! Now, what are your thoughts on chicken?"],
    [568, "Oh, [player name], do you not have chickens here? Sorry, again, all this is quite new to me."],
    [578, "Well then, why the confusion? Have you never seen one before? Oh you poor sheltered thing. Did your parents never show you the wonders of the countryside?"],
    [567, "Well why didn't you say so?"],
    [570, "No game at all, iknami. The reason I ask is because one of our preferred methods in Varlamore involves just a small amount of fire, and you'd never believe it, but the smell of human flesh once it gets going..."],
    [569, "Cook? No, not at all! That would imply I'm going to eat you, and I'm not a barbarian! Though, it would be interesting to know if it tastes like chicken as well..."],
    [567, "Kuaini!"],
    [588, "So who are you working for?"],
    [588, "Why did they want you to attack the delegation?"],
    [589, "So a Varlamorian paid you to assassinate the Teokan? You're not giving me much to go on."],
    [588, "Hmm..."],
    [567, "Well I think we're done here. Come, [player name]."],
    [567, "I think we got what we needed there."],
    [570, "Oh yes. The fear of being cooked will do that to a person. All total rubbish of course! Imagine burning someone alive! We're much more civilised over in Varlamore."],
    [589, "We just cut out their heart while it's still beating instead."],
    [570, "Anyway, sounds like there'll be some work to do when we get back home. An assassination attempt on the Teokan of Ralos... Concerning stuff. First up though, I'd better get back to the politics!"],
    [570, "[player name], once we've got these papers signed, you lot will be free to travel to Varlamore for the first time! No more needing explicit permission. You can come and go as you please!"],
    [570, "Now, it's entirely up to you of course, but given we have you to thank for stopping this plot, I'd be very keen if you'd join me in Varlamore to continue the investigation."],
    [569, "No need to decide now, but if you do wish to accept my offer, just speak to Regulus Cento outside the eastern gates of this city."],
    [568, "Now, they'll be missing me downstairs. Timoiva, and may the sun light your way!"],
  ],
};
/** What an unrecorded line has instead of the default: another quest's recordings share its words. */
const SHARED_HEADS = { "Alright, I'll be back soon.": 567 };
let core, N;

before(async () => {
  h.key = "children_of_the_sun";
  await h.setup([SQUARE, ROOF, HOUSE], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const own = (f, id) => [...core.World.getNpcs()].find((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player && npc.getId() === id);

function actor(t, stage, at, attributes = {}, name = null) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "children-of-the-sun:schema": 2, ...attributes } });
  if (name) f.player.setUsername(name);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Reads the open talk and its scenes to the end, or to a menu without a pick; every spoken line as [head, speaker, transcript text]. */
async function read(f, picks = [], until = null) {
  const lines = [];
  for (let idle = 0, i = 0; i < 400 && idle < 25; i++) {
    const line = h.shown(f);
    if (!line || line.text === "") { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (!["StatementDialogue", "ActionDialogue"].includes(line.who)) {
      const who = line.who === "PLAYER" ? "player" : line.who;
      lines.push([f.heads[who === "player" ? PLAYER_HEAD : NPC_HEAD], who, line.text.replaceAll(f.player.getUsername(), "[player name]")]);
    }
    if (line.text === until) break;
    await h.continueLine(f);
  }
  return lines;
}

/** The test's own names leave Itzla's greeting on two rows, as in 7c77a94f. */
const recordedHead = (who, text) => RECORDED[who]?.find(([, line]) => line === text)?.[0];

function check(lines, name) {
  assert.ok(lines.length, name);
  for (const [head, who, text] of lines) {
    const recorded = recordedHead(who, text);
    if (recorded === undefined) {
      assert.ok(UNRECORDED.includes(text), `${name}: no recording shows ${who}: ${text}`);
      assert.equal(head, SHARED_HEADS[text] ?? DEFAULT_HEAD, `${name}, ${who}: ${text}`);
    } else assert.equal(head, recorded, `${name}, ${who}: ${text}`);
  }
  return lines.map(([, who, text]) => `${who}|${text}`);
}

async function talk(t, name, stage, at, id, { picks = [], attributes = {} } = {}) {
  const f = actor(t, stage, at, attributes);
  await h.talk(f, own(f, id));
  return check(await read(f, picks), name);
}

/** Every talk of the quest, from its first line to its last. */
async function wholeQuest(t) {
  const heard = [];
  heard.push(...await talk(t, "the start and the delegation", 0, SQUARE, N.ALINA, { picks: ["Yes.", "When will this delegation arrive?"] }));
  heard.push(...await talk(t, "after a failed tail", 6, SQUARE, N.NOAH, { attributes: { [FAILED]: 1 } }));
  heard.push(...await talk(t, "Tobyn during the tail", 6, POST, N.SERGEANT_TOBYN));
  const house = actor(t, 8, HOUSE);
  await h.dispatch(house, { type: "object_option", id: HOUSE_DOOR, x: HOUSE[0], y: HOUSE[1], clickType: 1 });
  heard.push(...check(await read(house), "the eavesdrop"));
  heard.push(...await talk(t, "the report", 10, POST, N.SERGEANT_TOBYN));
  heard.push(...await talk(t, "the arrest, the roof and the cell", 12, POST, N.SERGEANT_TOBYN, { attributes: { [GUARDS]: 0b1111 } }));
  return heard;
}

test("every line from the start to the reward, and every recorded line is sent", async (t) => {
  const heard = new Set(await wholeQuest(t));
  const recorded = Object.entries(RECORDED).flatMap(([who, lines]) => lines.map(([, text]) => `${who}|${text}`));
  assert.equal(recorded.length, 114);
  assert.deepEqual(recorded.filter((line) => !heard.has(line)), []);
});

test("the talks a player can have again carry the same heads, and the unrecorded lines the default", async (t) => {
  const heard = [];
  heard.push(...await talk(t, "No.", 0, SQUARE, N.NOAH, { picks: ["No."] }));
  heard.push(...await talk(t, "asked again", 0, SQUARE, N.ALINA, { attributes: { [MET]: true }, picks: ["No."] }));
  heard.push(...await talk(t, "about Varlamore", 2, SQUARE, N.ALINA, {
    picks: ["What can you tell me about Varlamore?", "How come you know so much about Varlamore?", "Sorry, but I need to head off."],
  }));
  heard.push(...await talk(t, "Tobyn's reminder", 12, POST, N.SERGEANT_TOBYN));
  heard.push(...await talk(t, "a wrong guard", 12, POST, N.SERGEANT_TOBYN, { attributes: { [GUARDS]: 0b10111 } }));
  heard.push(...await talk(t, "after the arrest", 14, POST, N.SERGEANT_TOBYN));
  heard.push(...await talk(t, "after the cell", 20, ROOF, N.PRINCE_ITZLA_ARKAN));
  heard.push(...await talk(t, "after Itzla", 22, ROOF, N.SERGEANT_TOBYN));
  const said = new Set(heard.map((line) => line.slice(line.indexOf("|") + 1)));
  assert.deepEqual(UNRECORDED.filter((text) => !said.has(text)), []);
});

test("Itzla's greeting has the two-row head for a short name (7c77a94f t8745)", async (t) => {
  const greeting = "[player name]? Kuaini! Pleased to meet you. Crown Prince Itzla Arkan, heir to the Sun Throne, at your service.";
  for (const [name, head] of [["ada", 568], ["wwwwwwwwwwww", 569]]) {
    const f = actor(t, 16, ROOF, {}, name);
    await h.talk(f, own(f, N.PRINCE_ITZLA_ARKAN));
    const lines = await read(f, [], greeting.replace("[player name]", name));
    assert.deepEqual(lines.at(-1), [head, "Prince Itzla Arkan", greeting]);
  }
});

test("a line this page shares with others keeps its head there", (t) => {
  const { player } = actor(t, 2, SQUARE);
  const head = (page) => {
    const step = { player: "What are you talking about?" };
    const request = { player, startedOn: player.getLocation().clone(), npcId: N.ALINA, step, text: step.player, pages: [{ page }], playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.equal(head("Children of the Sun"), 575);
  assert.equal(head("Another page"), 554);
});
