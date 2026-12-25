// Run after `yarn build`: node --test tests/enakhras-lament-chat-heads.test.cjs
//
// The chat heads of Enakhra's Lament's talks as the public recordings show them
// (docs/quests/enakhras-lament/README.md lists them). Real packets, every plugin, the real transcripts.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const temple = require('./enakhras-lament-temple.cjs');

/** What a line has when nothing sets its head. */
const DEFAULT_HEAD = 589;
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const Q = 'quest.enakhras_lament.';
const CHISEL = 1755, GRANITE = 6983, LAZIM_HEAD = 6989, CAMEL_HEAD = 7002, RIGHT_ARM = 6998;
const [KG1, KG2, KG5, KG10] = [6971, 6973, 6975, 6977];

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3190, 2925], [3104, 9312], [3127, 9324], [3091, 9322]], { definitions: true });
  temple.spawnTemple();
});
after(() => h.teardown());

const lazim = (f) => h.talk(f, h.spawn(f, 6150, [3191, 2926, 0]));
const form = (id) => (f) => h.talk(f, temple.spawned.find((npc) => npc.getId() === id) ?? temple.shownAs(f, id));
/** Uses the first item carried of this id on a loc. */
const useOn = (itemId, objectId, [x, y]) => (f) => h.dispatch(f, {
  type: 'item_on_object', objectId, x, y, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16,
});
const feedPentyn = (itemId) => (f) => h.dispatch(f, {
  type: 'item_on_npc', targetIndex: temple.shownAs(f, 3568).getIndex(), itemId, slot: 0, widgetId: 149 << 16,
});
const chisel = (f) => h.dispatch(f, { type: 'inventory_use_on', slot: 0, itemId: CHISEL, target: { kind: 'inventory', slot: 1 } });
const stone = (kg) => `Here's a ${{ 10: 'large 10', 5: 'medium 5', 2: 'small 2', 1: 'tiny 1' }[kg]} kg block.`;
const YES = 'Yes, I have more stone.', NO = "No, that's all for now.";
const SURFACE = [3190, 2926, 0];
const CAMULET = 6707;
const AFTER = { stage: 20, at: [3108, 9318, 2], start: form(6153) }, AGAIN = { ...AFTER, attributes: { 'post-quest': 1 } };
/** Every recorded line with the head it had, written out here on its own: # is any weight, and a choice of words reads as its first. */
const RECORDED = {
  player: {
    "Why, what's the matter?": 554,
    'So, what would you need my help with?': 588,
    'Of course!': 567,
    "You'll have to explain it to me as you go along, but count me in.": 568,
    'What should I be doing to make your statue?': 588,
    "I can't mine a block that big!": 571,
    "Okay, I'll get on with it.": 588,
    'I have some sandstone for you!': 567,
    'Yes, I have more stone.': 588,
    "Here's a large # kg block.": 588,
    "Here's a medium # kg block.": 588,
    "Here's a small # kg block.": 588,
    "Here's a tiny # kg block.": 588,
    "No, that's all for now.": 588,
    "How am I supposed to carry that? It's huge!": 571,
    'What do you want me to do now?': 588,
    "I'll do it right away!": 567,
    'I think it should have your head.': 588,
    "After all, it's your statue.": 567,
    'Er, maybe.': 592,
    'Hmm. Which head did I decide to use for the statue?': 554,
    'There, that looks good.': 567,
    'I have a head for the statue, but...': 588,
    "I'm not sure it's the right one.": 610,
    'Gone as planned?': 571,
    'We just fell through the ground into some weird temple!': 615,
    "I don't think you really are a sculptor. What are you looking for in this temple?": 555,
    "I'll be leaving, then.": 610,
    "That sounds better. So, where's the treasure?": 567,
    "That's good, but...": 575,
    'How do I get further into the temple?': 575,
    'Yuck!': 571,
    "Do you know where the statue's head is?": 554,
    'Ow, my head...': 600,
    "I've got some food you can have. It's quite tasty.": 588,
    'Are you feeling better now?': 554,
    "It's okay, I don't need any help.": 588,
    "Have some of this food. It's really good, I promise!": 588,
    'Ow, not another headache...': 600,
    "Why, what's wrong?": 554,
    "Of course, I'll help you out. But first of all, do you have any treasure?": 589,
    'I, er, was just wondering...': 592,
    "That's good enough for me. What do I have to do?": 567,
    "Okay, I'll start building.": 588,
    "The wall's finally built!": 567,
    'Wow. Er, what does it do?': 588,
    'What? What about that treasure you were looking for?': 575,
    'Um... sorry.': 610,
    "Ooh, you're a mage? Can you teach me any spells?": 554,
    "I couldn't do that!": 571,
    "You're not very nice, are you?": 610,
    "Hey! That's not very nice.": 610,
    'Suit yourself. At least I got a nice amulet for my trouble.': 615,
    "No, I don't have it on me at the moment. I must have stored it somewhere.": 611,
    "I've lost the amulet that Akthanakos gave me.": 610,
    "Yes, I've got it here.": 567,
    'Maybe another time.': 562,
    'Why do you need so much money for it?': 554,
    "Right. Well, I haven't got that kind of money on me.": 575,
    "I'm not interested.": 614,
    "Okay, here's one million coins.": 588,
  },
  npc: {
    'Ah, an adventurer. Could you spare some of your time to help me?': 593,
    "It's a sorry tale. I was once an accomplished sculptor, you see.": 593,
    'I made statues for the kings, queens and rulers of Gielinor. But then there was the accident...': 593,
    'After that, I could never hold a chisel again.': 592,
    'But I have been struck by my muse while travelling the desert, and want nothing more than to build a statue in this area.': 594,
    "The desert's plain and full of sand, and needs more decoration.": 593,
    "As I said, I can't hold a chisel, but I can guide you in crafting the statue for me.": 593,
    "I'd need you to quarry the stone for it, as well.": 592,
    'Well, will you help me with my art?': 592,
    'Excellent.': 592,
    'There is a stone quarry nearby; I require several blocks of sandstone in order to make the statue.': 593,
    "Each of these blocks should be around... well, let's say thirty two kilograms for the first one.": 593,
    'Well, then, bring me enough smaller blocks to make thirty two kilograms, and I will deal with it.': 593,
    'Well, hand it over, then.': 592,
    'I need # kg more stone to make the base. Any more stone you want to burden me down with?': 593,
    'Thank you, adventurer.': 592,
    "That makes # kg I'm carrying now.": 592,
    "Oh, joy. I'm sure I'll treasure it.": 592,
    'So generous of you, adventurer.': 592,
    "Either you've been splitting stone into smaller blocks, or you're worse at quarrying stone than I expected.": 593,
    "I'm now carrying # kg of your inexpertly-quarried stone.": 593,
    'I need # kg more stone to make the base. Have you any more to make me carry?': 593,
    "That's # kg I have now.": 592,
    'I need # kg more stone to make the base. Do you have any more stone you want to offload onto me?': 593,
    "That's enough for the base of the statue, certainly.": 592,
    'Here you are, adventurer. Now, use a chisel to craft it into a base for the statue.': 593,
    'Oh, stop whining. The last adventurer who helped me was carrying around a girl in a barrel.': 593,
    "Zamorak only knows why, but he didn't complain.": 592,
    'Hmph. Well, the base of the statue is done, but it needs a body. Twenty kilograms should be enough for you to make it.': 594,
    'I need # kg more stone to make the body. Any more stone you want to burden me down with?': 593,
    'I need # kg more stone to make the body. Have you any more to make me carry?': 593,
    'I need # kg more stone to make the body. Do you have any more stone you want to offload onto me?': 593,
    "That should be enough to use for the statue's body.": 592,
    'All you have to do with it, adventurer, is chisel it into the body of the statue.': 593,
    "It shouldn't have taken this long... did I miscalculate?": 614,
    'Ah, adventurer. As you can see, the statue is nearly complete. All it needs is a head.': 593,
    'The head should be made out of granite, which you can find in that quarry nearby.': 593,
    "As for whose head... well, perhaps I'll let you impose your own artistic vision on it.": 593,
    'Whose head do you think should be on the statue?': 592,
    "Why, that's very generous of you, adventurer.": 592,
    'Are you hoping for a bigger reward for saying that?': 592,
    'Wonderful. Well, at least you have me here for reference.': 615,
    'Now, go and find a suitable block of granite and make that head.': 593,
    "And do try to remember which one it is you're carving.": 592,
    'Let me see...': 592,
    "You decided to make the statue's head look like me, you said.": 593,
    "Hmm. I don't think much of your artistic skills, adventurer, but it's a passable likeness.": 593,
    "Ah, excellent, it's all gone as planned.": 592,
    "Of course we did! That's why I had you build a statue.": 592,
    'Oh, nothing. No treasure here. No priceless artefacts from the lost ages of Gielinor, or anything like that.': 593,
    'Wait! If you help me, then...': 592,
    "I'll give you a share of whatever we find.": 592,
    "At the top of the temple. We've fallen through to the very bottom, so you'll have to climb up to the next floor.": 594,
    "The stories I've heard say there are odd doors in this temple, that have locks that don't need keys, but... rather large limbs.": 594,
    'You can use your chisel or pick to take them from the statue. They should be the right size.': 593,
    "Be thankful they're the statue's limbs and not yours, adventurer.": 593,
    "Ah, it fell off when the statue dropped through the ceiling. I've been keeping it safe since then.": 593,
    'Try not to lose it, adventurer.': 588,
    'My daughter was learning to cook this when I left.': 610,
    "I haven't remembered her in so long... thank you for reminding me of her.": 589,
    'Yes, thank you.': 588,
    'The food you gave me healed my wounds, and it also reminded me of my family; that helped me to remember who I was.': 590,
    "I'm afraid that I'm trapped here, but I still remember something of this floor of the temple.": 589,
    'If you need any hints about the rooms nearby, I can give you some help.': 589,
    'Leave this place, before I am forced to attack!': 614,
    'If you value your life, young man, then flee!': 596,
    'You should not be here! This is a dangerous place for beings such as you!': 615,
    'I am impressed, young man. You seem to have more resilience than those I have fought off before.': 589,
    'Perhaps, then, you could help me with my predicament?': 554,
    'I am trapped in this form against my will... it has been a long and painful struggle to even regain control over my own mind.': 612,
    'Certainly, young man. If you help me, I will give you a valuable amulet, and some of my knowledge.': 568,
    'Enakhra keeps me trapped in this form with magic.': 588,
    'Her hold over me grew weaker over the years, and I began to build a wall to keep her trapped in her own temple forever.': 590,
    'Unfortunately, she has strengthened her spells lately, and I can no longer will myself to continue building.': 611,
    'I want you to finish building this wall, that we might seal her in this temple forever, where she cannot taint the world with her creations again.': 590,
    'Thank you. Once you are finished, the wall itself will shield me from most of her magic, and I will be free to move once more.': 569,
    'No! What have you done?': 614,
    'Thank you. Thank you very much for all your help.': 567,
    "I can feel Enakhra's control over me fading. Finally, I can be free from this imprisonment...": 568,
    'After thousands of years... finally, I am no longer her slave.': 589,
    'As thanks for your help, young man, please take this amulet of mine.': 589,
    'It allows you to understand the speech of the Ugthanki, my patron animals, and other camels.': 589,
    'It is also bound to the desert, and can thus transport you back to this temple if you wish.': 589,
    "Well, thank you, adventurer. You've just deprived me of a wonderful chance to learn from one of Zamorak's first followers.": 616,
    'You utter imbecile! Did you think I was looking for gold?': 615,
    'I want knowledge!': 614,
    "'Sorry' won't bring those Mahjarrat back.": 614,
    '*sigh* I might as well stay to study this temple. It has some interesting magical properties.': 593,
    'Well...': 592,
    "I'm sure I've dropped hints the size of Varrock, but you might not have noticed. I'm a Zamorakian mage.": 593,
    "If you really want to learn my spells, you'll have to dedicate yourself to Zamorak.": 593,
    "Then you won't be learning any of my spells.": 592,
    'Ha ha ha ha!': 609,
    'What did you expect from a Zamorakian mage?': 592,
    'How are you and your defective brain doing nowadays, adventurer?': 593,
    "I'm not very nice. If you want to see who ruined all of my plans, adventurer, just look in a mirror.": 615,
    'About that amulet - I might be able to improve it for you, for a fee. Have you got it with you?': 593,
    "Of course you did. I bet you spend your life collecting junk, storing it, then complaining you've run out of storage space. Fetch the amulet if you want my help.": 564,
    "You really are an idiot, aren't you? You dropped it in here when you left. Try not to lose it next time.": 593,
    "Yes, it's what I thought. This amulet will run out of charges all the time, if you keep using it. For one million coins I can give it unlimited charges.": 564,
    "Three reasons. Firstly, I'm a Zamorakian mage - we're not big on charity work. Secondly, I want the money. Finally, in case you need reminding, I hate you.": 616,
    'Your loss.': 562,
    "And don't forget who gave it unlimited charges for you!": 605,
  },
};
/**
 * [talk, how to play it, the first words of recorded lines it must say, enough to tell each from the others].
 */
