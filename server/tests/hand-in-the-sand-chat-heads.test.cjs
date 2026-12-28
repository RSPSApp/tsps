// Run after `yarn build`: node --test tests/hand-in-the-sand-chat-heads.test.cjs
//
// The chat heads of The Hand in the Sand as public recordings on normal worlds show them, in the order of
// 2ac658b79cca4c9da1e29898d79450c2 (docs/quests/hand-in-the-sand/README.md lists the recordings). Real packets, every plugin,
// the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { each } = require("./helpers/enlightened-journey-interrupts.cjs");
const { h, PAGE, TALKS, REGIONS, open } = require("./helpers/hand-in-the-sand-talks.cjs");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2, DEFAULT = 589;
/** Every spoken line a recording shows: its head's animation, who says it, the words. */
const RECORDED = [
  [596, "Bert", "Eeee, wha' shall I do! I'll mos' certainly lose tha job..."],
  [554, "PLAYER", "Lose your job? What's wrong, why?"],
  [597, "Bert", "I w-w-work... over yon sand pit... and weeell... I found... this... hand! T'were buried in't Sand!"],
  [572, "PLAYER", "Eww a hand, in the sand! Why haven't you told the authorities?"],
  [611, "Bert", "They's no' wha' they once was. Tha cap'ain o'the Guard spends near all o'the time drunk in yon pub."],
  [555, "PLAYER", "Oh? The Guard Captain is drunk in the pub you say? That's not good, what will you do?"],
  [554, "Bert", "Weeellll... do yer think yer could 'elp me?"],
  [605, "PLAYER", "Sure, I'll give you a hand."],
  [571, "Bert", "..... Nae, ye can 'ave the 'and as h'evidence."],
  [611, "Bert", "P'raps tha smell will get t'Guard Cap'ain's nose out o'his beer fer 2 seconds!"],
  [588, "PLAYER", "Sir? I have some more beer for you..."],
  [600, "Guard Captain", "Ahh... jus' wha' I need, now, wha' did you wanna know?"],
  [611, "PLAYER", "I've come to report that Bert, the sandman, found a hand in the sand pit."],
  [568, "Guard Captain", "Lucky for him, means he can get even more work done."],
  [571, "PLAYER", "But aren't you going to find out who it ... belonged to?"],
  [602, "Guard Captain", "Oops, No 'arm done. S'prob'ly a wizard, i's always the wizards fault, go ask them, jus' ring the bell outshide the guild and talk to the first pointy hatted ninny you shee!"],
  [588, "PLAYER", "Err... ok, I'll go ring the bell and talk to a wizard then."],
  [589, "Zavistic Rarve", "What are you doing ringing that bell?! Don't you think some of us have work to do?"],
  [589, "PLAYER", "But I was told to ring the bell if I wanted some attention."],
  [589, "Zavistic Rarve", "Well...anyway...we're very busy here, hurry up what do you want?"],
  [554, "PLAYER", "Ummm... Do you have all your wizards?"],
  [575, "Zavistic Rarve", "All my.... whatever do you mean...?"],
  [589, "PLAYER", "The Guard Captain asked me to see if you have any... missing... wizards."],
  [571, "Zavistic Rarve", "That's silly! No one would kill a wizard... would they?"],
  [592, "PLAYER", "Erm... no..."],
  [589, "PLAYER", "Well.. maybe, you see Bert found this hand and it might belong to.. a wizard!"],
  [555, "Zavistic Rarve", "Bert? Ahh yes, the sandman who seems to have been working very long hours recently. Let's see that hand..."],
  [572, "Zavistic Rarve", "Oh my! This is most definitely Clarence, my most able student! You must find out who did this!"],
  [588, "PLAYER", "Do you have any input as to the matter at hand?"],
  [590, "Zavistic Rarve", "Well.... Ask Bert about the long hours he's been working, that sounds suspicious to me. Digging things up at all hours of the day isn't natural."],
  [554, "Bert", "Wha' info ye find 'bout hand, [player name]?"],
  [589, "PLAYER", "I dug up quite a lot about the hand. Can you tell me about your job?"],
  [569, "Bert", "Sand! Lots o' sand! Me boss be Sandy o' Sandy's Sand Corp based in Brimhaven on tha isle of Karamja an' I hauls sand fr' there to yon sand pit."],
  [568, "Bert", "I's looong harrrrd hours, bu' keeps me busy, y'know what tha say! 'Idle hands'r Zamorak's tools.'"],
  [555, "PLAYER", "So you're employed by Sandy's Sand Corp in Brimhaven. Have you changed your hours recently?"],
  [590, "Bert", "Nae! See fer yersel', here's a copy o' me rota tha' be held a' head office - yer can looksee iffin ye talk t' Sandy, me boss."],
  [568, "PLAYER", "Thanks for the Rota Bert. I'll go check for the original with Sandy in Brimhaven."],
  [611, "PLAYER", "I managed to get a copy of the original rota. Your hours changed a week ago!"],
  [572, "Bert", "Nae! Nae! I din't remember tha', bu'... hmmm, aye... tha' migh' be it..."],
  [556, "PLAYER", "What? Give me a hand here, I'm having a hard time understanding how you don't remember changing hours!"],
  [590, "Bert", "I's all be tha wizard's fault! Tha magic leaks fr'm yon magic guild I tells yer! Tha's why this weirrrrd scroll appeareded a week ago!"],
  [555, "PLAYER", "A scroll appeared? Can I take a look at it while you look at the rotas?"],
  [569, "Bert", "O'course [player name], le's be 'avin'yon rota and 'ere be tha scroll, yer be takin' it back ta those inferrrnal wizards quick sharp!"],
  [589, "Zavistic Rarve", "What are you doing...Oh, it's you...sorry...didn't realise...what can I do for you?"],
  [589, "PLAYER", "I talked to Bert and found something very strange about his hours."],
  [554, "Zavistic Rarve", "Oh? Did he kill Clarence?"],
  [590, "PLAYER", "No, but he doesn't remember changing his hours, and his rota and the original that his boss Sandy had, are different!"],
  [589, "PLAYER", "... oh, and this scroll appeared when they changed - he gave it to me."],
  [573, "Zavistic Rarve", "I recognise that type of scroll! It's used in a mind altering spell of some sort. Did you speak to this... Sandy guy? Perhaps he has a hand in this."],
  [589, "PLAYER", "I took a look around his office. I don't know about a hand in it, I think he has both hands and feet in it!"],
  [591, "Zavistic Rarve", "Even more suspicious! Here, take this magical scrying orb and get some Truth Serum from Betty in Port Sarim, she owes me a favour, just tell her I sent you if she complains."],
  [589, "Zavistic Rarve", "Then you will be equipped to ask Sandy a few questions. Oh Clarence, I will find your murderer!"],
  [554, "PLAYER", "Can you help me more?"],
  [567, "Zavistic Rarve", "Bring me a vial and I'll help you a little more."],
  [567, "PLAYER", "I have a vial here for you."],
  [556, "Zavistic Rarve", "Ok, would you like me to transport you to Port Sarim? I'm sticking my neck out a bit helping you like this and can only do it once though!"],
  [567, "PLAYER", "Yes, that would be great!"],
  [567, "Zavistic Rarve", "Off you go then, break a leg!"],
  [555, "PLAYER", "I've come from Yanille, the wizard says you can make Truth Serum?"],
  [567, "Betty", "This is true deary, I'll need an empty vial."],
  [567, "PLAYER", "I have one here!"],
  [570, "Betty", "That's good, now you'll need to make a rose tinted lens. Pink dye can be made from red berries in this bottle to make redberry juice, then add white berries. Just use that on a bullseye lens."],
  [569, "Betty", "Wonderful deary. When you're ready, just stand in the open doorway and focus the light on the empty vial on my desk and I'll pour the serum into it."],
  [567, "PLAYER", "Ok, what does that do?"],
  [568, "Betty", "Why it makes the person who drinks it unable to hide in the shadow of lies. The light of truth will shine!"],
  [568, "Betty", "Ok, now the last ingredient, something personal from the person you need to tell the truth, else it won't work!"],
  [554, "PLAYER", "What about this sand straight from his pocket?"],
  [567, "Betty", "That's excellent deary!"],
  [567, "Betty", "Don't forget to dilute it in something like tea or coffee."],
  [614, "Sandy", "I don't have time to talk to you. Go away!"],
  [572, "PLAYER", "There's a herd of huge mutant herring about to drop from the sky!"],
  [571, "Sandy", "Wow! I must see this!"],
  [589, "PLAYER", "Now, I'm going to ask you some questions and I want you to answer me truthfully..."],
  [596, "Sandy", "Ok..."],
  [554, "PLAYER", "Why is Bert's rota different from the original?"],
  [596, "Sandy", "Because... I changed it."],
  [554, "PLAYER", "Why doesn't Bert remember the change in his hours?"],
  [597, "Sandy", "Because.... because.... I bribed a wizard to put a spell on him so he would believe everything I say!!"],
  [575, "PLAYER", "Why?"],
  [597, "Sandy", "So that I could make him work longer without paying him more!"],
  [554, "PLAYER", "What happened to the wizard?"],
  [598, "Sandy", "I...I... I KILLED HIM! So I wouldn't have to pay him and no one would know. I put his body in the next load of sand."],
  [572, "PLAYER", "I think I have enough evidence now, you can go for now, but I think you're up to your neck in it!"],
  [615, "Zavistic Rarve", "Well, well...I think this Sandy needs a lesson, please bring me 5 earth runes and a bucket of sand."],
  [571, "PLAYER", "Erm, why?"],
  [615, "Zavistic Rarve", "Don't question me or you'll end up as braindead as that legless Guard Captain!"],
  [597, "PLAYER", "Umm.. ok, I'll get you the 5 earth runes and bucket of sand."],
  [555, "PLAYER", "I've brought what you wanted, what are you going to do?"],
  [567, "Zavistic Rarve", "Ahh excellent, let's have those! Watch and learn..."],
  [568, "Zavistic Rarve", "There, the sand pit will now magically refill. No more work for Bert!"],
  [612, "Zavistic Rarve", "We must find the rest of Clarence, I've sent some wizards out to some of the sandpits, would you please check the Entrana sandpit?"],
  [567, "PLAYER", "Hello there!"],
  [588, "Mazion", "Uh...greetings [player name]!"],
  [571, "PLAYER", "Uhh... How do you know my name?"],
  [567, "Mazion", "Oh, I like to keep ahead of things."],
  [556, "PLAYER", "Err.. ok. Well, I've been sent from the Wizards' Guild in Yanille. There's been an... incident... Do you have any body parts?"],
  [572, "Mazion", "How did you know! I found the most awful thing in my sandpit - a head!"],
  [567, "PLAYER", "Ahhh good! I need to take it back to be buried!"],
  [572, "Mazion", "You're very strange, but if it means I get rid of the horrid thing..."],
  [610, "Zavistic Rarve", "Alas poor Clarence. I knew him, [player name]."],
  [590, "Zavistic Rarve", "Thank you - we shall bury him today. I have sent word for the guards to arrest Sandy, so no one will ever see him again!"],
  [614, "Sandy", "I'm not falling for that one!"],
  [571, "PLAYER", "But the pygmy shrews have eaten all the sand!"],
  [572, "PLAYER", "A small parrot with a pink banana is sitting outside your window!"],
];
/** A line no recording read of this quest shows, with the head the shared data has for the same words elsewhere. */
const ELSEWHERE = new Map([[JSON.stringify(["PLAYER", "I'm still working on it."]), 575]]);
const SCENE = { stage: 130, bell: true, items: () => [h.core.ItemIdentifiers.BUCKET_OF_SAND], runes: 5 };
const SENT = { ...TALKS["the offer of a teleport"], picks: ["Can you help me more?", "Yes, that would be great!"] };
const seen = new Map();

