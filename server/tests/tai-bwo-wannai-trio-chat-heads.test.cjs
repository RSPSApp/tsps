// Run after `yarn build`: node --test tests/tai-bwo-wannai-trio-chat-heads.test.cjs
// Tai Bwo Wannai Trio's chat heads, as its public recordings show them (docs/quests/tai-bwo-wannai-trio/README.md). The
// quest's talks are driven with real packets, and each line the client is sent is checked against the recorded head.
// Every recorded line must be heard; a line no recording has is left alone.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
h.key = "tai_bwo_wannai_trio";

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const SCROLL = 153;
const TIMFRAKU = 4698, TIADECHE = 4699, TINSAY = 4701, TAMAYU = 4703, LUBUFU = 4707;
const NAMES = { [TIMFRAKU]: "Timfraku", [TIADECHE]: "Tiadeche", [TINSAY]: "Tinsay", [TAMAYU]: "Tamayu", [LUBUFU]: "Lubufu" };
const AT = {
  [TIMFRAKU]: [2782, 3088, 1], [TIADECHE]: [2911, 3117, 0], [TINSAY]: [2767, 2971, 0], [TAMAYU]: [2842, 3044, 0], [LUBUFU]: [2773, 3171, 0],
};
const K = (name, value) => ({ [`quest.tai_bwo_wannai_trio.${name}`]: value });
const [KARAMBWANJI, VESSEL_BAITED, MANUAL, RUM, SANDWICH, BONES, POTION, SPEAR, CORPSE] = [3150, 3159, 3161, 3164, 3168, 3130, 3032, 3171, 3166];

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // its save is shared with the files run beside this
  await h.setup([[2782, 3089], [2773, 3170], [2912, 3118], [2841, 3044], [2766, 2971], [2520, 4568]]);
});
after(() => h.teardown());

/** One talk of `row`: every spoken line as [head, player or npc, words]. */
async function hear(t, { npc: id, luck = null, use, items = [], picks = [], stage = 3, attributes = {} }) {
  const f = h.actor(t, { done: ["jungle_potion"], at: AT[id], stage, items: use ? [use, ...items] : items, attributes });
  if (luck !== null) t.mock.method(Math, "random", () => luck);
  const heads = {}, sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  const npc = h.spawn(f, id, [AT[id][0] + 1, AT[id][1], AT[id][2]]);
  if (use) {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === use);
    await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: use, slot, widgetId: 149 << 16 });
  } else await h.talk(f, npc);
  const lines = [], queue = [...picks];
  for (let i = 0, idle = 0; i < 300 && idle < 40; i++) {
    const shown = h.shown(f);
    if (!shown) {
      idle++;
      if (f.player.getInterfaceId() === SCROLL) await f.connection.dispatch([{ type: "interface_close" }]);
      h.tick(f);
      continue;
    }
    idle = 0;
    if (shown.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (!/Statement/.test(shown.who)) {
      const player = shown.who === "PLAYER";
      lines.push([heads[player ? PLAYER_HEAD : NPC_HEAD], player ? "player" : "npc", shown.text.replace(/<\/?col[^>]*>/g, "")]);
    }
    await h.continueLine(f);
  }
  assert.deepEqual(queue, [], "every pick was offered");
  return lines;
}

