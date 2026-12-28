// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-chat-heads.test.cjs
//
// The chat heads of In Aid of the Myreque as public recordings show them (docs/quests/in-aid-of-the-myreque/README.md lists the
// recordings). The expected heads are written out here from the recordings, not read from the data. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, send, widget, each, STAGE, VARBIT } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
const { TALKS, open } = require("./helpers/in-aid-of-the-myreque-talks.cjs");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;

before(setup);
after(h.teardown);

/** Speaker -> chat-head animation -> the lines a recording shows with it. */
const HEADS = {
// <heads>
  "Aurel": {
    555: [
      "Perhaps you would consider helping to fix up my general store. It certainly could do with sorting out.",
    ],
    567: [
      "Oh, that's very kind of you!",
    ],
    568: [
      "Hey, you've done such a great job for me. Would you consider helping us fix up the bank as well?",
      "Hi there. You've done a good job on my store! It's starting to look great!",
      "Wow, that's fantastic. Well done! You're doing a great job.",
    ],
    569: [
      "Hey it's the hero! Thank you so much for saving us from Gadderanks. And the town is looking lovely as well. You've done a great job!",
      "Not as far as I know. We have some basic amenities now which is so very useful and we're all incredibly grateful to you.",
    ],
    570: [
      "I've never really seen or known a hero before, so I have nothing to compare one to, but I suspect in most people's judgement, you would be one! I for one am very pleased to have met you.",
    ],
    572: [
      "Hey there! Gadderanks dropped this warhammer, I guess it belongs to you now!",
    ],
    573: [
      "So much? That's cheap! The adventurer I bought it from wanted twice as much but I managed to knock him down to a reasonable price.",
    ],
    588: [
      "It's just perfect. Thanks so much for your efforts.",
      "Very well.",
      "I'm Aurel, the village store owner.",
      "A good deal I'm sure!",
      "Thanks for your business!",
      "I need 3 tinderboxes, 10 mackerel and 10 bronze axes.",
      "Oh, that's good to know.",
      "There you go. You can put them in that.",
    ],
    589: [
      "Oh, not much really. We're all still hiding from the vampyres and eking out a living from this terrible place.",
      "Hopefully soon we'll be strong enough to make the journey across the Salve.",
      "Hmm, how careless of you! However, you're in luck! Someone found it earlier and sold it to me.",
      "Now I can pass the hammer back to you for the remarkably cheap price of 3000 gold coins. Deal?",
      "So that means you can't have it then! Come back when you have 3000 coins.",
      "Well you could stock the store for us. We'd really start looking like a town then.",
    ],
    590: [
      "Please can you fix the roof, then the walls. Once that's done, come and have a chat with me regarding the stores stock.",
    ],
  },
  "Cornelius": {
    567: [
      "I'd best go and get changed now...",
    ],
    568: [
      "Hey it's you! You're doing a great job with the town! It's really getting a lot better!",
    ],
    576: [
      "Me? Why, I guess I could... Yes, in fact, I'm sure I could!",
    ],
    589: [
      "It would be good if you could fix the bank up. I'd suggest starting with the bank booth first.",
    ],
    590: [
      "Well, the bank is all fixed now, but it isn't going to serve people all on its own. You'll have to recruit someone!",
    ],
  },
  "Drezel": {
    556: [
      "I assume he's made suggestions that Ivandis isn't actually buried in this temple? If he has made such a claim, it's not something I'm prepared to talk about.",
    ],
    577: [
      "Hmmm, how can I say this diplomatically. Veliaf is a good leader, but perhaps he shouldn't be voicing ideas about religious history.",
    ],
    588: [
      "And you know I would do anything to help those people.",
    ],
    589: [
      "I have told you all I know. That is as much as I, or anyone, can do.",
      "Well done for bringing Ivan to the temple, [player name]. He will be much safer here.",
      "What little information there is, is probably already known to you.",
      "Why would I need to? You'd have me dig up their blessed remains? For what?",
    ],
    590: [
      "If you don't mind me saying, that is a bit of a redundant question. All of the Seven Priestly Warriors are buried here, including Ivandis.",
      "Indeed it does my friend. But thanks to you and the Myreque, we have at least the hope of finding salvation in this dark and oppressive land.",
      "Rumours come from all kinds of places. They are rarely true. I am sorry to be so blunt, but I'm offended that you challenge me on this.",
    ],
    591: [
      "I know that it is built on the site where the Seven Priestly Warriors defended Misthalin against the evil vampyres. I also know that their sanctified and holy remains rest peacefully beneath us.",
    ],
    611: [
      "Very well, but there is only so much I can do. Remember that I am still a priest of Saradomin.",
    ],
    613: [
      "I know not if it will help, but please take this key. It will allow you access to a secret library here in the mausoleum. In there you may find what you're looking for, but I pray you never reveal this to me.",
    ],
  },
  "Florin": {
    568: [
      "Blimey, did you see that? [He/She] put some food in the chest for us! [He/She]'s probably not after anything!",
    ],
    615: [
      "And as for food, why we've barely got enough to feed ourselves. So you ain't having none!",
      "Get out of it! You ain't comming in here to get our blood or our food!",
      "Hey! Don't try to sweet talk me. I know you want something! But we got nothing! Nothing!",
    ],
    616: [
      "What blood we've got, we're keeping for ourselves! You can tell that stinking Vanstrom to go suck a cow's udder!",
    ],
  },
  "Gabriela": {
    596: [
      "It's Gadderanks! He's found us!",
    ],
  },
  "Gadderanks": {
    568: [
      "I bet you could pay twice as much as the others before passing out!",
    ],
    569: [
      "Now I should be able to make my blood tithe quota... especially after you pay your tithe. You look like an incredibly fit specimen!",
      "Oh happy days! It's so good we found all these specimens here! If it hadn't been for some good soul lighting that furnace, we'd have never come down here!",
    ],
    575: [
      "But Burgh de Rott is abandoned.",
    ],
    590: [
      "It's too late for me *cough*. Though with what I've told you *cough*, perhaps you can find a way to *cough* bring light to Morytania.",
    ],
    598: [
      "My lord... We've finished our latest round of tithing. I'm afraid we haven't been able to collect the desired amount.",
    ],
    605: [
      "Ha! We'll see about that!",
    ],
    610: [
      "*cough*",
      "Please, where should I get the remainder from?",
      "You... You do?",
    ],
    611: [
      "But... you don't understand. I just didn't want my family... I wanted to keep them safe.",
      "Canifis is delivering more than expected but that still isn't sufficient.",
      "Mort'ton is just a dead town, full of afflicted. Lord Malak was so ill when he drank of them last time.",
      "My lord Vanstrom, there are precious few human settlements left worth collecting tithes from.",
      "Thank you. I have some information which may help you...",
      "Then... will you do me a favour? Please, try to save them. Please! I beg you!",
    ],
    613: [
      "They fear some things. Silver dust and garlic to name a couple. Also outlawed are *cough* -ralander and *cough* -ders eggs. The potion which you make with them is also forbidden.",
    ],
    615: [
      "I've had enough of you poking your nose in here! If you think you can stop us, go ahead!",
    ],
  },
  "Ivan Strom": {
    568: [
      "Ohh delicious, some food! I'll keep that for the trip. I could carry another [number] bits of food.",
      "Ohh delicious, some food! I'll keep that for the trip. I'm totally stocked up with food now, thanks!",
    ],
    588: [
      "Very well. I'm ready, lead the way.",
    ],
    589: [
      "Hey there. I hear you're going to be taking me to the temple.",
      "Many thanks friend, I shall endeavour to wield it as bravely as Veliaf and yourself!",
    ],
    590: [
      "Many thanks for bringing me safely to the temple. I'm going to rush on ahead as I'm eager to get out of these muddy clothes.",
    ],
  },
  "Player": {
    554: [
      "How do you like your town?",
      "What's happening around here?",
      "Is there anything I can do to help out?",
      "Why does the hammer cost so much?",
      "And you want me to scout the place out?",
      "I see. And you'd like me to look into this?",
      "Likewise. So, what happens now?",
      "So, you're sure that Ivandis is buried here then?",
      "What do you know about the history of this temple?",
    ],
    555: [
      "Have you checked that then? Have you seen their remains with your own eyes?",
      "Is there somewhere that I might get more information on Ivandis?",
      "The priest at Paterdomus? Yes, I've helped him out before.",
      "What on earth makes you think I want your food or your blood?",
      "Yes, it seems to be getting more dangerous in Morytania doesn't it?",
    ],
    567: [
      "I have brought you the Rod of Ivandis!",
      "I'm happy to help!",
    ],
    575: [
      "But you don't even know what he said about Ivandis.",
    ],
    588: [
      "You're more than welcome.",
      "What do you do here?",
      "I've lost Gadderanks' Warhammer.",
      "No thanks, I'll leave it. 3000 coins is too much to pay.",
      "Can you open the shop for me please?",
      "But I don't have 3000 coins on me?",
      "Oayk, I'll pay 3000 coins for the hammer.",
      "Are there any 'out of the way' places here?",
      "Do you fancy the job?",
      "He has indeed.",
      "Hey there, I'm finished with my project at the inn.",
      "Hmm, sounds interesting.",
      "I can probably look into it.",
      "I know. So please, help me as much as you can.",
      "I'd best be off.",
      "I'd like to help fix up the town.",
      "I'll get it done.",
      "I'll see what I can dig up.",
      "I'll take a look.",
      "I'm sure I can manage that.",
      "Okay, goodbye.",
      "Seems like a wise move. What part do I play?",
      "Sure.",
      "Thank you, Drezel.",
      "Thanks.",
      "That could work. Thanks.",
      "That's right. We should get going soon.",
      "Veliaf told me about Ivandis.",
      "What do you need?",
      "What needs fixing?",
      "What should I do now?",
      "What stock do you need?",
      "What's going on here?",
      "Yeah, but I've only fixed the roof and the walls.",
      "You might find this sickle helpful on our travels.",
    ],
    589: [
      "I have. The cellar of the inn here should work perfectly.",
      "Not a problem. I need to chat to Drezel about some things. I'll see you later.",
      "Phew! Thanks for your help Veliaf. It sure was good of you to turn up.",
      "So where did this rumour that he's buried elsewhere come from then?",
      "Take it easy Gadderanks. Let's see if we can sort you out.",
      "The lives of those pitiful few left in Morytania could rest on this!",
    ],
    590: [
      "Hey. Veliaf says it's time to head down to the new hideout in Burgh de Rott. Could you let Radigad know as well? I'm taking Ivan to Paterdomus.",
      "So you have no further information on him that could possibly help me? Anything you know might be of use in freeing the poor people of Morytania.",
      "Somewhere where myself and a couple of friends could hold up for a while without attracting any vampyre attention?",
    ],
    611: [
      "Yes, I do. I understand that you wanted to feel strong, but you took the wrong side.",
      "You don't look too well, Gadderanks. Against my better judgement, I feel sorry for you.",
      "You have my word. If we find them, we'll take care of them.",
    ],
    612: [
      "You need to take a second and think of them then. Think of why you did this in the first place. All of that will count for nothing if you don't help us!",
    ],
    614: [
      "I don't have any intentions of paying a blood tithe!",
    ],
  },
  "Polmafi Ferdygris": {
    588: [
      "Okay. Thanks for letting me know. I'll tell Radigad.",
    ],
    589: [
      "Don't worry, I'm just getting my stuff together before leaving. Good luck with your trip to the temple.",
    ],
  },
  "Razvan": {
    554: [
      "Hey, we're all wondering what you put in that chest...",
    ],
    555: [
      "Perhaps you'd consider fixing up the general store. Go and have a chat with Aurel if you want more details.",
    ],
    557: [
      "Hey, what did you put in that chest? Is it something tasty, like a nice cooked snail? Or perhaps a well matured piece of cheese with some fresh bread? Ohhh, I bet it's dead tasty...",
    ],
    567: [
      "Oh, that's very kind of you!",
    ],
    568: [
      "Hello there. Thank you so much for all of your work so far. We all really appreciate it.",
      "It's really good of you to put something in that chest for us!",
    ],
    588: [
      "How do you mean, 'out of the way'?",
      "Oh, that's good to know.",
    ],
    589: [
      "Ah, right, I know what you mean. Hmm, let's think now...",
      "Listen, if you do decide to join us here, we'll expect you to contribute. You know, help to fix things up a bit.",
      "The cellar itself is probably filled with rubble as well. But you may be able to do something with it.",
    ],
    590: [
      "Well, there's the inn. You could look there I suppose. The cellar would have been useful, but the trapdoor down to it is covered with rubble from a broken wall.",
    ],
    591: [
      "You've already done quite a lot and we're all super grateful. That said, I overheard someone saying how great it would be if the old furnace were up and working again.",
    ],
  },
  "Vamp Juvinate": {
    567: [
      "There's that tasty morsel Ivan! Time for some food...",
    ],
  },
  "Vampyre Juvinate": {
    568: [
      "We're getting some delicious blood tithes from these sacks of food. Yum!",
    ],
  },
  "Vanstrom Klause": {
    588: [
      "Gadderanks.",
      "I hope she stays that way.",
      "I saw your wife today, Gadderanks. She's well.",
    ],
    589: [
      "I couldn't care less for your problems Gadderanks. Just do the job you've been appointed to do.",
      "It seems you have a fresh appointment, Gadderanks. I hope there will be no more delay.",
      "No. Burgh de Rott was abandoned. That is clearly no longer the case.",
      "Wait... Do you smell that? Smoke. It's coming from Burgh de Rott.",
    ],
  },
  "Veliaf": {
    555: [
      "Don't mention it. Have you had any luck with finding us a new hideout?",
    ],
    569: [
      "Excellent! Now, I must return to the Hollows. Please, meet me there so we can arrange getting everyone down here safely.",
    ],
    616: [
      "Huh, it looks like Gadderanks is still alive. Perhaps he's ready to give us some information before he meets his maker.",
    ],
  },
  "Veliaf Hurtz": {
    554: [
      "Do you know of Drezel?",
    ],
    556: [
      "If you've met Drezel, then I've no doubt that he's told you the tale of the Seven Priestly Warriors who blessed the Salve and saved Misthalin.",
    ],
    567: [
      "Very impressive. Good work.",
    ],
    568: [
      "Be sure to take a weapon of silver with you. You'll find it of great use if vampyres attack. Good luck to you.",
    ],
    570: [
      "Ah, excellent. Well Drezel is an old friend and he's agreed to do us a favour. Ivan is too young and inexperienced to be out here with us. He also aspires to be a priest himself.",
    ],
    571: [
      "I... I don't believe it! You've really done it!",
    ],
    573: [
      "Well [player name], you have certainly excelled yourself in this task. I believe you may soon be true Myreque material.",
    ],
    588: [
      "Well met, [player name].",
      "Well met, friend. Glad you made it back in one piece.",
      "Well met. How's it going?",
    ],
    589: [
      "Before you go, do you mind telling Polmafi and Radigad that it's time for us to depart.",
      "Thank you. There's something else I could use your help with as well.",
    ],
    590: [
      "Drezel has agreed to take him in and train him. Once he is older and wiser, he can rejoin our fight as a spiritual advisor.",
      "If you could, my friend, you would have my gratitude. Drezel will likely know more, though I find he isn't always forthcoming where rumours are involved.",
      "Myself, Polmafi and Radigad will soon be heading down to Burgh de Rott. While we do so, I'd appreciate it if you could escort Ivan to Paterdomus.",
      "Now that our base of operations is no longer safe, we're going to need to relocate before the vyrewatch descend on us.",
    ],
    591: [
      "Exactly. Head down to Burgh de Rott and see if you can find a suitable place for our new hideout. While you're there, do what you can to forge a good relationship with the townspeople.",
      "I'm sure you've noticed by now that our weapons have limited use against the vampyres. Even weapons made of silver only go so far. If we're to have any hope of beating their kind, we'll need to address this problem.",
      "To the south of Mort'ton there's an old town known as Burgh de Rott. The place was abandoned but I hear some escapees from Meiyerditch have made their home there.",
      "Well I have heard rumour that one of these warriors, a man called Ivandis Seergaze, used a weapon of great power against the vampyres. I have also heard that he isn't actually buried at Paterdomus with the others.",
    ],
  },
  "Wiskit": {
    610: [
      "They're draining my blood, that's what they're doing!",
    ],
  },
// </heads>
};