const TALKS = [
  ['the request', { stage: 0, start: lazim, picks: ['Yes.', "Okay, I'll get on with it."] }, [
    "Ah, an adventurer.", "Why, what's the", "It's a sorry", "I made statues", "After that, I",
    "But I have", "The desert's plain", "So, what would", "As I said,", "I'd need you", "Well, will you",
    "Of course!", "You'll have to", "Excellent.", "What should I", "There is a", "Each of these",
    "I can't mine", "Well, then, bring", "Okay, I'll get",
  ]],
  ['the base, a block of each size', { stage: 1, start: lazim, items: [KG10, KG5, KG2, KG1, KG10, KG2, KG2], picks: [YES, stone(10), YES, stone(10), YES, stone(5), YES, stone(2), YES, stone(1), NO] }, [
    "I have some", "Well, hand it", "I need # kg more stone to make the base. Any", "Yes, I have",
    "Here's a large", "Thank you, adventurer.", "That makes #", "Here's a medium", "Oh, joy. I'm",
    "Here's a small", "So generous of", "Here's a tiny", "Either you've been", "No, that's all",
  ]],
  ['the base, asked the second way', { stage: 1, start: lazim, items: [KG2], kg: { base: 20 }, picks: [YES, stone(2), NO], random: 0.4 }, [
    "I'm now carrying", "I need # kg more stone to make the base. Have",
  ]],
  ['the base, asked the third way', { stage: 1, start: lazim, items: [KG2, KG2], kg: { base: 28 }, picks: [YES, stone(2), YES, stone(2)], random: 0.9 }, [
    "That's # kg", "I need # kg more stone to make the base. Do", "That's enough for", "Here you are,", "How am I",
    "Oh, stop whining.", "Zamorak only knows",
  ]],
  ['the body asked for', { stage: 4, start: lazim, picks: ["I'll do it right away!"] }, [
    "What do you", "Hmph. Well, the", "I'll do it",
  ]],
  ['the body', { stage: 4, start: lazim, items: [KG10], picks: [YES, stone(10), NO] }, [
    "I need # kg more stone to make the body. Any",
  ]],
  ['the body, asked the second way', { stage: 4, start: lazim, items: [KG2], kg: { body: 10 }, picks: [YES, stone(2), NO], random: 0.4 }, [
    "I need # kg more stone to make the body. Have",
  ]],
  ['the body, asked the third way', { stage: 4, start: lazim, items: [KG2], kg: { body: 18 }, picks: [YES, stone(2)], random: 0.9 }, [
    "I need # kg more stone to make the body. Do", "That should be", "All you have",
  ]],
  ['whose head', { stage: 8, start: lazim, picks: ['I think it should have your head.'] }, [
    "It shouldn't have", "Ah, adventurer. As", "The head should", "As for whose", "Whose head do",
    "I think it", "After all, it's", "Why, that's very", "Are you hoping", "Er, maybe.",
    "Wonderful. Well, at", "Now, go and", "And do try",
  ]],
  ['carving it', { stage: 8, start: chisel, items: [CHISEL, GRANITE], attributes: { 'head-choice': 1 }, picks: ['The head of Lazim, the sculptor'] }, [
    "Hmm. Which head", "There, that looks",
  ]],
  ['the head shown', { stage: 9, start: lazim, items: [LAZIM_HEAD], attributes: { 'head-choice': 1, 'head-made': 1 } }, [
    "I have a", "I'm not sure", "Let me see...", "You decided to", "Hmm. I don't",
  ]],
  ['in the temple', { stage: 10, at: [3127, 9324, 0], start: form(6151) }, [
    "Ah, excellent, it's", "Gone as planned?", "We just fell", "Of course we", "I don't think",
    "Oh, nothing. No", "I'll be leaving,", "Wait! If you", "I'll give you", "That sounds better.",
    "At the top", "That's good, but...", "How do I", "The stories I've", "Yuck!", "You can use",
    "Be thankful they're",
  ]],
  ['the way on, again', { stage: 11, at: [3127, 9324, 0], start: form(6151), picks: ['How do I get further into the temple?'] }, [
    "How do I", "The stories I've", "Yuck!", "You can use",
  ]],
  ['the lost head', { stage: 11, at: [3127, 9324, 0], start: form(6151), attributes: { 'head-made': 1 }, picks: ["Do you know where the statue's head is?"] }, [
    "Do you know", "Ah, it fell", "Try not to",
  ]],
  ['the lost head, with a limb in hand', { stage: 11, at: [3127, 9324, 0], start: form(6151), items: [RIGHT_ARM], attributes: { 'head-made': 1, bits: 2 }, picks: ["Do you know where the statue's head is?"] }, [
    "Do you know", "Ah, it fell", "Try not to",
  ]],
  ['the scene behind a limb door', { stage: 12, at: [3127, 9337, 0], start: (f) => h.clickObject(f, 11066, [3126, 9337]), items: [RIGHT_ARM] }, [
    "Ow, my head...",
  ]],
  ['bread for Pentyn', { stage: 14, at: [3091, 9323, 1], start: feedPentyn(2309), items: [2309], picks: ["It's okay, I don't need any help."] }, [
    "I've got some", "My daughter was", "I haven't remembered", "Are you feeling", "Yes, thank you.",
    "The food you", "I'm afraid that", "If you need", "It's okay, I",
  ]],
  ['bread for Pentyn, offered another way', { stage: 14, at: [3091, 9323, 1], start: feedPentyn(2309), items: [2309], random: 0.9 }, [
    "Have some of",
  ]],
  ['the scene of the pedestal', { stage: 14, at: [3104, 9310, 1], start: useOn(CAMEL_HEAD, 10987, [3104, 9312]), items: [CAMEL_HEAD] }, [
    "Ow, not another",
  ]],
  ['the second boneguard', { stage: 17, at: [3103, 9296, 1], start: form(3577), melee: true, picks: ["Of course, I'll help you out.", "Okay, I'll start building."] }, [
    "Leave this place,", "If you value", "You should not", "I am impressed,", "Perhaps, then, you",
    "Why, what's wrong?", "I am trapped", "Of course, I'll", "I, er, was", "Certainly, young man.",
    "That's good enough", "Enakhra keeps me", "Her hold over", "Unfortunately, she has", "I want you",
    "Okay, I'll start", "Thank you. Once",
  ]],
  ['the last stone trimmed', { stage: 18, at: [3105, 9292, 1], start: useOn(CHISEL, 11027, [3105, 9291]), items: [CHISEL], attributes: { 'wall-taken': 2, bits: 1 << 17 } }, [
    "No! What have",
  ]],
  ['the finished wall', { stage: 19, at: [3103, 9296, 1], start: form(3577), attributes: { 'wall-taken': 3, 'boneguard-heard': 1 } }, [
    "The wall's finally", "Thank you. Thank", "I can feel",
  ]],
  ['Akthanakos', { stage: 19, at: [3103, 9296, 1], start: form(3578), attributes: { 'wall-taken': 3, bits: 1 << 29 } }, [
    "After thousands of", "As thanks for", "Wow. Er, what", "It allows you", "It is also",
  ]],
  // rsprox.net 3021, from here on.
  ['Lazim, first after the quest', { ...AFTER, picks: ["I couldn't do that!"] }, [
    "Well, thank you,", "What? What about", "You utter imbecile!", "I want knowledge!", "Um... sorry.",
    "'Sorry' won't bring", "*sigh* I might", "Ooh, you're a", "Well...", "I'm sure I've", "If you really",
    "I couldn't do", "Then you won't", "Ha ha ha", "You're not very", "What did you",
  ]],
  ['the Camulet in the bank', { ...AGAIN, banked: CAMULET }, [
    "How are you", "Hey! That's not", "I'm not very", "Suit yourself. At", "About that amulet",
    "No, I don't", "Of course you",
  ]],
  ['the Camulet lost', AGAIN, [
    "I've lost the", "You really are",
  ]],
  ['another time', { ...AGAIN, items: [CAMULET], picks: ['Maybe another time.'] }, [
    "Yes, I've got", "Yes, it's what", "Maybe another time.",
  ]],
  ['no million', { ...AGAIN, items: [CAMULET], picks: ['Why do you need so much money for it?'] }, [
    "Why do you", "Three reasons. Firstly,", "Right. Well, I",
  ]],
  ['not interested', { ...AGAIN, items: [CAMULET], coins: 1000000, picks: ['Why do you need so much money for it?', "I'm not interested."] }, [
    "I'm not interested.", "Your loss.",
  ]],
  ['one million coins', { ...AGAIN, items: [CAMULET], coins: 1000000, picks: ['Why do you need so much money for it?', "Okay, here's one million coins."] }, [
    "Okay, here's one",
  ]],
  ['a Camulet with unlimited charges', { ...AGAIN, items: [CAMULET], attributes: { 'post-quest': 1, 'camulet-unlimited': 1 } }, [
    "And don't forget",
  ]],
  ['Pentyn after the quest', { stage: 20, at: [3091, 9323, 1], start: form(3568) }, [
    "Are you feeling", "Yes, thank you.", "The food you", "I'm afraid that", "If you need", "It's okay, I",
  ]],
];


