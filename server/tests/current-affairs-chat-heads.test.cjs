// Run after `yarn build`: node --test tests/current-affairs-chat-heads.test.cjs
// Current Affairs' chat heads, as the recordings in docs/quests/current-affairs/README.md show them. The quest's talks are
// played with real packets; each recorded line the client is sent has its recorded head (HEADS is copied from the recordings, not
// from the plugin's data), and every line of the table is heard.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, setup, actor, step, use, TALKS, DOCKS, MAYOR, DUCK, CHAINED,
} = require("./helpers/current-affairs.cjs");

const HEADS = {
  Arhein: {
    "Hello there!": 567,
    "The name's Arhein. I'm a local merchant. I have a variety of useful goods to sell here, and I also use my ship to deliver various items further afield.": 569,
    "Oh, it's part of a little test I'd like to do. A travelling salesman stopped off here a while ago and claimed you can use a duck to accurately track currents in the sea.": 569,
    "My plan is to track the currents around Catherby to see if I can speed up the docking process, but there's a bit of a snag...": 569,
    "The local council have a by-law forbidding non-human workers from doing business in Catherby. I'd hoped the local councillor wouldn't notice, but the second the duck arrived, she came along making threats of a fine!": 570,
    "Well, you're welcome to try talking to Councillor Catherine yourself. You'll find her in the Council Office north east of here. I warn you though, it will probably be an uphill struggle!": 557,
    "Hello again!": 567,
    "The mayor? Oh no...": 575,
    "I'm afraid to say that the mayor died a few days ago.": 588,
    "Don't worry, it happens all the time.": 588,
    "Why do you need the mayor anyway?": 554,
    "Really? I don't recall that ever stopping Catherine before, but if she insists, I guess we can do this song and dance once more.": 556,
    "We're going to need another mayor, but we need to make sure Catherine doesn't notice.": 589,
    "Well, the Mayor of Catherby has been, for a long time now, a fish.": 568,
    "Actually, to be precise, it has been 26 different fish, 25 of which were doing a fantastic job of pretending to be the first.": 594,
    "Well, unfortunately no one in Catherby really wanted the job. In fact, there was only one candidate, and it was the one person we all definitely didn't want to be the mayor.": 591,
    "Councillor Catherine.": 588,
    "It seemed like a good idea at the time. Problem is, Catherine responded by introducing that by-law preventing non-humans from working here.": 590,
    "We were lucky that a different by-law she'd already introduced clearly stated that the mayor serves until death.": 590,
    "Exactly!": 567,
    "A wise choice. Go and see Harry at the fishing shop. He should be able to help.": 568,
    "Yes?": 554,
    "Long live the mayor.": 567,
    "Well, I think I'll start keeping a stock of mayors on standby from now on.": 568,
    "Ah, of course. Let me just give him his mayoral chain...": 567,
    "There! Catherine shouldn't be able to stop us getting the by-law changed now. You should go and speak with her.": 568,
    "Excellent! Thank you for sorting that out for me. However, I do have one more thing I'd appreciate some help with.": 569,
    "I have some repairs I need to do on my ship. Would you mind taking the duck out to test the currents yourself?": 569,
    "From what I've been told, you just need to release the duck, follow him while he tracks the currents, and then pick him up once he's done.": 569,
    "I saw a good spot next to that island east of the docks. The one with the obelisk on it.": 568,
    "Have fun!": 567,
    "Thank you so much, friend! I'm sorry for all the nonsense you had to deal with. Please, keep the duck as thanks. I have no more need of him, and he seems to really like you!": 570,
    "In fact, keep the mayor as well. It's not like I don't have plenty of spares.": 568,
    "Don't mention it. All the best!": 567,
  },
  player: {
    "Hello! Who are you?": 567,
    "What's with the duck?": 554,
    "What is it?": 554,
    "Anything I can do to help?": 554,
    "Thanks for the warning. I'll head over and see what I can do.": 589,
    "Hello there. Are you Councillor Catherine? I was hoping you could help me with something.": 568,
    "I had a question about one of the local by-laws. Apparently non-human workers aren't allowed to do business in Catherby?": 569,
    "Doesn't that strike you as a bit... wrong?": 554,
    "Impartial?": 554,
    "I see... So you wouldn't even be willing to let Arhein's duck track a few currents? The results would be very useful, not just to Arhein. I imagine any sailor docking here would find them helpful.": 557,
    "Well, yes, I suppose you could say that.": 588,
    "Wait... What?": 575,
    "But why do I need to...": 575,
    "Right...": 575,
    "Hello again.": 567,
    "Yes, I have it here.": 567,
    "Okay... I don't actually really care about the form though.": 576,
    "That by-law about non-humans... I want to get it changed.": 576,
    "Right, we're getting somewhere. Where can I find the mayor?": 568,
    "Are you serious?": 575,
    "Yeah... I think I'll pass on that.": 575,
    "I need to find the Mayor of Catherby.": 554,
    "What?": 554,
    "Oh... I'm sorry to hear that.": 610,
    "It does? That feels like the kind of thing I should be worried about...": 576,
    "Apparently only the mayor can approve a change to the by-laws.": 589,
    "Meaning?": 554,
    "Where on Gielinor will we get another mayor? And how in the name of Guthix's trousers will Catherine not notice?": 556,
    "A fish?": 575,
    "I'm not sure this democracy thing is going to catch on if it keeps being implemented this badly.": 611,
    "Councillor Catherine?": 554,
    "So the answer was a fish?": 554,
    "Of course. And as a result, you now need to make sure she doesn't know the mayor died.": 589,
    "I'll help you replace the fish.": 588,
    "I'm here about the mayor.": 588,
    "Arhein said you could help me get a replacement.": 567,
    "Afraid so.": 575,
    "Where can I get the fishbowl and net?": 554,
    "About the mayor...": 588,
    "The mayor has returned.": 567,
    "So what now?": 554,
    "That seems like a good idea, but I meant about the by- law.": 555,
    "I'll head over there right away.": 567,
    "I have the mayor!": 567,
    "So, shall we get to work on getting that by-law changed?": 568,
    "Here we go...": 575,
    "What if I've forgotten what I put down?": 554,
    "I am shocked that you would suggest otherwise.": 571,
    "Can we finally get on with this by-law change now?": 554,
    "Right... How does the mayor sign forms usually, given his lack of hands?": 555,
    "Fair enough.": 575,
    "I have that signed form.": 554,
    "The by-law has been changed!": 567,
    "Of course. How do I do it?": 554,
    "Sounds good. Where should I release him?": 554,
    "Alright, I'll sail over there right away.": 567,
    "There he goes! Now to follow him and see where these currents flow.": 568,
    "I've charted the currents!": 567,
    "Thank you!": 567,
    "That's good to hear...": 554,
    "Delightful...": 610,
    "Do you have any thoughts on this matter?": 554,
  },
  "Councillor Catherine": {
    "Thank you for enquiring at the Catherby Council Office. Your views are important to us. What is it I can do for you today?": 556,
    "That is correct.": 588,
    "If you are referring to the rumours of Humans Against Monsters sympathies within the Catherby Council, then I can assure you that a full impartial investigation found those rumours to be totally false.": 591,
    "Completely.": 588,
    "Are you a sailor yourself?": 554,
    "All sailors doing business in Catherby must first be registered with the Catherby Council. Doing so requires completion of the appropriate form which is the fourth in the port series of the Catherby Registry form group.": 591,
    "Please ensure when filling in the form that all answers are clearly legible. Failure to do so may result in unnecessary processing delays.": 590,
    "Thanks to recent budget changes, I'm pleased to confirm that the Catherby Council are now able to provide charcoal free of charge. If required, you can find some in the cabinet to my left.": 591,
    "Upon completion, please return the form to the Catherby Council Office at your earliest convenience.": 589,
    "Have you fully filled in that form?": 554,
    "Thank you very much. However, I must inform you that the Catherby Council is currently experiencing higher than usual volumes of enquiries, so there may be some delays in the processing of your form.": 591,
    "Then what is it I can help you with?": 554,
    "Any change to the by-laws can only occur with approval from the Mayor of Catherby.": 589,
    "I'm afraid that due to the Catherby Data Protection Regulation, I am not at liberty to give out personal information on the mayor.": 590,
    "Very serious. Now, if that's all, thank you for visiting the Catherby Council Office today.": 589,
    "We hope your experience was a positive one, but if you do have any feedback, I'd be more than happy to provide you with the relevant form.": 590,
    "Then I wish you a very good day.": 588,
    "Welcome to the Catherby Council Office. Your views are important to us. How can I help you today?": 589,
    "Oh, how wonderful.": 575,
    "I'm afraid a recent audit has exposed irregularities in key paperwork filed with the Catherby Council Office. These irregularities must be addressed prior to any updates to the by-laws.": 591,
    "Unfortunately, as you yourself have recently filed a form with the Catherby Council Office, I must now ask you to join me in reviewing that form to ensure everything is correct.": 591,
    "That seems unlikely. After all, you gave accurate information, did you not?": 555,
    "Very good. In that case, let us begin.": 588,
    "What is your main reason for making port at Catherby?": 555,
    "How many hulls does your ship have?": 554,
    "Is your ship insured against cargo spillage and theft?": 554,
    "Does your first mate have first aid training?": 554,
    "Does your second mate have second aid training?": 554,
    "Have you experienced symptoms of plague in the last two weeks?": 555,
    "How much experience do you have sailing?": 554,
    "Where would you say your home port is?": 554,
    "Hmm, that all seems to be right...": 588,
    "*sigh* Yes, I suppose everything is in order. I just need this form signing by the mayor.": 589,
    "Simply dip the form into his bowl and he will give it a nibble. We consider that to be his signature.": 589,
    "The by-law has now been amended. Good day.": 588,
    "Welcome to the Catherby Council Office. Your views are important to us.": 589,
    "Unfortunately, all of our operatives are too busy to help you today. Please try again soon.": 589,
  },
  Harry: {
    "Welcome! If you're looking for fishing equipment, you're in the right place. I'll also give you a good price on any fish that you want to sell.": 569,
    "What about the mayor?": 554,
    "Oh, we've lost another one have we?": 567,
    "Well, it's easy to fix. You just need a special mayoral fishbowl and a tiny net. Once you have them, grab a fish from one of the aquariums with the net, and that is our new mayor.": 591,
    "I can sell you the whole kit for 50 coins.": 588,
    "There you go. Once you've caught the mayor, be sure to take him to Arhein to make sure he's happy. Just don't take too long. They don't seem to have a long life span...": 570,
  },
};
const HEAD_WIDGETS = { 217: (217 << 16) | 2, 231: (231 << 16) | 2 };

