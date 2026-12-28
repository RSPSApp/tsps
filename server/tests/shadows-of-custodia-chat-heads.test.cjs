// Run after `yarn build`: node --test tests/shadows-of-custodia-chat-heads.test.cjs
//
// The chat heads and rows of Shadows of Custodia, as its public recordings (docs/quests/shadows-of-custodia/README.md) show them.
// Every talk of the quest is driven with real packets, every plugin and the real transcripts, and each line the client is sent is
// checked against the recorded head, name and rows; a recorded line that no talk sends any more fails too.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs");
const { h, FLAG, LOC, talkTo, click } = X;

const uid = (group, child) => (group << 16) | child;
const NPC = { head: uid(231, 2), name: uid(231, 4), text: uid(231, 6) }, PLAYER = { head: uid(217, 2), text: uid(217, 6) };
/**
 * The chat animation (if_setanim) and the rows sent with each line, read from the recordings and kept apart from the plugin's own
 * data, so that a wrong number there fails here. 55eb9510 t6744-8076, but for the puddle's line, "No thanks.", "As you wish." and
 * the thanks for the bows with the wall done: rsprox.net 3127 t444, t341, t342 and t726. All of them agree on every line they share.
 */
const RECORDED = {
  "player": [
    [555, "Hmm... That's quite a few missing people... Looks like<br>some of these have been here for a while."],
    [555, "I wonder if anyone around here knows more about<br>this..."],
    [554, "Hello there. Do you have a moment to talk?"],
    [554, "Do you know much about the missing people?"],
    [554, "Funny guy by the sea?"],
    [554, "So you don't think it's possible?"],
    [554, "Well, what do you think is happening then?"],
    [554, "No suspicion of anything else?"],
    [575, "Hmm... Thanks for the help, I guess."],
    [554, "About the missing people..."],
    [554, "That's right. What can you tell me about them?"],
    [554, "Is that normal around here?"],
    [554, "The mountains... Right."],
    [555, "Is there anyone else who might be more... invested in<br>the missing people?"],
    [554, "And you don't know who that is?"],
    [555, "I'm investigating the missing people. Do you know<br>anything about them?"],
    [575, "The night people?"],
    [554, "Could that not just be a dog scratching at a post?"],
    [554, "One of the ents then?"],
    [575, "I don't think-"],
    [575, "Okay... I think I'll leave you to it."],
    [589, "Hello there. I was wondering if you could tell me<br>anything about the missing people."],
    [554, "Where do you think they went?"],
    [554, "But you stopped looking?"],
    [575, "I see. Thanks for the information."],
    [554, "Excuse me. I'm looking into the-"],
    [575, "Wait, I-"],
    [588, "But I'm trying to find the missing people!"],
    [590, "Well, I know most of the town has given up on finding<br>them. Most are just dismissing the disappearances,<br>assuming them to have run away or had an accident."],
    [590, "However, there are some who think something more<br>sinister is going on. If that's the case, I intend to find<br>out. I'm [player name] and I promise I'm here to help."],
    [588, "I'm going to try."],
    [555, "First up, what can you tell me about the disappearance<br>of your sons?"],
    [554, "And you didn't notice anything unusual at all?"],
    [554, "The ents?"],
    [555, "I see. Can I look around the house a little and see if<br>there's any clues as to where your sons went?"],
    [588, "Thank you."],
    [556, "That's odd... There are some scratches going up the<br>wall, along with a strange sticky red substance. It's not<br>blood... What is it?"],
    [568, "Interesting... I should see if this is from one of our<br>missing people!"],
    [556, "Yes. Do you recognise this scrap of fabric? I followed a<br>trail of... well, I'm not sure what it is. It led from your<br>home to the river, and this was caught on a plank there."],
    [588, "It means I have a lead."],
    [589, "Up towards the mountains north west of here. It might<br>be dangerous, but I think I can explore further."],
    [589, "It's the least I can do. I'll be back once I've discovered<br>more."],
    [554, "Are you okay? Can you walk?"],
    [589, "That's okay. I should be able to carry him. Now, let's<br>get out of here..."],
    [589, "I was very fortunate. They were in a cave in the<br>mountains, but they weren't particularly far inside."],
    [554, "How are they doing now?"],
    [557, "That's good to hear, though I am still worried as to how<br>they ended up there. It's not really the kind of place<br>someone visits, not to mention that strange substance I<br>found..."],
    [554, "I don't think we can rule it out."],
    [556, "First things first, I need to find out exactly what<br>happened to your sons. Do you think I could ask them<br>about it?"],
    [589, "I'll go and see her. Is there anything else I can be<br>doing to help as well?"],
    [555, "Let's see... I suppose I could take a look at the wall and<br>see if it can be reinforced in some way?"],
    [590, "I'm sure it won't be too much to sort. Right, I'll be<br>back once I've spoken to Captain Ariadna and sorted<br>your wall out."],
    [554, "Good day! I'm here about those missing people."],
    [588, "In a cave up in the mountains."],
    [591, "I'm afraid not, but I intend to ask the boys about them<br>once they've had some time to rest. I'm worried they<br>didn't go up there on their own. There's a chance<br>something might have taken them."],
    [556, "Yes, I must admit, the town doesn't seem very well<br>equipped to deal with this sort of thing. Is there<br>anything I can do to help?"],
    [555, "I'm sure I can step in as your fletcher! New bows, was<br>it?"],
    [555, "Willow... Approachable... Got it! How many did you<br>need?"],
    [567, "I just so happen to have those on hand!"],
    [567, "Absolutely."],
    [554, "So you've got the bows. What now?"],
    [578, "Right... Not quite the solution I was after, but it's a<br>start. I have a wall I need to look at, but then I'll check<br>in with those boys and see if I can find out more about<br>how they ended up in that cave."],
    [555, "Now then... How do we reinforce you? Perhaps some<br>maple logs will do the trick!"],
    [567, "There we go!"],
    [590, "I've helped Captain Ariadna source some new bows to<br>equip the guards a bit better, and your wall is all sorted<br>as well."],
    [554, "So I can speak to them now?"],
    [557, "It's not a problem. I'm just glad you're both okay. If<br>it's alright, I wanted to ask you how you ended up in<br>that cave. I'm hoping it might help me track down the<br>others who are missing."],
    [554, "Antos?"],
    [571, "Where?"],
    [571, "This isn't good. I need to get back there!"],
    [571, "Antos? Are you okay?"],
    [589, "For now, but there could be more. We should get out<br>of here."],
    [588, "It's okay, Antos. The boys are safe."],
    [590, "I'm sorry, Antos. We can't help them now, but at least<br>you and the boys are safe. Come on, let's get you<br>home, before more of those things arrive..."],
    [590, "That cave up in the mountains is full of some strange<br>creatures. They were the ones responsible for the<br>disappearances."],
    [588, "No. At least, no one alive, that is."],
    [554, "Anything I can do to help?"],
    [588, "In that case, good luck with it all."],
    [588, "No thanks."],
    [555, "What do we have here? More of that strange<br>substance. I wonder where it leads..."],
    [578, "Right... Not quite the solution I was after, but it's a<br>start. I guess I'd better go check in with those boys<br>and see if I can find out more about how they ended<br>up in that cave."],
    // The wet fabric scrap's own lines: only rsprox.net 4190 t706-721, a Leagues recording, shows them.
    [554, "Could this be from one of the missing people?"],
    [554, "Should I destroy this?"],
    [555, "It could be evidence of something happening here...<br>Surely it wouldn't be ethical to do this?"],
    [555, "Then again, I wouldn't want to give false hope to those<br>parents if it's actually nothing."],
    [555, "Yet I could still ask them about it, even if I don't have<br>it to hand..."],
  ],
  "Marcus": [
    [588, "I suppose so."],
    [590, "Only what I've heard around the place. That funny<br>guy by the sea keeps suggesting they're being taken in<br>the night, which is absurd really."],
    [590, "He's always going on about strange people coming in<br>the night, but no one would dare do that with the ents<br>around. It's a load of rubbish."],
    [589, "It would take a lot of things happening right before my<br>eyes for me to even consider it."],
    [611, "I think that some of them are accidents. Others might<br>just be leaving."],
    [555, "Like what? Murder? I'm not sure who would want to<br>kill folk around here. We're a tight community."],
  ],
  "Bartender": [
    [555, "Welcome to the Auburn Pub. Are you here to buy a<br>drink?"],
    [554, "Ah, looking to find them, are you?"],
    [590, "Not a lot. Couple of kids that have run into trouble on<br>some adventure no doubt, along with a few adults who<br>decided to slip away in the night."],
    [589, "Well, we're sat between two sets of mountains. Lots of<br>places for accidents to happen."],
    [556, "Well, those posters aren't putting themselves on the<br>notice board. You'll probably want to find whoever put<br>them there."],
    [556, "Some local parents I think, but many faces come in<br>here. I can't keep track of them all. Now, are you<br>going to buy a drink?"],
    [588, "As you wish."],
  ],
  "Ictus": [
    [589, "Not often someone comes out to speak to me. What do<br>you want?"],
    [568, "Oh, yes! Yes indeed! They were taken by the night<br>people!"],
    [569, "Yes! I hear them in the dark. They think they're quiet,<br>but not to me! I can hear them scrape against the<br>wooden walls!"],
    [614, "Does a dog walk on two legs?"],
    [615, "An ent wouldn't go around scraping against things!<br>They're far too careful for that!"],
    [615, "Oh, I see what you're doing! You're just another who<br>wants to laugh at me! You'll all see soon enough!"],
    [614, "That's right! Be gone with you!"],
  ],
  "Captain Ariadna": [
    [588, "Good day, traveller."],
    [589, "Not really. We put a lot of effort into finding them,<br>but nothing came of it."],
    [591, "Well, some say they got lost in the mountains. Others<br>say they decided to go and live somewhere like Fortis<br>instead of here. I'm not too sure myself. It is a large<br>number of people who've vanished..."],
    [590, "It was taking up a lot of resources. We don't have a<br>huge number of guards here, so I need to use my<br>people wisely."],
    [590, "If we get a new lead, I'm happy to send them out<br>again, but right now it's like looking for a needle in a<br>haystack."],
    [576, "Yes, I saw you bringing those boys back into town.<br>Where did you find them?"],
    [554, "Did you see any sign of the other missing people?"],
    [575, "Ah, wonderful. This is just what we need."],
    [556, "Well, one of the people who went missing was the local<br>fletcher. In his absence, our already light supply of<br>longbows has become even lighter."],
    [590, "That's right. We typically use willow longbows. We've<br>lost a few experienced archers over the years so we've<br>tried to make things more approachable... and cheaper."],
    [588, "Four would keep us comfortable for the time being."],
    [555, "Making the most of the woodlands around here, were<br>you?"],
    [588, "Thank you, traveller."],
    [590, "Well, not a lot really. We'll increase the number of<br>guards posted at the entrances into town, but without<br>knowing what we're looking for, we can't do much else."],
    [576, "You found Antos! I never thought we'd see him again.<br>What happened?"],
    [554, "I see... Did you find anyone else up there?"],
    [590, "That's... unfortunate. Still, from what you've said, I<br>suppose we should be thankful that you found anyone<br>still breathing."],
    [590, "Right, time to get to work I guess. Now that we know<br>about these creatures and where they're coming from,<br>we can hopefully ensure they don't take anyone else."],
    [590, "I suspect it's going to require us to establish a constant<br>watch. Not ideal, but doable, especially with those new<br>bows."],
    [591, "Well, if you ever fancy heading up there and killing<br>more of those creatures, you won't find me complaining.<br>Apart from that though, I think you've done all you<br>can."],
    [588, "Thank you. All the best, traveller."],
  ],
  "Aemilia": [
    [614, "Turn around. Walk out."],
    [614, "Prove it! What do you know?"],
    [576, "Well... I suppose you do at least seem to somewhat<br>care."],
    [590, "That's the thing... They just seemed to vanish! One<br>moment they were playing upstairs, but the next, they'd<br>gone."],
    [588, "If you think it will help, then of course."],
    [611, "One of our sons, Etz, often wears brown, and that<br>looks like... Does that mean..."],
    [590, "If you're willing to, it would mean everything to us.<br>You're the only one who's actually cared enough to find<br>anything!"],
    [567, "I can't believe you found them!"],
    [589, "They're upstairs recovering. They need some rest, but<br>they'll be okay."],
    [556, "Well, they weren't the only ones to disappear. What if<br>you're right? What if there are more people up there?<br>And what if whatever took them comes back?"],
    [588, "Not yet. They need some rest first."],
    [591, "The boys were upstairs when they disappeared. What if<br>whatever took them climbed our wall and came through<br>the window? If that's the case, we need to stop it<br>happening again!"],
    [589, "Thank you, iknami. You'll be pleased to hear the boys<br>are feeling a bit better."],
  ],
  "Francis": [
    [610, "Please... Nobody's looking into anything. Just leave us."],
    [554, "You... You'll find our sons?"],
    [554, "What do you need from us, [player name]?"],
    [555, "Nothing really. The only thing that was a bit odd was<br>the ents..."],
    [556, "Yes. Their normal path takes them right past our house,<br>but the night the boys disappeared, they took a different<br>route. It's like they were avoiding something..."],
    [554, "Have you found anything yet?"],
    [554, "What direction was this trail going in?"],
    [568, "Probably using the survival skills I taught them! That's<br>my boys!"],
    [554, "You think they were taken by something?"],
    [557, "In the meantime, you should go and see Ariadna, the<br>guard captain. People can't ignore this now. If<br>something did take our boys, she needs to know about<br>it. You'll find her by the main entrance into town."],
    [589, "If it's not too much trouble, that would mean a lot to<br>us."],
    [554, "You're back. How's it going?"],
    [589, "Yes, but do be patient with them. They still have quite a<br>bit of recovering to do."],
  ],
  "Injured boy": [
    [575, "I think so... I'm not sure if Etz can though..."],
  ],
  "Shas": [
    [575, "You're the one that saved us. Thank you."],
    [576, "He was deeper inside. Those... things... they dragged<br>him away!"],
  ],
  "Etz": [
    [575, "We didn't see any others... It was just us and Antos..."],
    [577, "Yes! He makes bows for the guards. We'd see him<br>sometimes when dad would go with him to the pub, but<br>he wasn't in the pub! He was in the cave!"],
    [575, "Please... find Antos."],
  ],
  "Antos": [
    [596, "Behind... you..."],
    [596, "Have they gone?"],
    [613, "Thank you, iknami. I thought I could find out where<br>people were going... No one else seemed to care... I<br>managed to track those boys here, but then those<br>things..."],
    [611, "That's good... but everyone else... Look what they did to<br>them..."],
  ],
};

