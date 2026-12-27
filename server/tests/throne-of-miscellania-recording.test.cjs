// Run after `yarn build`: node --test tests/throne-of-miscellania-recording.test.cjs
// Princess Astrid's route from the guard to the crown, played by one player with real packets, against what rsprox.com recordings
// f239706f and d98bfe20 (rev 243) were sent: every line's speaker, words, rows and chat head, in order.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, box, send, widget, setup, actor, start, step, TALKS, useOn, slots, VARGAS, ASTRID, SIGRID, BRAND, GHRIM, GUARD, DERRIK, HEIR, MORE_TALKS, FLOWERS, SHORTBOW, GOLD_RING, IRON_BAR, NIB } = require("./helpers/throne-of-miscellania.cjs");

const DATA = require("../plugins/quests/data/throne-of-miscellania-chatheads.json");
const { formatPlayerText } = require("../plugins/npcs/NpcDialogues.plugin.js");
const LOGS = 1511;
/** Copied from the recordings, not from the plugin's data: speaker, head and words; {name} is the Fremennik name. */
const RECORDED = [
  ["the guard", [
    ["Guard", 588, "Halt! Who goes there?"],
    ["player", 588, "My name is {name}, will you not let me through?"],
    ["Guard", 589, "I'm afraid the King won't give an audience to anyone<br>except a worthy hero."],
    ["player", 568, "I am a member of the Heroes' Guild; does that not<br>show my worth?"],
    ["Guard", 588, "Then you may pass."],
  ]],
  ["Vargas, the start", [
    ["King Vargas", 555, "Who are you? Who seeks audience with the King of<br>this fair land of Miscellania?"],
    ["player", 568, "I am known in these lands as {name}, Your Majesty. I<br>come in search of a quest."],
    ["King Vargas", 567, "Ah, it pleases me to see such enthusiasm!"],
    ["King Vargas", 570, "I was once an adventurer such as yourself; even while<br>fulfilling my duties as King of Miscellania, I would roam<br>the lands in search of adventure, and strike down<br>mighty foes with a single blow!"],
    ["King Vargas", 611, "Unfortunately, I was a little too daring, and attempted<br>to brave the icelands, where I finally met my match."],
    ["King Vargas", 590, "I survived, barely, but I was cursed for the rest of my<br>life to stay in this form. Which leaves me incapable of<br>performing my duties as ruler."],
    ["King Vargas", 589, "This is why I am looking for an exceptional soul to be<br>regent of this fair kingdom of Miscellania."],
    ["player", 568, "If I may be so bold, Your Majesty, I think Miscellania<br>would rest in capable hands with me."],
    ["King Vargas", 568, "Hahaha! You are bold, {name}, but then I have yet to<br>see a good ruler who was not."],
    ["King Vargas", 590, "You will first have to demonstrate your worth. You are<br>a good warrior, that I do not doubt; however ruling also<br>requires a good grasp of diplomacy."],
    ["King Vargas", 590, "We have been at war with neighbouring Etceteria for<br>hundreds of years; however, I think both of us have<br>rather lost our appetite for hostilities."],
    ["King Vargas", 590, "Now may be an opportune time to make amends. If<br>you manage to negotiate peace with them, then you will<br>truly have shown your skill as a diplomat."],
    ["player", 568, "Then do not stray far, Your Majesty, for I shall soon<br>return."],
    ["King Vargas", 593, "Wait! There is one more matter to discuss... a mere<br>formality, of course."],
    ["King Vargas", 589, "By Miscellanious tradition, one may not become regent<br>of the kingdom unless in the trust of the royal family."],
    ["King Vargas", 590, "This includes that of the future king or queen. It is yet<br>too early for me to decide which of my children should<br>inherit the throne."],
    ["King Vargas", 590, "Until then, gaining the trust of one of them should<br>suffice. Who knows? Your choice might help me make a<br>decision later."],
    ["King Vargas", 555, "So tell me! Which of my children will you attempt to<br>gain the trust of?"],
    ["player", 588, "I would like to choose Princess Astrid."],
    ["player", 554, "And you say this is a mere formality, Your Majesty?"],
    ["King Vargas", 590, "I am sure you can form a good working relationship<br>with her. You can ask Ghrim for advice; that's what he's<br>here for, after all."],
  ]],
  ["Astrid, the introduction", [
    ["Princess Astrid", 588, "Good day, sir."],
    ["player", 567, "Good day, Your Royal Highness."],
    ["player", 557, "As I'm sure you are aware, your father the King is<br>seeking someone to rule the Kingdom in his stead. I<br>have put myself forward, but in order for me to<br>become ruler..."],
    ["Princess Astrid", 554, "...you have to earn my approval?"],
    ["player", 588, "Yes, Your Royal Highness."],
    ["Princess Astrid", 592, "You realise, I hope, that many have tried to impress me."],
    ["player", 589, "I take it you are not especially inspired by any of<br>them?"],
    ["Princess Astrid", 590, "That is true. However, I am willing to give you a<br>chance; if you impress me enough, I will consider<br>trusting you as our regent."],
  ]],
  ["first set", [
    ["player", 555, "So, you practice archery? I see you have a bow<br>mounted on your wall."],
    ["Princess Astrid", 591, "Yes; my father thinks it is a cowardly art, but I find<br>there is just as much courage, and more skill, involved<br>in going into combat with just a bow and quiver. What<br>do you think?"],
    ["player", 567, "Archery is a noble art!"],
    ["Princess Astrid", 567, "I'm so glad you agree!"],
  ]],
  ["first set", [
    ["player", 554, "What do you think of Advisor Ghrim?"],
    ["Princess Astrid", 568, "He's a bit scary sometimes, but he's always so nice to<br>me! When I was young, I called him Uncle Ghrim."],
    ["player", 567, "He's been very helpful."],
    ["Princess Astrid", 568, "Yes, my father made a wise decision when he chose him<br>to be his advisor."],
  ]],
  ["first set", [
    ["player", 554, "So, tell me about all these other admirers you have."],
    ["Princess Astrid", 615, "They never cease to bother me. They swarm around<br>me like flies, all hoping to win my attention."],
    ["Princess Astrid", 554, "Perhaps I should use them for target practice!"],
    ["player", 605, "Hahahaha!"],
    ["player", 567, "I can hold them still for you if you like."],
    ["Princess Astrid", 567, "How do you know I wouldn't hit you as well?"],
    ["player", 567, "I have confidence in your skills, Your Royal Highness."],
  ]],
  ["the flowers", [
    ["Princess Astrid", 567, "Are these for me? Really?"],
    ["player", 567, "Of course, Your Royal Highness."],
    ["Princess Astrid", 567, "Thank you! They're lovely!"],
  ]],
  ["the dance", [
    ["Princess Astrid", 567, "Impressive. I like someone who knows how to dance."],
  ]],
  ["Astrid, the formal introduction", [
    ["Princess Astrid", 555, "You are perhaps a more interesting person than I first<br>took you for, sir..."],
    ["Princess Astrid", 571, "Oh, but I realise you have not yet told me your name!"],
    ["player", 567, "My name is {name}, Your Highness."],
    ["Princess Astrid", 554, "Then may I call you {name}, sir?"],
    ["player", 567, "If I may call you Astrid, Your Royal Highness."],
    ["Princess Astrid", 554, "You may call me 'Princess'."],
    ["player", 588, "Very well, Princess."],
  ]],
  ["second set", [
    ["player", 554, "What would you do if you ruled this Kingdom?"],
    ["Princess Astrid", 589, "Very little. It's not as if there's much to it... I might<br>try to set up trade with other islands."],
    ["player", 567, "That sounds like a good idea."],
    ["Princess Astrid", 567, "Thank you."],
  ]],
  ["second set", [
    ["player", 554, "So why are you so interested in archery?"],
    ["Princess Astrid", 568, "I'm not sure. Even when I was little, archery always<br>fascinated me."],
    ["player", 567, "I'm quite fond of it myself."],
    ["Princess Astrid", 567, "It's good to know someone who shares my interests."],
  ]],
  ["second set", [
    ["player", 554, "So what's the history of these islands?"],
    ["Princess Astrid", 555, "Well, nothing very exciting ever happened until my<br>father declared war on Etceteria..."],
    ["player", 554, "Why did he do that?"],
    ["Princess Astrid", 614, "Queen Sigrid of Etceteria insulted him."],
    ["player", 567, "What happened next?"],
    ["Princess Astrid", 567, "He realised that neither of us have an army."],
  ]],
  ["the bow", [
    ["Princess Astrid", 567, "Is this for me? Really?"],
    ["player", 567, "Of course, Princess."],
    ["Princess Astrid", 567, "Thank you! It's lovely!"],
  ]],
  ["Astrid, after the bow", [
    ["Princess Astrid", 567, "I must admit I am growing quite fond of you, {name}."],
    ["player", 556, "My, could it be that I have succeeded where so many<br>before me have failed, and finally earned the trust of<br>the Princess?"],
    ["Princess Astrid", 568, "Not yet, my dear; let us just say you have made it<br>onto the shortlist."],
  ]],
  ["third set", [
    ["Princess Astrid", 554, "So, my dear, what do you think of Miscellania?"],
    ["player", 567, "It's a lovely little country."],
    ["Princess Astrid", 567, "I'm glad you like it."],
  ]],
  ["third set", [
    ["player", 554, "What do you think of your brother?"],
    ["Princess Astrid", 568, "We don't always get along, but I'm sure he's a nice<br>guy at heart."],
    ["player", 567, "And what a great bard he makes!"],
    ["Princess Astrid", 567, "Haha! Oh yes, quite the bard, he is."],
  ]],
  ["third set", [
    ["player", 554, "Do you go out into battle often?"],
    ["Princess Astrid", 588, "Not often, no. I sometimes go hunting..."],
    ["player", 554, "I suppose you don't have much opportunity to."],
    ["Princess Astrid", 568, "Exactly! Perhaps you could take me with you sometime,<br>dear."],
  ]],
  ["the kiss", [
    ["Princess Astrid", 567, "*giggle* My, aren't you the charmer?"],
  ]],
  ["the ring", [
    ["Princess Astrid", 567, "Is this for me? Really?"],
    ["player", 567, "Yes, a gift fit for my Princess!"],
    ["player", 567, "Princess Astrid, will you marry me?"],
    ["Princess Astrid", 568, "Oh, my dear, I thought you'd never ask! Of course I'll<br>marry you!"],
    ["Princess Astrid", 556, "We'll have to put off the actual ceremony until we can<br>find a priest, but you can tell my father I have agreed<br>to marry you."],
  ]],
  ["Sigrid, for peace", [
    ["Queen Sigrid", 562, "Hello."],
    ["player", 575, "Er...Hello, Your Majesty."],
    ["Queen Sigrid", 564, "Have you come for a particular reason? I am a busy<br>Queen, you know. I had to attend the opening of a<br>new orphanage this morning."],
    ["player", 567, "Yes, I..."],
    ["Queen Sigrid", 590, "And this afternoon I shall be receiving the Embassador<br>of Karamja and accompanying him on his week-long<br>tour of Etceteria."],
    ["player", 575, "Er, I..."],
    ["Queen Sigrid", 568, "Then this evening we shall be putting on a grand ball!<br>All of the kingdom's nobility will be present!"],
    ["player", 588, "If I m..."],
    ["Queen Sigrid", 613, "Oh, who am I kidding...nothing ever happens here. I<br>always wanted to be a princess when I was a girl. If<br>I'd been told it would be like this, I wouldn't have<br>bothered."],
    ["player", 614, "Your Majesty!"],
    ["Queen Sigrid", 554, "Yes? Did you want something?"],
    ["player", 589, "I have been sent by King Vargas to negotiate a treaty<br>of peace between your two great nations."],
    ["Queen Sigrid", 556, "Great nations? Don't make me laugh. Still, peace sounds<br>like a nice idea. He will, of course, have to recognise<br>Etceteria officially as a sovereign nation."],
    ["player", 554, "This isn't already the case?"],
    ["Queen Sigrid", 590, "I'm afraid not. Last time we met I called him a<br>pompous old fool for thinking he was still worth anything<br>as an adventurer."],
    ["Queen Sigrid", 611, "He promptly declared war, claiming the land of<br>Etceteria belonged to Miscellania."],
    ["Queen Sigrid", 606, "When he realised neither of us had an army, he was<br>ever so angry!"],
    ["player", 554, "What happened then?"],
    ["Queen Sigrid", 589, "He set off for the icelands to prove me wrong and, well,<br>I expect you saw what happened to him."],
    ["player", 588, "I shall go ask him to officially recognise Etceteria."],
  ]],
  ["Vargas, her terms", [
    ["player", 588, "Your Majesty."],
    ["King Vargas", 555, "How are you getting on, {name}? Have you talked to<br>Queen Sigrid of Etceteria?"],
    ["player", 590, "I have, Your Majesty. She says she will agree to peace<br>as long as Miscellania recognises Etceteria as a<br>sovereign nation."],
    ["King Vargas", 556, "Hmph! You can tell her I'll officially recognise her<br>country as soon as she changes the Etceterian national<br>anthem."],
    ["player", 588, "Why is that, Your Majesty?"],
    ["King Vargas", 615, "It's insulting! The title alone, ''You're Stupid, We're the<br>Best'', should be enough to give you an idea!"],
    ["player", 554, "I'm sure I can convince her there are better anthems."],
    ["player", 588, "Never mind."],
  ]],
  ["Sigrid, the old anthem", [
    ["Queen Sigrid", 562, "Hello. Have you talked to Vargas yet?"],
    ["player", 589, "I have, Your Majesty. He says he will recognise the<br>country when you change your anthem."],
    ["Queen Sigrid", 576, "What? But it's a great anthem, I composed it myself!<br>Listen!"],
    ["Queen Sigrid", 608, "''You're stupid, we're the best,<br>Etceteria beats the rest!<br>and Queen Sigrid is very pretty,<br>King Vargas is a fool, hey, nonny-nonny!''"],
    ["player", 588, "I'm afraid he insisted, Your Majesty."],
    ["Queen Sigrid", 610, "Well, it can't be helped I suppose..."],
    ["Queen Sigrid", 577, "You'll have to find a bard to write a new one though.<br>And there isn't a bard to be had for love nor money in<br>Etceteria."],
    ["player", 588, "I'll see what I can do, Your Majesty."],
  ]],
  ["Brand, a new anthem", [
    ["player", 589, "I need someone to compose a new anthem for<br>Etceteria."],
    ["Prince Brand", 568, "You've come to the right bard! I'll write one for you<br>immediately!"],
    ["player", 592, "You can take your time, really..."],
    ["Prince Brand", 567, "No problem, I'm already done! Here, listen!"],
    ["Prince Brand", 608, "'Etceteria, Etceteria,<br>Oh what a great country it is,<br>Etceteria, Etceteria,<br>So I wrote a song about it.'"],
    ["Prince Brand", 606, "'It's somewhere in the sea, And it looks very nice, If it<br>weren't for your ancestors, It wouldn't be there at all,'"],
    ["Prince Brand", 607, "'And when things aren't going too well, We sing this<br>lovely song, And then we'll all feel so much better, It<br>won't take very long.'"],
    ["Prince Brand", 567, "Here's a copy, you can keep it!"],
    ["player", 592, "...that's lovely, thanks."],
    ["Prince Brand", 567, "Don't mention it, sir."],
  ]],
  ["Ghrim, the anthem", [
    ["Advisor Ghrim", 592, "Greetings, Sir."],
    ["player", 611, "I got Prince Brand to compose a new Etceterian<br>anthem for me, but it's awful!"],
    ["Advisor Ghrim", 593, "Oh dear. Well, that is only to be expected. May I see<br>it, please?"],
    ["player", 588, "Here you go."],
    ["Advisor Ghrim", 592, "Hmm, yes...allow me to make a few adjustments."],
    ["Advisor Ghrim", 593, "There you go, Sir. Are there any other matters in<br>which I may be of assistance?"],
    ["player", 554, "How do I make peace with Etceteria?"],
    ["Advisor Ghrim", 592, "You should get another copy of the anthem."],
  ]],
  ["Sigrid, the good anthem", [
    ["Queen Sigrid", 562, "Hello. Have you found a new anthem yet?"],
    ["player", 588, "Yes, Your Majesty."],
    ["Queen Sigrid", 588, "Let's see now..."],
    ["Queen Sigrid", 608, "'Etceteria, Etceteria,<br>Of our country we are proud!<br>Etceteria, Etceteria,<br>Let all sing its name out loud!'"],
    ["Queen Sigrid", 608, "'Rising high above the water,<br>The jewel of the North!<br>Our mothers and our fathers,<br>To build this land came forth!'"],
    ["Queen Sigrid", 608, "'And in the times of darkness,<br>Sing praises of our land!<br>And in our hearts we can be sure,<br>Our victory is at hand!'"],
    ["Queen Sigrid", 567, "Why, this is quite good! I'm surprised!"],
    ["Queen Sigrid", 569, "Here is a treaty declaring what we've mutually agreed<br>to. I've already signed, so all it needs is King Vargas'<br>signature and it'll be official."],
  ]],
  ["Vargas, the treaty", [
    ["player", 588, "Your Majesty."],
    ["King Vargas", 555, "How are you getting on, {name}? Have you convinced<br>Sigrid yet?"],
    ["player", 588, "I have here a treaty awaiting your signature."],
    ["King Vargas", 590, "I doubt I will be able to hold an ordinary pen well<br>enough to sign the treaty. You will have to find a pen<br>large enough for me to hold."],
    ["player", 588, "Never mind."],
  ]],
  ["Derrik, the nib", [
    ["Derrik", 592, "Good day, Sir. Can I help you with anything?"],
    ["player", 554, "I have a slightly strange request..."],
    ["player", 590, "The King needs to sign a treaty, but is unable to<br>because he lacks a pen large enough for him to hold.<br>Could you make me a nib of the right size?"],
    ["Derrik", 554, "Hm... I may be able to manage that. What sort of size?"],
    ["player", 588, "About the size of a helm should do it."],
    ["Derrik", 588, "All right, but I'll need an iron bar to make it from."],
    ["player", 567, "I have one here."],
    ["Derrik", 588, "Good. Just a minute..."],
    ["Derrik", 567, "Here you go! One giant pen nib!"],
  ]],
  ["Vargas, the pen", [
    ["player", 588, "Your Majesty."],
    ["King Vargas", 555, "How are you getting on, {name}? Have you found me<br>a pen yet?"],
    ["player", 588, "Here it is, Your Majesty."],
    ["King Vargas", 568, "Excellent! And now, with a flourish, I sign the end of<br>the rivalry between our two proud kingdoms!"],
    ["King Vargas", 555, "Now, how's it going with my daughter, will they accept<br>you as regent?"],
    ["player", 567, "She will, your Majesty."],
    ["King Vargas", 567, "Excellent, excellent."],
    ["King Vargas", 590, "Ghrim tells me that the population is not yet very<br>supportive of the idea of having you as ruler. You<br>should try to gain their support."],
    ["player", 588, "Never mind."],
  ]],
  ["Vargas, the end", [
    ["player", 588, "Your Majesty."],
    ["King Vargas", 568, "Ghrim tells me that the population would be glad to have<br>you as a ruler."],
    ["King Vargas", 568, "I see no reason to delay your regency any further.<br>Ghrim, please proceed with the ceremony."],
    ["Advisor Ghrim", 593, "Yes, Your Majesty, I will proceed at once.<br>Ahem..."],
    ["Advisor Ghrim", 595, "We are gathered here today to witness the rise of a<br>new hero to the regency of the Kingdom of Miscellania,<br>to continue the work of our great King Vargas who is<br>unfortunately now no longer able to rule."],
    ["Advisor Ghrim", 594, "By the powers invested in me by the Miscellaneous<br>Constitution, I declare thee, {name}, to be the new<br>Regent of this fair kingdom."],
    ["Advisor Ghrim", 593, "May you bring success and prosperity to Miscellania<br>and to all of its people."],
    ["player", 554, "...is that all?"],
    ["King Vargas", 568, "That is all. I wish you luck as Regent. Speak to Ghrim<br>if you require assistance."],
  ]],
];
const TEXT_CHILD = 6;
const HEAD_WIDGETS = { 217: (217 << 16) | 2, 231: (231 << 16) | 2 };