const plain = (text) => String(text).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
/** "[He/She]", "[number]": what the game fills in. */
const pattern = (text) => new RegExp(`^${plain(text).replace(/[.*+?^${}()|\\]/g, "\\$&").replace(/\[[^\]]*\]/g, ".+?")}$`);
const EXPECTED = Object.entries(HEADS).flatMap(([speaker, heads]) => Object.entries(heads).flatMap(([head, lines]) =>
  lines.map((text) => ({ player: speaker === "Player", head: Number(head), text, pattern: pattern(text) }))));
const expected = (player, text) => EXPECTED.find((line) => line.player === player && plain(line.text) === text)
  ?? EXPECTED.find((line) => line.player === player && line.pattern.test(text));

/** Talks of these tests alone: the town between the inn and the store, Ivan's full pack, and Aurel once the quest is over. */
const MORE = {
  "Aurel after the quest": [{ stage: STAGE.COMPLETE, at: [3516, 3241, 0], items: () => [h.core.ItemIdentifiers.GADDERHAMMER] }, { npc: 4445, clickType: 1 }, []],
  "Aurel without a coin for the hammer": [{ stage: STAGE.COMPLETE, at: [3516, 3241, 0] }, { npc: 4445, clickType: 1 }, []],
  "Aurel after the quest, the hammer lost": [{ stage: STAGE.COMPLETE, at: [3516, 3241, 0], items: () => [[h.core.ItemIdentifiers.COINS, 3000]] }, { npc: 4445, clickType: 1 }, []],
  "a townsperson after the cellar": [{ stage: STAGE.CELLAR_CLEARED, at: [3484, 3242, 0] }, { npc: 4468, clickType: 1 }, []],
  "Polmafi, told already": [{ stage: STAGE.MEMBERS_TOLD, at: [3512, 9841, 0], vars: { [VARBIT.BLOOD_TITHE]: 3 } }, { npc: 9628, clickType: 1 }, []],
  "more food than Ivan can carry": [{ stage: 300, at: [3512, 9841, 0], items: () => [h.core.ItemIdentifiers.SALMON], vars: { [VARBIT.BLOOD_TITHE]: 3, [VARBIT.IVAN_FOOD]: 15 } },
    () => ({ use: h.core.ItemIdentifiers.SALMON, npc: 9630 }), []],
  "the townspeople's three greetings about the chest": [{ stage: STAGE.LET_IN, at: [3484, 3242, 0] }, { npc: 4468, clickType: 1 }, []],
};