/** As long as the recorders' own, so that the lines with it have the recorded rows. */
const NAME = "Traveller";
let I;
before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

/** Reads a talk and its scenes to the end, or to a menu without a pick; every spoken line as [head, speaker, rows]. */
async function read(f, picks) {
  const left = [...picks], lines = [];
  for (let idle = 0, i = 0; i < 200 && idle < 16; i++) {
    const line = h.shown(f);
    if (!line?.text) { idle++; X.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    const from = { 231: NPC, 217: PLAYER }[f.player.getPacketSender().getChatboxGroupId()];
    if (from) lines.push([f.sent[from.head], from.name ? f.sent[from.name] : "player", f.sent[from.text]]);
    await h.continueLine(f);
  }
  assert.deepEqual(left, [], "every pick made");
  return lines;
}

/** A talk of a player at `who`, from its first line to its last. */
async function talk(name, who, open, picks = []) {
  return X.each(async (t) => {
    const f = X.actor(t, { ...who, name: NAME }), sender = f.player.getPacketSender();
    f.sent = {};
    const animate = sender.sendInterfaceAnimation.bind(sender), string = sender.sendString.bind(sender);
    sender.sendInterfaceAnimation = (id, animation) => { f.sent[id] = animation; return animate(id, animation); };
    sender.sendString = (text, id) => { f.sent[id] = text; return string(text, id); };
    await open(f);
    const lines = await read(f, picks);
    assert.ok(lines.length, name);
    return lines;
  });
}

const words = (rows) => rows.replaceAll("<br>", " ");
/** The client is sent a line whole and breaks it itself, where live sends the breaks: ChatTextLayout has the client's rows. */
const rowsOf = (text) => h.core.ChatTextLayout.wrap(text).join("<br>");
const RECORDED_BY = new Map(Object.entries(RECORDED).flatMap(([who, lines]) => lines.map(([head, rows]) => [`${who}|${words(rows)}`, [head, rows]])));
const LOGS = () => [I.HAMMER, ...Array(4).fill(I.MAPLE_LOGS)], BOWS = () => Array(4).fill(I.WILLOW_LONGBOW), ROD = () => [I.FISHING_ROD];
const HEARD = FLAG.SILLYMAN | FLAG.ARIADNA_MET;

/** The recorded way through the quest: [talk, the player, how it opens, the menus' picks]. */
const TALKS = () => [
  ["the notice board", { at: X.PUB }, click(LOC.BOARD, [1396, 3356]), ["Yes."]],
  ["Marcus", { stage: 2 }, talkTo("MARCUS")],
  ["the bartender", { stage: 2 }, talkTo("BARTENDER_18"), ["About the missing people...", "No thanks."]],
  ["Ictus", { stage: 2 }, talkTo("ICTUS")],
  ["Ariadna", { stage: 4 }, talkTo("CAPTAIN_ARIADNA")],
  ["the parents", { stage: 4, flags: HEARD }, talkTo("AEMILIA")],
  ["the wall", { stage: 5, at: [1377, 3358, 0] }, click(LOC.WALL, [1378, 3358])],
  ["a puddle", { stage: 6, at: [1377, 3356, 0] }, click(LOC.PUDDLE, [1376, 3357])],
  ["the plank", { stage: 6, at: [1348, 3353, 0], items: ROD }, click(LOC.PLANK, [1347, 3354])],
  ["the parents and the scrap", { stage: 9, flags: HEARD, items: () => [I.WET_FABRIC_SCRAP] }, talkTo("FRANCIS_2")],
  ["the boys in the den, and home", { stage: 12, at: X.DEN }, talkTo("INJURED_BOY")],
  ["the longbows, the wall still to do", { stage: 15, items: BOWS }, talkTo("CAPTAIN_ARIADNA")],
  ["the longbows, the wall done", { stage: 15, flags: FLAG.WALL_REPAIR, items: BOWS }, talkTo("CAPTAIN_ARIADNA")],
  ["the wall reinforced", { stage: 15, at: [1377, 3358, 0], items: LOGS }, click(LOC.WALL, [1378, 3358])],
  ["both tasks done", { stage: 16, flags: FLAG.WALL_REPAIR | FLAG.POSTBOW_CHAT, bows: 2 }, talkTo("FRANCIS_2")],
  ["the boys upstairs", { stage: 16, flags: FLAG.PREBOYS_CHAT }, talkTo("SHAS")],
  ["Antos", { stage: 18, at: X.DEN }, talkTo("ANTOS")],
  ["the scrap's Inspect", { stage: 9, items: () => [I.WET_FABRIC_SCRAP] }, (f) => X.onScrap(f, 2)],
  ["the scrap's Destroy", { stage: 9, items: () => [I.WET_FABRIC_SCRAP] }, X.destroyScrap],
  ["Antos, and home", { stage: 20, at: X.DEN, flags: FLAG.CREATURES_SLAIN }, talkTo("ANTOS")],
];

test("every line of the recorded way through the quest has its head, its speaker and its rows", async () => {
  const heard = new Set();
  for (const [name, who, open, picks] of TALKS()) {
    for (const [head, speaker, text] of await talk(name, who, open, picks)) {
      const line = `${speaker}|${text.replaceAll(NAME, "[player name]")}`, [recorded, rows] = RECORDED_BY.get(line) ?? [];
      assert.deepEqual([head, rowsOf(text)], [recorded, rows?.replaceAll("[player name]", NAME)], `${name}: ${line}`);
      heard.add(line);
    }
  }
  assert.equal(RECORDED_BY.size, 163);
  assert.deepEqual([...RECORDED_BY.keys()].filter((line) => !heard.has(line)), []);
});

test("a line with the player's name has the head of the rows it wraps to", () => X.each(async (t) => {
  const { player } = X.actor(t, { stage: 4 });
  const head = (name, page) => {
    player.setUsername(name);
    const step = { type: "line", speaker: "Francis", text: "What do you need from us, [player name]?" };
    const request = { player, npcId: 14214, step, text: step.text, pages: [{ page }], playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.equal(head("ada", "Shadows of Custodia"), 554);
  assert.equal(head("wwwwwwwwwwww w".repeat(3), "Shadows of Custodia"), 555);
  assert.equal(head("ada", "Another page"), undefined, "for this page only");
}));

test("the pub's bartender goes by the name live's chatbox has", async () => {
  // The page tells him from his namesakes as "Bartender (Auburn Pub)" on the line after "Nothing for me, thanks.".
  const lines = await talk("no drink", { stage: 2 }, talkTo("BARTENDER_18"), ["Nothing for me, thanks."]);
  assert.deepEqual(lines.at(-1).slice(1), ["Bartender", "As you wish."]);
});