before(async () => {
  h.key = "hand_in_the_sand";
  await h.setup(REGIONS, { definitions: true });
});
after(h.teardown);

/** Plays a talk to its end; each spoken line with the head its box is sent. */
async function play(t, setup) {
  const f = await open(t, setup, { begin: false });
  if (setup.runes) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.EARTH_RUNE, setup.runes), false);
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender), heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  if (setup.bell) await h.clickObject(f, 6847, [2598, 3085]);
  else if (setup.click) await h.clickObject(f, ...setup.click);
  else await h.talk(f, f.npc);
  const picks = [...(setup.picks ?? [])];
  for (let i = 0, idle = 0; i < 200 && idle < 20; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (line.who === "PLAYER" || line.npcId !== undefined) {
      const text = line.text.replace(new RegExp(f.player.getUsername(), "i"), "[player name]");
      const key = JSON.stringify([line.who, text]), head = heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD];
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key).add(head);
    }
    await h.continueLine(f);
  }
}

test("every recorded line has its head, and every other line the default", async () => {
  for (const setup of [...Object.values(TALKS), SENT, SCENE]) await each((t) => play(t, setup));
  const heads = Object.fromEntries([...seen].map(([key, set]) => [key, [...set]]));
  const recorded = new Map(RECORDED.map(([head, who, text]) => [JSON.stringify([who, text]), head]));
  assert.equal(recorded.size, RECORDED.length, "each line once");
  assert.deepEqual([...recorded.keys()].filter((key) => !seen.has(key)), [], "recorded lines never played");
  const expected = Object.fromEntries(Object.keys(heads).map((key) => [key, [recorded.get(key) ?? ELSEWHERE.get(key) ?? DEFAULT]]));
  assert.deepEqual(heads, expected);
});

test("the data names lines of the page only, and no more than the recorded ones", () => {
  const data = require("../plugins/quests/data/hand-in-the-sand-chatheads.json")[PAGE];
  const texts = new Set(RECORDED.map(([, , text]) => text));
  const lines = [...Object.keys(data.player), ...Object.keys(data.npc)].map((text) => text.replace(/\s+/g, " ").trim());
  assert.equal(lines.length, RECORDED.length);
  assert.deepEqual(lines.filter((text) => !texts.has(text)), []);
});