/** Notes the head each chatbox line is sent with. */
function noteHeads(player) {
  const sender = player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  player.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { player.heads[uid] = animation; return animate(uid, animation); };
}

const STORE = [3514, 3240, 0], TITHE = { [VARBIT.BLOOD_TITHE]: 1 };
const own = (f, id) => [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === f.player && npc.getId() === id);
const click = (f, npc) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
const beside = (f, id) => h.spawn(f, id, [f.player.getLocation().getX() + 1, f.player.getLocation().getY(), 0]);
const useOn = (f, itemId, objectId, x, y) => send(f, { type: "item_on_object", itemId, widgetId: 149 << 16, objectId, x, y,
  slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId) });
async function until(f, done) {
  for (let i = 0; i < 40 && !done(); i++) h.tick(f);
  assert.ok(done(), h.shown(f)?.text ?? JSON.stringify(f.messages.slice(-2)));
}
/** What plays by itself once it is under way: [the player, how it starts, what else it needs as it goes]. */
const alive = (f, id) => own(f, id).filter((npc) => npc.getHitpoints() > 0);
const SCENES = {
  "the food in the chest": [{ stage: 30, at: [3483, 3247, 0], items: () => [h.core.ItemIdentifiers.SALMON] }, (f) => useOn(f, h.core.ItemIdentifiers.SALMON, 12736, 3483, 3246)],
  "Castle Drakan": [{ stage: 210, at: [3526, 3209, 0], items: () => [h.core.ItemIdentifiers.TINDERBOX], vars: { [VARBIT.FURNACE]: 2 } },
    (f) => useOn(f, h.core.ItemIdentifiers.TINDERBOX, 12805, 3527, 3209)],
  "the challenge": [{ stage: 230, at: STORE, vars: { ...TITHE, [VARBIT.GADDERANKS_CHAT]: 1, [VARBIT.JUVINATE_CHAT]: 1 } }, (f) => click(f, beside(f, 4479)), (f) => {
    f.player.setHitpoints(60);
    if (!own(f, 989)[0]) alive(f, 4484)[0]?.setHitpoints(0); // Gadderanks down brings Veliaf
    else for (const id of [4486, 4487]) alive(f, id)[0]?.setHitpoints(0);
  }],
  "Gadderanks' last words": [{ stage: 260, at: STORE, vars: TITHE }, async (f) => {
    await click(f, beside(f, 6218));
    await until(f, () => own(f, 4485)[0]);
    h.ticks(f, 5);
    await click(f, own(f, 4485)[0]);
  }],
  "Ivan's way": [{ stage: 310, at: [3512, 9842, 0], vars: { [VARBIT.BLOOD_TITHE]: 3 } }, async (f) => {
    await click(f, beside(f, 9630));
    await until(f, () => h.shown(f));
    while (h.shown(f)) await h.continueLine(f);
    await send(f, widget(53, 23));
    await send(f, widget(53, 38));
  }, (f) => {
    f.player.setHitpoints(60);
    f.ambushed = (f.ambushed ?? 0) + (alive(f, 4442).length ? 1 : 0);
    if (f.ambushed > 3) for (const juvinate of alive(f, 4442)) { juvinate.setHitpoints(0); juvinate.appendDeath(); }
  }],
};