const NEWS = ["I am a roving adventurer.", "Trufitus sent me.", "Your gratitude is all I deserve.", "Yes."];
const ABOUT_HIM = ["Talk about him...", "What do you do?"];
const CATCH = "What do you use to catch Karambwan?";
const TALKS = {
  "the start": { npc: TIMFRAKU, stage: 0, picks: NEWS },
  "the start, another title and answer": { npc: TIMFRAKU, stage: 0, picks: ["I am a wandering wayfarer.", "Trufitus sent me.", "So far??", "Yes."] },
  "the reward": { npc: TIMFRAKU, stage: 4, picks: ["Oh it was nothing really."] },
  "the reward, for a wayfarer": { npc: TIMFRAKU, stage: 4, attributes: K("title", 2), picks: ["Oh it was nothing really."] },
  "Lubufu first": { npc: LUBUFU, picks: ["Who are you?"] },
  "Lubufu, not going anywhere": { npc: LUBUFU, picks: ["I wasn't going anywhere..."] },
  "Lubufu's bait": { npc: LUBUFU, attributes: K("lubufu", 1), picks: [...ABOUT_HIM, "What do you do with your Karambwan?", ...ABOUT_HIM, "I could help collect the bait.", "You sound like you could do with the help."] },
  "the Karambwanji": { npc: LUBUFU, items: Array(20).fill(KARAMBWANJI), attributes: K("lubufu", 5) },
  "Lubufu's age": { npc: LUBUFU, attributes: K("lubufu", 1), picks: ["Talk about him...", "How old are you?"] },
  "a Karambwan, after the bait": { npc: LUBUFU, attributes: K("lubufu", 25), picks: ["What is a Karambwan?"] },
  "his Karambwan, after the bait": { npc: LUBUFU, attributes: K("lubufu", 25), picks: ["What do you do with your Karambwan?"] },
  "the apprentice": { npc: LUBUFU, attributes: K("lubufu", 27), picks: [CATCH, "Yes!"] },
  "a lost vessel": { npc: LUBUFU, attributes: K("lubufu", 31), picks: ["Actually, I've lost my Karambwan vessel.", "... a shark ate it!"] },
  "a vessel afloat": { npc: LUBUFU, attributes: K("lubufu", 31), picks: ["Actually, I've lost my Karambwan vessel.", "... it floated away!"] },
  "Tiadeche first": { npc: TIADECHE },
  "his vessel": { npc: TIADECHE, use: VESSEL_BAITED, attributes: K("tiadeche", 2), picks: ["Yes"] },
  "Tiadeche again": { npc: TIADECHE, attributes: K("tiadeche", 3) },
  "the manual": { npc: TIADECHE, items: [MANUAL], attributes: { ...K("tiadeche", 5), ...K("karambwan", 1) } },
  "Tinsay first": { npc: TINSAY },
  "the rum": { npc: TINSAY, items: [RUM], attributes: K("tinsay", 2), picks: ["Yes."] },
  "the sandwich": { npc: TINSAY, items: [SANDWICH], attributes: K("tinsay", 4), picks: ["Yes."] },
  "the bones": { npc: TINSAY, items: [BONES], attributes: K("tinsay", 6), picks: ["Yes."] },
  "the vessel studied": { npc: TINSAY, use: VESSEL_BAITED, attributes: { ...K("tinsay", 7), ...K("tiadeche", 4) } },
  "Tamayu first": { npc: TAMAYU },
  "the hunt": { npc: TAMAYU, luck: 0.9, attributes: K("tamayu", 2), picks: ["When will you succeed?", "Yes"] },
  "the hunt, his other word": { npc: TAMAYU, luck: 0, attributes: K("tamayu", 2), picks: ["When will you succeed?", "Yes"] },
  "the potion": { npc: TAMAYU, use: POTION, attributes: K("tamayu", 3) },
  "the spear": { npc: TAMAYU, use: SPEAR, attributes: K("tamayu", 3) },
  "the next hunt": { npc: TAMAYU, attributes: { ...K("tamayu", 3), ...K("agility", 4), ...K("spear", 7) }, picks: ["Take me on your next hunt for the Shaikahan."] },
  "his win": { npc: TAMAYU, attributes: K("tamayu", 4) },
  "the monkey": { npc: TAMAYU, use: CORPSE, attributes: K("tamayu", 4) },
  "Tiadeche home": { npc: TIADECHE, stage: 6, attributes: K("tiadeche", 6) },
  "Tinsay home": { npc: TINSAY, stage: 6, attributes: K("tinsay", 7) },
  "Tiadeche, no vessel taken yet": { npc: TIADECHE, attributes: { ...K("tiadeche", 4), ...K("karambwan", 1) } },
  "Tamayu's stall": { npc: TAMAYU, stage: 6, attributes: K("tamayu", 5), picks: ["No."] },
  "Tamayu home": { npc: TAMAYU, stage: 6, attributes: K("tamayu", 4) },
};

/**
 * The recorded head of each line, by whom the player talks to, who speaks and the animation, written here apart from the
 * plugin's own table: a line changed, swapped, added or left out there fails.
 */