before(setup);
after(() => h.teardown());

/** Notes every box's speaker, head and words as the client gets them. */
function listen(f) {
  const sender = f.player.getPacketSender(), heads = new Map(), animate = sender.sendInterfaceAnimation;
  sender.sendInterfaceAnimation = function (target, animation) {
    heads.set(target, animation?.getId?.() ?? animation);
    return animate.apply(this, arguments);
  };
  const sent = sender.sendString, texts = new Map();
  sender.sendString = function (text, target) {
    texts.set(target, text);
    return sent.apply(this, arguments);
  };
  return () => {
    const line = h.shown(f), group = box(f)[0];
    if (!line || !HEAD_WIDGETS[group]) return null;
    return [line.who === "PLAYER" ? "player" : line.who, heads.get(HEAD_WIDGETS[group]), rows(texts.get((group << 16) | TEXT_CHILD))];
  };
}

/** The rows the client draws a sent text on: live breaks its text with <br>, ours leaves a wide line to the client. */
const rows = (text) => h.core.ChatTextLayout.wrap(text).join("<br>");
const words = (text) => text.replace(/<br>/g, " ").replace(/\s+/g, " ").trim();

test("the whole route has the recorded words, rows and heads, and reads every head and box the quest has", async (t) => {
  // The name is rolled otherwise, and nearly half of the names move a word to another row: this one keeps the recorded rows.
  const attributes = { "quest.fremennik_trials.name": 1 };
  const f = actor(t, { at: GUARD.at, items: [FLOWERS, SHORTBOW, GOLD_RING, IRON_BAR, LOGS], attributes }), note = listen(f), npcs = new Map();
  const asked = { player: f.player, name: null };
  h.PM.emitCustomEvent("fremennik-trials:name", asked);
  const left = RECORDED.map(([label, lines]) => [label, lines.map(([who, head, text]) => [who, head, text.replace("{name}", asked.name)])]);

  const read = [];
  h.PM.createApi("ThroneOfMiscellaniaHeads").onCustomEvent("npc-dialogue:line", (event) => { if (event.player === f.player) read.push(event); });

  const go = (place) => {
    if (!npcs.has(place)) npcs.set(place, h.spawn(f, place.npc, place.by));
    f.player.moveTo(new h.core.Location(...place.at));
    h.ticks(f, 3);
    return npcs.get(place);
  };
  /** Plays what is on screen, then finds it among the recorded talks of that label. */
  async function hear(label, picks) {
    const heard = [], answers = left.filter(([other]) => other === label).flatMap(([, lines]) => lines.map(([, , text]) => words(text)));
    f.picks = picks ?? [];
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
    do {
      const line = note(), menu = h.shown(f);
      if (line) heard.push(line);
      if (menu?.who === "menu" && !f.picks.length && !picks) f.picks = menu.text.split("|").filter((option) => answers.includes(option));
    } while (await step(f));
    const index = left.findIndex(([other, lines]) => other === label && lines[0][2] === heard[0]?.[2]);
    assert.ok(index >= 0, `${label}: ${JSON.stringify(heard[0])}`);
    const [[, lines]] = left.splice(index, 1);
    assert.deepEqual(heard, lines, label);
    if (h.shown(f)) { f.player.getPacketSender().sendInterfaceRemoval(); h.tick(f); }
  }
  const talk = async (label, place, picks) => { await h.talk(f, go(place)); await hear(label, picks); };
  const give = async (label, itemId, picks) => { await useOn(f, go(ASTRID), itemId, slots(f).indexOf(itemId)); await hear(label, picks); };
  const emote = async (label, slot) => { go(ASTRID); await send(f, widget(216, 2, { slot })); await hear(label); };

  await talk("the guard", GUARD);
  await talk("Vargas, the start", VARGAS, ["Yes.", HEIR]);
  await talk("Astrid, the introduction", ASTRID);
  for (let i = 0; i < 3; i++) await talk("first set", ASTRID);
  await give("the flowers", FLOWERS, ["Yes"]);
  await emote("the dance", 12);
  await talk("Astrid, the formal introduction", ASTRID);
  for (let i = 0; i < 3; i++) await talk("second set", ASTRID);
  await give("the bow", SHORTBOW, ["Yes"]);
  await talk("Astrid, after the bow", ASTRID);
  for (let i = 0; i < 3; i++) await talk("third set", ASTRID);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // the first of her two answers to a kiss, the recorded one
  await emote("the kiss", 17);
  Math.random = random;
  await give("the ring", GOLD_RING, ["Yes", "Yes"]);
  await talk("Sigrid, for peace", SIGRID);
  await talk("Vargas, her terms", VARGAS, ["Never mind."]);
  await talk("Sigrid, the old anthem", SIGRID);
  await talk("Brand, a new anthem", BRAND);
  await talk("Ghrim, the anthem", GHRIM, ["How do I make peace with Etceteria?"]);
  await talk("Sigrid, the good anthem", SIGRID);
  await talk("Vargas, the treaty", VARGAS, ["Never mind."]);
  await talk("Derrik, the nib", DERRIK, ["I have a slightly strange request..."]);
  const slotOf = (id) => slots(f).indexOf(id);
  await h.dispatch(f, { type: "inventory_use_on", slot: slotOf(NIB), itemId: NIB, target: { kind: "inventory", slot: slotOf(LOGS), id: LOGS } });
  await talk("Vargas, the pen", VARGAS, ["Never mind."]);
  h.PM.emitCustomEvent("miscellania:set-approval", { player: f.player, value: 96 });
  await talk("Vargas, the end", VARGAS);
  assert.deepEqual([left.length, h.stage(f)], [0, 100]);
  const kept = Object.entries(DATA).flatMap(([variant, { heads = {}, boxes = {} }]) => [heads, boxes].flatMap((table) =>
    Object.entries(table).flatMap(([who, lines]) => Object.keys(lines).map((line) => [variant, who, line].join("|")))));
  // A head is kept by the words as they are said, the player's name left open.
  const played = new Set(read.map(({ playing, step, text, definition }) => {
    const who = typeof step.player === "string" ? "player" : step.speaker ?? definition.getName();
    const said = formatPlayerText(text, f.player);
    return [playing.variant, who, (step.player ?? step.text).includes("[Fremennik name]") ? said.replace(asked.name, "[Fremennik name]") : said].join("|");
  }));
  assert.deepEqual(kept.filter((key) => !played.has(key)), []);
});