/** The words of a scene's own box, which has no continue: what was last sent to it. */
function heldLine(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (group !== 231 && group !== 217) return null;
  const sent = f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === ((group << 16) | 6));
  return sent ? { text: sent.args[0] } : null;
}

/** Every line of a scene, each continued as it comes, until nothing more has come for 30 ticks. */
async function watch([config, start, keep], visit) {
  await each(async (t) => {
    const f = actor(t, { ...config, items: config.items?.() ?? [] });
    noteHeads(f.player);
    await start(f);
    for (let quiet = 0; quiet < 30;) {
      const line = h.shown(f);
      if (!line) {
        const held = heldLine(f);
        if (held) visit(f, held);
        keep?.(f);
        h.tick(f);
        quiet++;
        continue;
      }
      quiet = 0;
      if (line.who === "menu") return;
      visit(f, line);
      const before = line.text;
      await h.continueLine(f);
      if (h.shown(f)?.text === before) h.tick(f); // a box without a continue
    }
  });
}

/** Every line of a talk, by every answer of its menus: `visit(line, talker)`. A menu's answer is followed once. */
async function walk(name, talk, visit) {
  const paths = [[]], seen = new Set();
  while (paths.length) {
    const path = paths.shift(), left = [...path];
    await each(async (t) => {
      const f = await open(t, talk, noteHeads);
      for (let i = 0; i < 60 && h.shown(f) && !f.until?.test(h.shown(f).text); i++) {
        const line = h.shown(f);
        if (line.who !== "menu") {
          visit(f, line);
          await h.continueLine(f);
          continue;
        }
        if (left.length) { await h.choose(f, left.shift()); continue; }
        for (const option of line.text.split("|")) {
          const key = `${line.text}: ${option}`;
          if (!seen.has(key)) { seen.add(key); paths.push([...path, option]); }
        }
        return;
      }
    });
  }
}