const RECORDED = {
  Timfraku: {
    npc: {
      554: [
        "Trufitus Shakaya? What news does he send?",
      ],
      555: [
        "It was? Very well. I still would that you accept my reward.",
      ],
      568: [
        "I cannot thank you enough for what you have done so far.",
      ],
      571: [
        "Bwana, do you speak the truth?",
        "Then it must be true.",
      ],
      588: [
        "No, Bwana, you deserve much more.",
        "I now ask you to do one last thing for our village.",
        "We shall see, Bwana.",
        "My sons have returned to the village!",
        "Adventurer, please accept my eternal gratitude!",
        "Wayfarer, please accept my eternal gratitude!",
      ],
      589: [
        "Well then adventurer, you would do better to rove elsewhere.",
        "Thank you very much. I shall reward you greatly if you succeed.",
        "You should go and see my sons in the village. I think they have something for you.",
        "Well then wayfarer, you would do better to wander elsewhere.",
      ],
      590: [
        "I ask you to deliver the good news to my three sons Tamayu, Tinsay & Tiadeche, and then return them to the village.",
      ],
      615: [
        "I am the Chief of Tai Bwo Wannai Village! Who dares set foot in my hut?",
      ],
    },
    player: {
      567: [
        "Your gratitude is all I deserve.",
      ],
      588: [
        "I am a roving adventurer.",
        "Trufitus sent me.",
        "And what is that?",
        "Ok, I'll do it.",
        "If I succeed? How hard can it be?",
        "Oh it was nothing really.",
        "Of course.",
        "I am a wandering wayfarer.",
        "So far??",
      ],
      589: [
        "Trufitus has communed with the gods. Your village was never cursed and your people are free to return.",
        "Yes, I helped Trufitus gather ingredients for a commune potion.",
      ],
    },
  },
  Lubufu: {
    npc: {
      554: [
        "Have you retrieved the Karambwanji yet?",
        "How would you feel about becoming my apprentice?",
        "How fares my apprentice?",
      ],
      568: [
        "Thank you! This should tide me over for the next month.",
      ],
      588: [
        "My, you're keen aren't you?",
        "Feel free to practise on my fishing spot.",
        "In the meantime, you can practise with this.",
      ],
      589: [
        "I am Lubufu - the only fisherman who knows the secret of the Karambwan!",
        "I eat what I need and sell the rest to the Shrimp and Parrot restaurant.",
        "Well perhaps you're right. It's nigh time I could do with some help after all.",
        "I have a fair amount of bait left over since last time I collected some, but I will be needing more shortly.",
        "Karambwanji congregate in coastal shoals near the Holy Lake. You will find it easiest to fish for them there.",
        "Just to the south of Tai Bwo Wannai Village. I'm sure you've met the locals already.",
        "Any small net will do. Return here as soon as you have caught 20 Karambwanji.",
        "Well ... since you ask, a specially constructed octopus pot. But don't tell anybody - that's part of the secret!",
        "As much as I need to protect the secret, I should not carry it to the grave.",
        "You seem a trustworthy type of person. Do you want to train as my apprentice?",
        "I'm glad to hear it. I'm sure the secrets of the Karambwan will be safe with you.",
        "A species of octopus native to the island which I and I alone know how to catch.",
        "Before you ask, the Shrimp and Parrot is just north of here, in Brimhaven.",
      ],
      590: [
        "Nowadays I mostly fish for Karambwan and collect their bait. Collecting the bait has become increasingly tiresome, what with my age and health.",
        "You must therefore understand that what I am about to tell you is given in complete trust, and that you are to tell nobody else.",
        "In our language, Karambwan literally means 'Friend of Karamja.' As a friend of mine I will now show you how to fish for them.",
        "There are two aspects to fishing for Karambwan. Firstly, you must have the correct bait. Secondly, you must have the correct equipment.",
        "It is futile to attempt to catch Karambwan with something as basic as a net. They are too strong and vicious to be caught in such a fashion.",
        "I have spent many years designing a specially shaped vessel, into which Karambwan may pass but from which they may not return.",
        "If this vessel is loaded with Karambwanji, and then repeatedly lowered into a Karambwan shoal, then you should shortly find a Karambwan octopus trapped inside.",
      ],
      591: [
        "Patience. I have kept the nature of the Karambwan a closely guarded secret. There is nobody alive who knows more about them than I do. Furthermore, there is nobody alive who even knows how they feed.",
        "Very well. The Karambwan are a form of octopus native to our island of Karamja. They feed solely on Karambwanji, a brightly coloured fish which also inhabits the coastal waters surrounding the island.",
        "You already know of the Karambwanji, which shoal in the Holy Lake to the south. As I have explained, the Karambwan feed only on the Karambwanji, which are therefore the perfect bait.",
        "I will now give you a Karambwan fishing vessel with which you can practise. Make sure you do not lose it. Under no circumstance may you give or show this to anybody. Do you understand?",
        "An order of magnitude older than you! What an impudent question! Collecting bait has become hard enough at this age as it is without having to endure the chiding of you young people!",
      ],
      592: [
        "You should really ought to know that by now.",
      ],
      614: [
        "Watch where you're going, young whippersnapper!",
        "What a foolish question! Now leave!",
        "You again! I thought I told you to go away!",
        "So I see. What would a fool like you want with me?",
        "And why would you help me?",
        "You did what!? I hope nobody else has seen it...",
        "Don't mention it. I mean that.",
        "Well then go away from here!",
      ],
      615: [
        "You don't know anything do you? Just north of here, in Brimhaven!",
        "Well you'd better hope for your sake that this shark is never caught!",
        "Well you'd better hope for your sake that it never floats back!",
      ],
    },
    player: {
      554: [
        "Who are you?",
        "What's a Karambwan?",
        "What do you do?",
        "What do you do with your Karambwan?",
        "Where is the Shrimp and Parrot?",
        "Where is the Holy Lake?",
        "And what do I use to fish for the bait?",
        "What do you use to catch Karambwan?",
        "That's a slight change in attitude...",
        "But what kind of equipment do you use?",
        "How old are you?",
        "What is a Karambwan?",
      ],
      588: [
        "You did. I came back.",
        "I could help collect the bait.",
        "You sound like you could do with the help.",
        "I understand.",
        "Yes, I have some here.",
        "Yes!",
        "Yes, I understand.",
        "Don't worry - nobody will find it...",
        "... a shark ate it!",
        "Thank you so much.",
        "I wasn't going anywhere...",
        "... it floated away!",
      ],
      589: [
        "Ok. Where can I find the bait? I don't even know what it is!",
      ],
      592: [
        "Actually, I've lost my Karambwan vessel.",
      ],
    },
  },
  Tiadeche: {
    player: {
      554: [
        "Are you Tiadeche?",
        "Can we return to the village now?",
        "And that is?",
        "Can I have the vessel back then?",
        "Will you return to the village now?",
      ],
      555: [
        "Speaking of your father, can we make way to the village? He awaits your return.",
      ],
      562: [
        "...",
      ],
      567: [
        "Your father would be proud.",
      ],
      588: [
        "Your father requests that you return to the village.",
        "Yes, I have.",
        "Yes. He gave me this.",
        "I am glad to hear this. Let us go.",
        "So I see.",
        "Thanks.",
        "No, not yet.",
      ],
      589: [
        "Tiadeche, I bring good news. Trufitus has communed with the gods - your village is once again safe.",
        "Tiadeche, instead of using your net, try using this vessel.",
        "It has been specially constructed to catch Karambwan. Once they enter it, they cannot return..",
        "Also, it has been loaded with Karambwanji. The Karambwan will not be able to resist this bait.",
      ],
      592: [
        "I ... never mind.",
      ],
    },
    npc: {
      554: [
        "What is it?",
        "Have you taken the Karambwan vessel to Tinsay?",
      ],
      567: [
        "Bwana! I cannot believe my eyes!",
      ],
      568: [
        "I, Tiadeche, who would never amount to anything, have managed to trap a Karambwan!",
        "Let me offer to you my first catch as a sign of gratitude.",
        "Thank you so much. You cannot understand what all of this means to me and our people.",
      ],
      588: [
        "I am.",
        "I will return only when I have caught a Karambwan.",
        "As you say, Bwana.",
        "Before I return, I must ask you to do one thing.",
        "Did you ask for crafting instructions as I said?",
        "Yes. I will do as I promised.",
        "Please hurry! Time is of the essence!",
      ],
      589: [
        "Not yet. I will stay here a while to catch more Karambwan.",
        "I will meet you in the village once you have helped my brothers and spoken to my father.",
        "Hello, Bwana! We three have finally returned to the village!",
      ],
      590: [
        "Take a Karambwan vessel to my brother Tinsay. He is the academic amongst us. Tell him I have asked him to study it so that we may craft more of its type.",
        "I wish to reward you for helping me. Thanks to you, Lubufu's Karambwan monopoly is over. If you ever need some, come to me, not the store in Brimhaven.",
      ],
      593: [
        "I need this to practice with. Why don't you craft another one?",
      ],
      614: [
        "Hmph ... my father would not care.",
      ],
      616: [
        "I cannot return just yet. We witness the change of a turning tide. The secrets of the Karambwan are to be unlocked!",
      ],
    },
  },
  Tinsay: {
    npc: {
      554: [
        "Have you found my banana in Karamjan rum yet?",
      ],
      555: [
        "Have you found my seaweed in monkey skin sandwich yet?",
        "Have you found my burnt Jogre bones marinated in Karambwanji yet?",
      ],
      567: [
        "Good idea! Yes!",
        "Yes ... that's it! Hits just the spot!",
        "Aha! A seaweed in monkey skin sandwich!",
        "Finally! A near lifetime of craving satisfied!",
        "Perfectly able, my friend, thanks to your ministrations!",
      ],
      568: [
        "Yes ... perfect! You really do not understand how necessary that was.",
      ],
      588: [
        "Just near my father's hut.",
        "Yes...",
        "No...",
        "Hmm ... I think I need banana in Karamjan rum.",
        "But of course! Bwahaha!",
        "Not yet. I need one more thing...",
        "I'm thinking...",
        "Seaweed ... Yes - a seaweed sandwich will do the trick.",
        "Yes. Essential.",
        "...",
        "No!",
        "I'm not coming.",
        "I need one more thing... I need ... Jogre bones ...",
        "Yes ... burnt Jogre bones.",
        "Marinated in Karambwanji!",
        "Mmm ... Yes ... That will be good ...",
        "It's complicated - we don't really talk about it.",
        "Very well - hand it over.",
        "I hope that's what he wanted.",
      ],
      589: [
        "I will return only once I have repaired the tribal statue. Bones!!",
        "Indeed. Burnt Jogre bones marinated in... Marinated in...",
        "No! Burnt Jogre bones marinated in Karambwanji are in fact essential in the trade of tribal statue repair!",
        "Probably best you don't go cooking any more Karambwanji from now on, they can be a bit volatile!",
        "Very well. I will meet you in the village once you have helped my brothers and spoken to my father.",
      ],
      590: [
        "Indeed. I have determined precisely how to cook them for so that they become edible. I finally got around to repairing that statue too!",
      ],
      592: [
        "I know.",
        "I did!",
        "Erm...",
        "Must I ... ?",
        "He will not be pleased with me...",
        "Oh, and before you go... Jogre bones!",
      ],
      593: [
        "I'm ... er ... collecting materials to repair the statue with.",
      ],
      594: [
        "... but as a cook, you clearly have much to learn! Now, I have been attempting to cook the Karambwan. As we all know, they are poisonous if not cooked properly.",
      ],
      605: [
        "Braaar! Tinsay's the name!",
        "Braaar! Your meals are truly excellent, Bwana...",
      ],
    },
    player: {
      554: [
        "Where is the tribal statue?",
        "So what are you doing here?",
        "And you don't see anything wrong with that?",
        "Can we return to the village now?",
        "What is it?",
        "Is this really necessary?",
        "Why?",
        "Jogre bones? Why do you keep-",
        "Will you return to the village now?",
      ],
      555: [
        "I see. And you're going to use this to repair the statue?",
      ],
      562: [
        "I'm glad to hear it.",
      ],
      571: [
        "... burnt Jogre bones?? How am I-",
      ],
      575: [
        "Okay...",
      ],
      588: [
        "Your father requests that you return to the village.",
        "And I suppose you want me to fetch them for you?",
        "Right ... what do you need?",
        "... I'll be back later.",
        "Yes, I have it right here.",
        "I'll be back later.",
        "Can we go now?",
        "...",
        "Say something!",
        "Marinated???",
        "You're just going to eat it, aren't you?",
        "I'll be back ... eventually.",
        "I assume you're now able to repair the statue...",
        "Yes. It's how I, or rather Tamayu, killed the Shaikahan.",
      ],
      589: [
        "Tinsay, I bring good news. Trufitus has communed with the gods - your village is once again safe.",
        "Your brother Tiadeche has sent me. He asks you to study this vessel and produce crafting instructions.",
      ],
      593: [
        "You mean you were just sitting here waiting for people to bring you things you need?",
      ],
      611: [
        "Does that mean you're not coming or not saying anything?",
      ],
      614: [
        "But that's in the village!",
        "I insist - and so does your father.",
      ],
      615: [
        "What? I thought you needed that for tribal statue repair!",
      ],
    },
  },
  Tamayu: {
    player: {
      554: [
        "When will you succeed?",
      ],
      555: [
        "Worry not - I am your witness. Shall we return to the village now?",
      ],
      588: [
        "Your father requests that you return to the village.",
        "You could slay it after we return to the village.",
        "Lead the way.",
        "Tamayu, try using this weapon.",
        "Take me on your next hunt for the Shaikahan.",
        "I no longer feel a stranger here.",
        "Thanks.",
        "Hello, Tamayu, first son of Timfraku.",
        "I'm just passing through.",
        "No.",
      ],
      589: [
        "Tamayu, I bring good news. Trufitus has communed with the gods - your village is once again safe.",
        "I've noticed you commenting on the Shaikahan's agility. Try drinking this potion.",
      ],
      614: [
        "Tamayu, first son of Timfraku!",
      ],
    },
    npc: {
      554: [
        "Stranger, why you have returned?",
      ],
      555: [
        "Using your new found poison I have been creating spears. Would you like to buy some?",
      ],
      588: [
        "I feel agile enough to finally match the Shaikahan!",
        "Very well, but you must not interfere.",
        "Welcome back to Tai Bwo Wannai, stranger.",
        "Take care, Bwana.",
        "As you wish, stranger.",
      ],
      589: [
        "When the gods bless me with success. You may join me on my next hunt, but you may not take part.",
        "Thank you Bwana. Now I must prepare for my next hunt.",
        "I did it! I, Tamayu, first son of Timfraku, did slay the Shaikahan!",
        "The deaths of my kin have been avenged. You are my witness.",
        "Yes. Go on ahead without me. I have further matters to attend to here.",
        "I will meet you in the village once you have helped my brothers and spoken to my father.",
        "Let me guess - you want me to skin that monkey. Very well: I shall, since you have assisted me.",
        "And neither do we, thanks to you. My father has requested I give you something of value.",
        "I have not much of worth to give, apart from my fighting technique.",
      ],
      590: [
        "This is the one thing I can give. My family have honoured me with this spear. But the honour is truly yours.",
      ],
      614: [
        "Then know this, stranger.",
        "No! Your pitiful whining tires me. Now let me prepare.",
        "Shaikhan is at present far too agile for me!",
        "I cannot do enough damage with this spear...",
        "... and it seems to be healing too quickly!",
        "What do you want, stranger?",
        "I simply cannot match the Shaikahan's agility!",
      ],
      616: [
        "I vow upon the blood of my fallen kin that I shall not set foot in that godforsaken village till I have slain the Shaikahan.",
      ],
    },
  },
};
const DEFAULT_HEAD = 589;
const headOf = (partner, who, text) => Number(Object.entries(RECORDED[partner][who]).find(([, lines]) => lines.includes(text))?.[0] ?? DEFAULT_HEAD);
const heard = new Set();