/** What the lines on screen are sent with, by a player at `talk`. */
async function spoken(t, talk, change = () => {}) {
  const f = actor(t, { ...talk, attributes: { "quest.fremennik_trials.name": 1, ...talk.attributes } }), note = listen(f), shown = [];
  change(f);
  await start(f, talk);
  do shown.push(note()); while (await step(f));
  return shown.filter(Boolean);
}
const heads = async (t, talk) => new Map((await spoken(t, talk)).map(([, head, text]) => [words(text), head]));

test("a head stays with the talk and the words it was recorded in", async (t) => {
  const DEFAULT = 589, pen = TALKS["Vargas, the pen"];
  const signed = async (partner) => {
    const said = await heads(t, { ...pen, attributes: { "throne-of-miscellania:partner": partner } });
    return [...said].filter(([text]) => / accept you as regent\?$| will, your Majesty\.$/.test(text));
  };
  assert.deepEqual(await signed(0), [["Now, how's it going with my daughter, will they accept you as regent?", 555], ["She will, your Majesty.", 567]]);
  assert.deepEqual(await signed(1), [["Now, how's it going with my son, will they accept you as regent?", DEFAULT], ["He will, your Majesty.", DEFAULT]]);
  const after = await heads(t, { ...SIGRID, stage: 100, picks: [] });
  assert.ok(after.size > 0);
  for (const [text, head] of after) assert.equal(head, DEFAULT, text);
  const head = (stage) => {
    const event = { player: actor(t, { at: GUARD.at, stage }).player, npcId: SIGRID.npc, step: { player: "Er, I..." }, text: "Er, I...", definition: { getName: () => "Queen Sigrid" },
      playing: { page: "Throne of Miscellania", variant: "negotiating-the-peace-deal-with-queen-sigrid-talking-to-queen-sigrid" } };
    h.PM.emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  assert.deepEqual([head(20), head(100)], [575, undefined], "none after the quest");
});

/** Lines with other forms than the recorded "sir": the talk, the recorded head, and the words as drawn with each of the pronouns. */
const FORMS = [
  [TALKS["Astrid, the introduction"], 588, ["Good day, sir.", "Good day, madam.", "Good day."]],
  [TALKS["Astrid, the formal introduction"], 555, [
    "You are perhaps a more interesting person than I first<br>took you for, sir...", "You are perhaps a more interesting person than I first<br>took you for, madam...",
    "You are perhaps a more interesting person than I first<br>took you for...",
  ]],
  [TALKS["Astrid, the formal introduction"], 554, ["Then may I call you Baldar, sir?", "Then may I call you Baldar, madam?", "Then may I call you Baldar?"]],
  [MORE_TALKS["Brand, a new anthem"], 567, ["Don't mention it, sir.", "Don't mention it, madam.", "Don't mention it, dear."]],
  [TALKS["Ghrim, the anthem"], 592, ["Greetings, Sir.", "Greetings, madam.", "Greetings."]],
  [TALKS["Ghrim, the anthem"], 593, [
    "There you go, Sir. Are there any other matters in<br>which I may be of assistance?", "There you go, madam. Are there any other matters in<br>which I may be of assistance?",
    "There you go. Are there any other matters in which I<br>may be of assistance?",
  ]],
  [TALKS["Derrik, the nib"], 592, ["Good day, Sir. Can I help you with anything?", "Good day, Madam. Can I help you with anything?", "Good day, . Can I help you with anything?"]],
];

test("a head recorded with \"sir\" is not lent to the other forms of a line", async (t) => {
  for (const pronouns of [0, 1, 2]) for (const talk of new Set(FORMS.map(([of]) => of))) {
    const said = await spoken(t, talk, (f) => f.player.getAppearance().setPronouns(pronouns));
    const lines = FORMS.filter(([of]) => of === talk).map(([, recorded, forms]) => [forms[pronouns], pronouns === 0 ? recorded : 589]);
    for (const [text, head] of lines) assert.deepEqual(said.filter(([, , row]) => row === text).map(([, shown]) => shown), [head], `${text} in ${JSON.stringify(said)}`);
  }
});

test("a greeting gives a player without a Fremennik name none", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const NAME = "quest.fremennik_trials.name", CLOCK = "potions:paused-at";
  const saved = (f) => ({ ...PlayerSave.fromPlayer(f.player).attributes, [CLOCK]: 0 });
  const greetings = [
    ...["Sigrid", "Brand", "Astrid", "Ghrim"].map((who) => MORE_TALKS[`${who}, before the quest`]), { ...DERRIK, picks: [] },
    TALKS["Astrid, the introduction"], MORE_TALKS["Brand, a new anthem"], TALKS["Ghrim, the anthem"], TALKS["Sigrid, the good anthem"], TALKS["Derrik, the nib"],
  ];
  for (const talk of greetings) {
    const f = actor(t, talk);
    f.player.setAttribute(NAME, 0);
    const had = saved(f);
    await start(f, talk);
    assert.deepEqual([f.player.getAttribute(NAME), saved(f)], [0, had], h.shown(f).text);
  }
  // Main's own roll, as a line says the name, still finds the recorded head.
  const said = await spoken(t, { ...TALKS["the guard"], attributes: { [NAME]: 0 } });
  const [, head, text] = said.find(([, , row]) => row.startsWith("My name is "));
  assert.equal(head, 588, text);
});