/** Plays a talk, `random` answering every draw; each spoken line with the head sent for it. */
async function play(t, { stage, at = SURFACE, start, picks = [], items = [], kg = {}, attributes = {}, random = 0, melee = false, banked, coins }) {
  t.mock.method(Math, 'random', () => random);
  const f = h.actor(t, { stage, at, items, attributes: { ...Object.fromEntries(Object.entries(kg).map(([key, value]) => [`${Q}${key}-kg`, value])), ...Object.fromEntries(Object.entries(attributes).map(([key, value]) => [Q + key, value])) } });
  for (const skill of ['CRAFTING', 'FIREMAKING', 'PRAYER', 'MAGIC']) f.player.getSkillManager().setCurrentLevels(h.core.Skill[skill], 60, true);
  for (const skill of ['CRAFTING', 'FIREMAKING', 'PRAYER', 'MAGIC']) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60);
  if (coins) f.player.getInventory().adds(995, coins);
  if (banked) f.player.getBank(0).adds(banked, 1);
  if (melee) f.player.getPrayerActive()[h.core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender), heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  await start(f);
  const seen = [], left = [...picks];
  for (let i = 0, idle = 0; i < 120 && idle < 8; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === 'menu') {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === 'PLAYER') seen.push([heads[line.who === 'PLAYER' ? PLAYER_HEAD : NPC_HEAD], line.text, line.who]);
    if (f.player.getMovementQueue().blockMovement) h.tick(f);
    else await h.continueLine(f);
  }
  return seen;
}