for (const [name, row] of Object.entries(TALKS)) test(`heads: ${name}`, async (t) => {
  const lines = await hear(t, row), partner = NAMES[row.npc];
  assert.ok(lines.length > 0);
  for (const [head, who, text] of lines) {
    assert.equal(head, headOf(partner, who, text), `${partner}, ${who}: ${text}`);
    heard.add(`${partner}|${who}|${text}`);
  }
});

const rows = (table) => Object.entries(table).flatMap(([partner, sides]) => Object.entries(sides).flatMap(([who, heads]) =>
  Object.entries(heads).flatMap(([head, lines]) => lines.map((text) => `${partner}|${who}|${text} = ${head}`)))).sort();

test("the plugin's table is the recorded one, line for line", () => {
  let table = {};
  try { table = require("../plugins/quests/data/tai-bwo-wannai-trio-chatheads.json"); } catch { /* none: every line is missing */ }
  const flat = Object.entries(table).flatMap(([partner, sides]) => Object.entries(sides)
    .flatMap(([who, lines]) => Object.entries(lines).map(([text, head]) => `${partner}|${who}|${text} = ${head}`)));
  assert.deepEqual(flat.sort(), rows(RECORDED));
});

test("every recorded line is one these talks send", () => {
  assert.deepEqual(rows(RECORDED).map((row) => row.replace(/ = \d+$/, "")).filter((line) => !heard.has(line)), []);
});