before(setup);
after(() => h.teardown());

/** Notes every line's speaker, words and head as the client gets them. */
function listen(f) {
  const sender = f.player.getPacketSender(), heard = [], heads = new Map();
  const animate = sender.sendInterfaceAnimation;
  sender.sendInterfaceAnimation = function (widget, animation) {
    heads.set(widget, animation?.getId?.() ?? animation);
    return animate.apply(this, arguments);
  };
  f.note = () => {
    const line = h.shown(f), group = sender.getChatboxGroupId();
    if (line && HEAD_WIDGETS[group]) heard.push([line.who === "PLAYER" ? "player" : line.who, line.text, heads.get(HEAD_WIDGETS[group])]);
  };
  return heard;
}
async function hear(f) {
  do f.note(); while (await step(f));
}

const heardLines = new Set();
function assertHeads(heard) {
  assert.ok(heard.length > 0);
  for (const [who, text, head] of heard) {
    const recorded = HEADS[who]?.[text];
    if (recorded === undefined) continue;
    assert.equal(head, recorded, `${who}: ${text}`);
    heardLines.add(`${who}: ${text}`);
  }
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: the recorded heads`, async (t) => {
    const f = actor(t, talk), heard = listen(f);
    h.tick(f);
    f.picks = [...talk.picks];
    if (talk.start) await talk.start(f);
    else await h.talk(f, h.spawn(f, talk.npc, [talk.at[0] - 1, talk.at[1], talk.at[2]]));
    await hear(f);
    if (!talk.start && !talk.otherPage) assertHeads(heard);
  });
}

test("the duck let go: the recorded head", async (t) => {
  const f = actor(t, { at: DOCKS, stage: 40, items: [DUCK, MAYOR], attributes: CHAINED }), heard = listen(f);
  h.PM.emitCustomEvent("charting:duck-released", { player: f.player, spot: "current_duck_catherby_bay" });
  await hear(f);
  assertHeads(heard);
});

test("the mayor consulted: the recorded head", async (t) => {
  const f = actor(t, { at: DOCKS, stage: 25, items: [MAYOR], attributes: CHAINED }), heard = listen(f);
  await use(f, MAYOR, "Consult");
  await hear(f);
  assertHeads(heard);
});

test("every recorded line was heard", () => {
  const all = Object.entries(HEADS).flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}: ${text}`));
  assert.deepEqual(all.filter((line) => !heardLines.has(line)), []);
});

test("the same words on another page keep their own head", async (t) => {
  const event = { player: actor(t, { at: DOCKS, stage: 0 }).player, npcId: 1, step: { player: "What?" }, text: "What?", playing: { page: "Another page" } };
  h.PM.emitCustomEvent("npc-dialogue:line", event);
  assert.notEqual(event.expression, HEADS.player["What?"]);
});