const plain = (text) => text.replace(/\[1-\d+\]|\b\d+(?= kg)/g, '#').replace(/\[([^/\]]*)\/[^\]]*\]/g, '$1');

const sideOf = (who) => (who === 'PLAYER' ? 'player' : 'npc');
/** The one recorded line that starts with these words. */
function recordedAs(words) {
  const found = Object.entries(RECORDED).flatMap(([side, lines]) => Object.keys(lines).filter((text) => text.startsWith(words)).map((text) => ({ side, text })));
  assert.equal(found.length, 1, `"${words}" is one recorded line: ${JSON.stringify(found)}`);
  return found[0];
}

for (const [name, talk, required] of TALKS) {
  test(`${name}: every recorded line has its head`, async (t) => {
    assert.ok(required.length > 0, 'the talk has lines to look for');
    const lines = (await play(t, talk)).map(([head, text, who]) => ({ head, text: plain(text), side: sideOf(who) }));
    for (const { head, text, side } of lines) {
      if (Object.hasOwn(RECORDED[side], text)) assert.equal(head, RECORDED[side][text], text);
      else assert.equal(head, DEFAULT_HEAD, `no recording shows it: ${text}`);
    }
    for (const words of required) {
      const line = recordedAs(words);
      assert.ok(lines.some(({ side, text }) => side === line.side && text === line.text), `"${words}" in ${JSON.stringify(lines)}`);
    }
  });
}

test('the talks above say every recorded line', () => {
  const said = new Set(TALKS.flatMap(([, , required]) => required.map((words) => recordedAs(words).text)));
  assert.deepEqual(Object.values(RECORDED).flatMap((lines) => Object.keys(lines)).filter((text) => !said.has(text)), []);
});

test('the data holds the recorded lines and heads, and no other', () => {
  const file = path.resolve(__dirname, '../plugins/quests/data/enakhras-lament-chatheads.json');
  assert.ok(fs.existsSync(file), 'the quest has its heads');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const side of ['player', 'npc']) {
    const lines = Object.fromEntries(Object.entries(data[side]).map(([text, head]) => [plain(text), head]));
    assert.deepEqual(lines, RECORDED[side], side);
  }
});

test('a line no recording shows keeps the default head', async (t) => {
  const lines = await play(t, { stage: 4, start: lazim, picks: ['So, how much do different blocks of sandstone weigh?'] });
  const [head] = lines.find(([, text]) => text.startsWith('From what the last adventurer'));
  assert.equal(head, DEFAULT_HEAD);
});