test("only the quest's own page: another page of the same NPC, and a line no recording has, keep their head", (t) => {
  const f = h.actor(t, { done: ["jungle_potion"], at: AT[TIMFRAKU], stage: 3 });
  const said = (npcId, who, text, page, listed = ["Tai Bwo Wannai Trio"]) => {
    const event = {
      player: f.player, npcId, text, step: who === "player" ? { player: text } : { type: "line", speaker: NAMES[npcId], text },
      pages: [NAMES[npcId], ...listed].map((name) => ({ page: name, variants: [] })), playing: { page, variant: "any" },
      startedOn: { x: AT[TIMFRAKU][0], y: AT[TIMFRAKU][1], z: AT[TIMFRAKU][2] },
    };
    h.PM.createApi("TrioHeadsTest").emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  for (const id of Object.keys(NAMES).map(Number)) for (const who of ["npc", "player"]) {
    for (const [head, [text]] of Object.entries(RECORDED[NAMES[id]][who])) {
      assert.equal(said(id, who, text, "Tai Bwo Wannai Trio"), Number(head), text);
      assert.equal(said(id, who, text, NAMES[id]), said(id, who, text, NAMES[id], []), `${text}, on ${NAMES[id]}'s own page`);
    }
    assert.equal(said(id, who, "Nobody recorded this.", "Tai Bwo Wannai Trio"), undefined);
  }
});

test("after the quest he welcomes the player back by the name they gave him", async (t) => {
  for (const [title, name] of ["adventurer", "explorer", "wayfarer", "Nobody"].entries()) {
    const [[, who, words]] = await hear(t, { npc: TIMFRAKU, stage: 6, attributes: K("title", title) });
    assert.deepEqual([who, words], ["npc", `Ah, ${name}, welcome back to Tai Bwo Wannai.`]);
  }
});

test("he thanks the player by the bare name: \"Adventurer,\" and \"Wayfarer,\" as recorded", async (t) => {
  for (const [title, name] of ["Adventurer", "Explorer", "Wayfarer", "Nobody"].entries()) {
    const lines = await hear(t, { npc: TIMFRAKU, stage: 4, attributes: K("title", title) });
    assert.deepEqual(lines.map(([, , words]) => words).filter((words) => words.includes("eternal gratitude!")),
      [`${name}, please accept my eternal gratitude!`]);
  }
});

test("a started player is welcomed back by the bare name too: \"Adventurer\" and \"Wayfarer\" as recorded", async (t) => {
  for (const [title, name] of ["adventurer", "explorer", "wayfarer", "Nobody"].entries()) {
    const lines = await hear(t, { npc: TIMFRAKU, stage: 3, attributes: K("title", title) });
    assert.deepEqual(lines.map(([, , words]) => words).filter((words) => words.startsWith("Welcome back, ")), [`Welcome back, ${name}.`]);
  }
});