const met = new Set();
const wrong = [];
/** The head of the line on screen against the recorded one. */
function check(name, f, line) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (group !== 231 && group !== 217) return;
  const player = group === 217, text = plain(line.text), want = expected(player, text);
  if (!want) return;
  const head = f.player.heads[player ? PLAYER_HEAD : NPC_HEAD];
  const asksAurel = player && /^(Aurel's|a lost crate|Cornelius' answer)/.test(name) && text === "What should I do now?";
  if (head !== (asksAurel ? 554 : want.head)) wrong.push(`${name}: ${head}, not ${want.head}: ${text}`);
  met.add(`${player}: ${want.text}`);
}

test("every line of the talks, by every answer, has the head a recording shows", async () => {
  for (const [name, talk] of Object.entries({ ...TALKS, ...MORE })) for (let again = 0; again < (/greetings|stock$/.test(name) ? 12 : 1); again++) {
    await walk(name, talk, (f, line) => check(name, f, line));
  }
  assert.deepEqual(wrong, []);
});

test("every line of the scenes has the head a recording shows", async () => {
  for (const [name, scene] of Object.entries(SCENES)) await watch(scene, (f, line) => check(name, f, line));
  assert.deepEqual(wrong, []);
});

test("no recorded line is left out, and the quest has no other heads", () => {
  assert.deepEqual(EXPECTED.filter((line) => !met.has(`${line.player}: ${line.text}`)).map(({ text }) => text), []);
  const data = require("../plugins/quests/data/in-aid-of-the-myreque-chatheads.json");
  const unlisted = [["npc", false], ["player", true]].flatMap(([kind, player]) => Object.keys(data[kind]).filter((text) => !expected(player, plain(text))));
  assert.deepEqual(unlisted, [], "the quest's own heads are the recorded ones");
});
