/**
 * Shades of Mort'ton: what Razmire Keelgan, Ulsquire Shauncy, the villagers and the Apothecary say. The words, menus and
 * chat animations are live's where a recording has them (docs/quests/shades-of-mortton lists which), else the Wiki's
 * transcripts, whose lines get the neutral animation live uses for their length. They are played by the shared
 * transcript runner.
 *
 * What a conversation does happens where live does it (local 1003264):
 * - Kill five shades (15) as "Great, that's what I wanted to hear..." shows (t228), the temple (50) as "I couldn't do it
 *   alone..." shows (t962), the remains with their boxes (45 at t405, 47 at t929).
 * - Using a serum on either of them starts him talking; the first time with his thanks in place of the greeting (t160, t922).
 * - He tells where the Shade Lair is once (varp 340 bit 29, t1251); after that the talk starts at his stores.
 * - The quest ends as "Great! Well done my friend!" is continued (t1218).
 * - Razmire's two Trade options talk instead until he has the remains (rsprox 227/1000572 t11651, t11666; 227/01846 t7209).
 * - The Diary used on the Apothecary trades it for Herblore training, once (t1686-t1705, 335 experience).
 *
 * Ours: with all five shades killed the Trade options start the hand-in talk; the Apothecary takes a Diary from the
 * quest's start on.
 */
const OWN_STEP = "shadesofmortton";
const KILL_FIVE = "Kill five Shades?";
const THANKS = "Ok, thanks";
const GENERAL = "general", BUILDERS = "builders";
const APOTHECARY_XP = 335;

const menu = (options, prompt = "Select an option") => ({ type: "choice", prompt, options });
const option = (text, ...steps) => ({ text, steps });
const run = (action) => ({ type: "action", text: "", run: action, owner: OWN_STEP });
const box = (text, ...items) => ({ type: "message", text, box: { items }, owner: OWN_STEP });

/** `store(player, "general" | "builders")` opens one of Razmire's; `cure` is Cure.ShadesOfMortton.js's. */
function createTalk(api, { quest, cure, store, setMulti, countRemains, takeRemains, attributes }) {
  const { ChatTextLayout, CountdownTask, ItemIdentifiers: I, NpcDefinition, NpcIdentifiers: N, Skill, TaskManager } = api.core;
  const { giveReward } = require("../QuestRuntime");
  const { RAZMIRE, ULSQUIRE } = cure;

  /** Live's neutral heads go by how many lines the text takes: chatneu1 to chatneu4 (588-591). */
  const neutral = (text) => 587 + Math.max(1, Math.min(4, ChatTextLayout.wrap(text).length));
  const said = (speaker) => (text, expression = neutral(text)) => ({ type: "line", speaker, text, expression });
  const R = said(RAZMIRE.name), U = said(ULSQUIRE.name), A = said("Apothecary");
  const me = (text, expression = neutral(text)) => ({ player: text, expression });
  const ask = (text, ...steps) => option(text, me(text), ...steps);
  const goodbye = (label = THANKS) => option(label, me(THANKS));

  function play(player, npc, npcId, steps) {
    const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");
    const definition = NpcDefinition.forId(npcId);
    startDialogue(api, { player, npc, npcId, definition }, steps, {}, { player, npc, npcId, definition, pages: [] });
    return true;
  }

  /** The conversation closes its interface right after this step. */
  const openStore = (which) => run((player) => {
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (player.isRegistered()) store(player, which);
    }));
  });

  // ---------------------------------------------------------------------------
  // Razmire
  // ---------------------------------------------------------------------------

  const R_GREETING = R("Ah, it's you, how's it going?", 567);

  const killMenu = () => menu([
    ask("Yes, I'll dispatch those dark and evil creatures.",
      run((player) => {
        if (quest().getStage(player) >= 10 && quest().getStage(player) < 15) quest().setStage(player, 15);
      }),
      R("Great, that's what I wanted to hear. When you've done it, bring back all the remains, I want to inspect them.")),
    ask("Sorry, not right now, I need to do something else first.", R("Ok, fair enough...")),
    option("I have another question.", run(() => [razmireQuestions()])),
  ], KILL_FIVE);
  const packedAway = () => [
    R("Well to be honest, all of my stock is packed away right now seeing as the town is all overrun with these Shades. I tell you what. You put an end to five Shades for me and I'll open the store for you!"),
    R("I have details on that dilapidated temple to the North. These shades have a purpose - they jealously guard their burial treasure! If you can do me some favours, I could help you to locate it!"),
    killMenu(),
  ];
  const askAgain = run(() => [razmireQuestions()]);

  function razmireQuestions() {
    return menu([
      ask("Who are you?",
        R("My name is Razmire Keelgan, I run a couple of shops in Mort'ton but don't get much custom these days."),
        me("Which stores do you run?"),
        R("I run a general store with a few useful items, and I have a building supplies store, I'm hoping that when things get better down here, people will want to buy items to repair their buildings."),
        menu([
          option("Can I see your general store please", run(packedAway)),
          option("Can I see your build supplies store please", run(packedAway)),
          option("I have other questions for you.", askAgain),
        ])),
      ask("What is this place?",
        R("This place is called Mort'ton, it used to be a quiet town with a specialism in death. That is to say that many burial tombs were created here in the naturally formed caves under this very village."),
        askAgain),
      ask("What's going on around here?",
        R("Well, the people of the village, my usual customers... are all affected by the emanations from some place to the North East. Ulsquire can give you the name."),
        R("Needless to say Herbi was working on a serum to help us and you stumbled across the recipe! I for one am grateful to you, but there's a lot left to do before Mort'ton is returned to it's former glory."),
        askAgain),
      ask("What are all these shadowy creatures?",
        R("Those disgusting entities are the filth that have ruined my life. They're the restless spirits of the dead who jealously guard their burial treasure yet feed on the life force of the living.", 617),
        R("I've heard that they jealously guard their tomb treasure and that it's worth plundering. I need you to kill five shades and bring me their remains so that I can conduct some experiments. Will you do it?"),
        run(() => [killMenu()])),
      ask("Is there anything worth doing around here?",
        R("Life is a daily struggle with those Shades around here. They attack when you least expect it...it's terrifying! I tell you what, if you kill five of those Shades I'll see if I can help you out! Is it a deal?"),
        run(() => [killMenu()])),
    ]);
  }

  const GENERAL_OPTION = option("Can I see the general store please?", openStore(GENERAL));
  const BUILDERS_OPTION = option("Can I see the building store please?", openStore(BUILDERS));
  const storeMenu = () => menu([GENERAL_OPTION, BUILDERS_OPTION, goodbye("Ok, thanks.")]);
  const tradeMenu = () => menu([
    GENERAL_OPTION, BUILDERS_OPTION, option("I have another question.", run(() => [helpfulQuestions()])), goodbye("Ok, thanks."),
  ]);
  const whichStore = (stores) => [me("Can you open a store for me?"), R("Sure, which store do you wanna see?", 567), run(() => [stores()])];

  /** Once he has the remains. */
  function helpfulQuestions() {
    const again = run(() => [helpfulQuestions()]);
    return menu([
      option("What do you know out about the shades?", me("What do you know about the shades?"),
        R("Ulsqire says they're the incarnation of the dead who were interred in the tombs under Mort'ton. If you can find a way to put these spirits to rest, I'll show you a way into their lair!"),
        R("Mind you...there must be thousands of them buried under there! Just imagine all the treasure they must have buried under there!", 569),
        again),
      ask("What can you tell me about that temple?",
        R("It's ancient and has been desecrated since before I was born. I've always felt that it was quite a nice place to sit and have a picnic, quite a nice view out of the swamps of Mort Myre."),
        R("I told Ulsquire that if he can afford to go half's with me on the building materials, I'd help him to try and fix it up one day. I've always wondered what it looked like back in pagan times."),
        again),
      ask("Do you know how I could make this serum permanent?",
        R("I'd say not my friend. That clever Flax chap was always experimentatin', I guess he was a scholarly type. He always dismissed Ulsquires learned speculations about the temple, I'd say that was a bit short sighted myself."),
        me("What's that supposed to mean?"),
        R("Well, you made the serum yourself so I guess you'll experimentate with it. I'd say that the temple might be able to change the serum in some way. Well, yes, I guess it sounds superstitious, but what's to be lost?"),
        again),
      option("Can you open a store for me?", ...whichStore(tradeMenu)),
      goodbye(),
    ]);
  }

  function repairingWithRazmire() {
    const again = run(() => [repairingWithRazmire()]);
    return menu([
      ask("What should I do when the temple is built?",
        R("Well, you could always have a nice picnic... oh.. but then there's the problem with the Shades... hmmm, not nice... not nice at all! Well, I'll be honest, I don't really know! But I bet Ulsquire will know."), again),
      ask("The Shades keep knocking the temple down!",
        R("Interesting...perhaps they have something against the temple? Perhaps it represents something bad to them? Hmm, interesting stuff, but you'd best speak to Ulsquire about that sort of thing... do you need any supplies?"), again),
      ask("I keep running out of building materials!",
        R("Oh really... that's interesting... I have just the thing for you!"), openStore(BUILDERS)),
      option("Can you open a store for me?", ...whichStore(storeMenu)),
      goodbye("Ok, thanks."),
    ]);
  }

  /** The five remains, two of which he keeps. */
  function handToRazmire(player) {
    if (quest().getStage(player) !== 40 || countRemains(player) < 5) {
      return [R("Hmm, yes, but you don't have the five shade remains I asked of you! Come back when you have them.")];
    }
    takeRemains(player, 2);
    quest().setStage(player, 45);
    return [
      box("Razmire takes two Shade remains.", I.LOAR_REMAINS),
      R("Great, I'll experiment on these! I think that Ulsquire might be keen to see some shade remains, if you take some over to him, he can possibly give you some extra information about them.", 570),
      R("Now that you've slayed some of those nasty shades, I feel motivated to help you out, I can trade with you now if you like.", 569),
      tradeMenu(),
    ];
  }

  function razmire(player) {
    const stage = quest().getStage(player);
    if (stage < 15) return [razmireQuestions()];
    if (stage < 45) {
      const killed = R("Hey, have you killed the five shades yet?", 567);
      return stage >= 40 ? [killed, me("Yes I have actually!"), run(handToRazmire)] : [
        killed, me("No not yet!"),
        R("Come back then when you have. And remember to bring me the remains, Ulsquire seems to think we might be able to send these poor souls to a better place."),
      ];
    }
    if (stage < 55) return [R("Hello again...what can I do for you now?", 567), tradeMenu()];
    if (stage < 65) {
      return [me("Hello there, I've started repairing the temple."), R("That's great, carry on the good work.", 567), repairingWithRazmire()];
    }
    if (stage < 80) return [storeMenu()];
    if (player.getAttribute(attributes.toldLair) === true) return whichStore(storeMenu);
    return [
      me("Hey, I've laid a Shade to rest, can you tell me where the Shade lair is now?"),
      run((told) => {
        told.setAttribute(attributes.toldLair, true);
        setMulti(told);
      }),
      R("Yeah, great job on putting that Shade to rest. The entrance to the Shade Lair is due North of my shop. Good hunting in the lair my friend!"),
      ...whichStore(storeMenu),
    ];
  }

  /** What a Trade option says while his stores are shut, or null when they are open. */
  function refuseTrade(player) {
    const stage = quest().getStage(player);
    if (stage >= 45) return null;
    if (stage < 15) return packedAway();
    if (stage >= 40) return [R_GREETING, ...razmire(player)];
    return [R("Have you killed those Shades yet?"), me("No, sorry, not yet."), R("Well, come back when you have.")];
  }

  // ---------------------------------------------------------------------------
  // Ulsquire
  // ---------------------------------------------------------------------------

  const U_GREETING = U("Ah, hello again, what can I do for you now?", 567);

  /** Before he has the remains (Wiki). `later`: Razmire has asked for shades; `asked`: a question was asked in this talk. */
  function ulsquireQuestions(later, asked = false) {
    const again = run(() => [ulsquireQuestions(later, true)]);
    const options = [
      ask("Who are you?",
        U("My name is Ulsquire Shauncy, I'm the local teacher and priest around here. You've really come at a time when Mort'ton is in a terrible state."),
        U("The emanations from the rest of Morytania affect the people here terribly turning them into mindless creatures. And, as if that wasn't enough, we get picked off by the evil Shades that exist in this area."),
        me("Wow, you guys seem to be really at the bottom of the food chain around here."), again),
      ask("What is this place?",
        U("This sad and afflicted little town is called 'Mort'ton'. In it's heyday it was a busy and bustling market town with a speciality for interring the dead."),
        U("The vile emanations from the Sanguinesti area started to spread and the town hasn't been the same since. The serum you made was the one that Herbi Flax was working on. Unfortunately the serum isn't permanent."),
        me("Do you know how I could make the serum permanent?"),
        U("I remember Herbi Flax talking about the serum. He said it worked on what he called the 'biological' effects of the affliction but that some other secondary effect was at work which he didn't quite understand."),
        U("He was interested in 'Flaemtaer', the ruined temple to the North. I found this odd. A man of science studying a structure dedicated to faith and the struggle of good verus evil, another concept he didn't understand."), again),
      ask("What's going on around here?",
        U("The people are affected by the emanations from the rest of Morytania and the dead from the tombs have manifested into shadow creatures."), again),
      ask("What are all these shadowy creatures?",
        U("They are the disturbed spirits of those interred in the earth beneath Mort'ton. Their eternal spirits have been poisoned by the close vicinity to the evil nature of the inhabitants of the Sanguinesti area."), again),
    ];
    if (!later || asked) {
      options.push(ask("Is there anyone else worth talking to around here?",
        U("Well, there's my good friend Razmire Keelgan. He's a prominent shop owner in Mort'ton, at least he was before he was affected by the area."),
        U("I know he tried to gather the militia together to fight the shades. He might know something about the temple. Razmire lives in the building to the west just over there, go and talk to him.")));
    }
    if (later) options.push(goodbye());
    return menu(options);
  }

  function showUlsquire(player) {
    if (quest().getStage(player) !== 45 || countRemains(player) < 1) {
      return [
        me("I just slayed five shades for Razmire...he said that you might be interested in seeing the shade remains. Unfortunately I don't have any with me at the moment..."),
        U("That is a shame, I would have liked to have seen the remains. Razmire was right. I'm keen to study them and perhaps see if I can work out a way to put their spirits to rest."),
      ];
    }
    return [
      me("I just slayed 5 shades for Razmire, he said you might be interested in seeing some shade remains?"),
      U("Oh yes, that would be interesting!"),
      run((now) => {
        if (quest().getStage(now) !== 45 || countRemains(now) < 1) return [];
        takeRemains(now, 1);
        quest().setStage(now, 47);
        return [box("You show the shade remains to the priest. He wanders off to study the bones.", I.LOAR_REMAINS)];
      }),
    ];
  }

  function remainsQuestions() {
    const again = run(() => [remainsQuestions()]);
    return menu([
      option("What did you find out about the remains?", me("What did you find out about the remains."),
        U("The shade remains are made of a strange substance which I've not come across before. I believe we should put these tormented spirits to rest."),
        me("How can we do that? You can't even bury the remains!"),
        U("Quite right...I was thinking that a holy cremation would do the trick, but the funeral pyres need specially prepared 'pyre logs' - normal logs that have been treated with 'sacred oil' to give it a nice holy touch."),
        me("How would I make some sacred oil?"),
        U("You won't! It's a pagan secret lost a long time ago. Normally I would try to bless some commonly found vegetable oil, but I'm so weak from this illness that I know I just won't be able to do it."),
        U("Huh! I used to joke with Herbi Flax that if 'Flaemtaer temple' was still standing, we could practice some ancient pagan rituals and incite the sacred flame! Huh, I'm not surprised that he never took me seriously!", 570),
        again),
      ask("What can you tell me about that temple?",
        U("Hmm, interesting question. It is an ancient pagan temple referred to as Flaemtaer. I've studied it quite a lot, one day I hope to be able to rebuild it, who knows what ancient power it could unleash?"),
        me("How can you rebuild a totally destroyed temple?"),
        run((player) => {
          if (quest().getStage(player) === 47) quest().setStage(player, 50);
        }),
        U("I couldn't do it alone, I'd need a few expert artisans to help with the construction. I'd also need a good supply of limestone bricks, swamp paste and timber beams. Thankfully Razmire stocks all these items. (Sigh)"),
        again),
      ask("Do you know how I could make this serum permanent?",
        U("The serum is a product of science. Herbi was a clever man to have made it, but he didn't integrate anything from the spiritual world into his work - and for all of his hard science there is still something missing."),
        me("So, you don't know then!"),
        U("I'm a man of faith...that's all I know. Sometimes I feel that we should experiment with the sacred and the holy, not just the crude matter we find around us everyday."),
        again),
      ask("What should I do now?",
        U("That's up to you my friend! I once heard someone say that making your own decisions is the only real freedom you have. Exercise your freedom my friend, while you still can."),
        again),
      goodbye(),
    ]);
  }

  /** While the temple is being repaired (Wiki). */
  function repairingWithUlsquire() {
    const again = run(() => [repairingWithUlsquire()]);
    const whenBuilt = () => ask("What should I do when the temple is built?",
      U("I've researched this much, it seems that the temple was dedicated to the worship of elemental flame or fire. The sacred flame was said to be very holy and was used somehow to sanctify oil for use in cremations."),
      run((player) => {
        const believed = "The pagans believed that sacred oil sanctified the cremation ceremony and thus helped the deceased pass onto the next life, and it helped the logs to burn!";
        if (player.getAttribute(attributes.oliveOil)) return [U(`${believed} You can buy olive oil from Razmire, it's quite cheap.`)];
        return [U(`${believed} In case there's any truth in the story, have this!`), run(giveOliveOil), me("Thanks!")];
      }), again);
    const materials = () => ask("I keep running out of building materials!", U("I'd go and see Razmire, perhaps he has some items in stock?"), again);
    return menu([
      whenBuilt(),
      ask("The Shades keep knocking the temple down!",
        U("I'm not surprised. The temple represents holiness. They may feel that it has power over them in some way. My advice is to carry on and finish the temple if you can, and see what happens. You may need help though!"),
        me("How do you mean?"),
        U("You may need help building the temple or defending yourself against the Shades. I'm sure if you ask around nicely you would be able to get some help."),
        menu([
          ask("Tell me more about the Shades.",
            U("All undead hate mortal spirituality. It's a symbol of mortal hope in the face of death and the unknown. The temple represents the finality of true death where all ties to the mortal world are lost."),
            U("The Shades wish to forever possess the value of their tomb treasures and jealously guard them in death as they did in life. They are afraid of true death and so try to destroy anything which reminds them of it."), again),
          whenBuilt(), materials(), goodbye("Ok, thanks."),
        ])),
      materials(),
      goodbye("Ok, thanks."),
    ]);
  }

  function giveOliveOil(player) {
    if (player.getAttribute(attributes.oliveOil)) return;
    player.setAttribute(attributes.oliveOil, true);
    giveReward(player, I.OLIVE_OIL_3_, 1);
  }

  function ulsquire(player) {
    const stage = quest().getStage(player);
    if (stage < 15) return [ulsquireQuestions(false)];
    if (stage < 45) {
      return [
        me("How's it going? I talked to Razmire and he's asked me to slay five shades."),
        U("I can't say that I'm surprised, Razmire hates them, but it would be interesting to see the remains of one and investigate it somehow. I might find something useful!"),
        ulsquireQuestions(true),
      ];
    }
    if (stage < 47) return [me("Razmire said to come and talk to you."), U("Oh yes, well, that's very nice.", 610), run(showUlsquire)];
    if (stage < 55) return [remainsQuestions()];
    if (stage < 65) {
      return [
        me("Hello there, I've started repairing the temple."),
        U("That's great, carry on the good work. I'm sure that the temple is the key to unlocking a better life for all of us in Mort'ton."),
        repairingWithUlsquire(),
      ];
    }
    if (stage < 70) {
      return [
        me("Hello there, I used the olive oil on the flame and it gave me sacred oil! What should I do now?"),
        U("From what I've learned, the ancients used to use the sacred oil on logs in order to make pyre logs for cremation. You could try that!"),
      ];
    }
    if (stage < 75) {
      return [
        me("Hello there, I used the sacred oil on the logs and I made pyre logs! What should I do now?"),
        U("Now you need to place the sacred logs on the pyre, then add the remains of a shade, then set fire to the pyre. This should release the Shade from it's eternal damnation and help it pass on to the other side."),
      ];
    }
    if (stage < 80) {
      return [
        me("I've placed the logs on the pyre. What do I do now?"),
        U("You need to place the remains of the shade on top of the logs and then set alight to it."),
      ];
    }
    if (stage < 85) {
      return [
        me("I've put the Shade's spirit to rest!"), U("Great! Well done my friend!", 610),
        run((done) => {
          if (quest().getStage(done) >= 80) quest().complete(done);
        }),
      ];
    }
    return [
      me("Hello there."),
      U("Hello again! Many thanks for helping us to solve the riddle with the Shades, we can start to work now putting all those Shade spirits to rest and get a little bit of a reward to go along with it!", 570),
    ];
  }

  // ---------------------------------------------------------------------------
  // Who talks when
  // ---------------------------------------------------------------------------

  const voice = (person) => (person === RAZMIRE ? R : U);
  const greeting = (person) => (person === RAZMIRE ? R_GREETING : U_GREETING);
  const topics = (player, person) => (person === RAZMIRE ? razmire(player) : ulsquire(player));

  /** `first`: his thanks for the first serum stand in for the greeting. */
  function talk(player, npc, person, { first = false } = {}) {
    const opening = first
      ? voice(person)("Ah, excellent, you've made your own serum and it seems to work well! Many thanks for using the Serum on me! But beware, I may start to change back soon!")
      : greeting(person);
    return play(player, npc, person.cured, [opening, ...topics(player, person)]);
  }

  /** Talk-to, on either form. */
  function talkTo({ player, npc, npcId }) {
    const person = cure.personOf(npcId);
    if (!person) return false;
    if (!cure.isCured(player, person)) {
      cure.babble(player, npc, person);
      return true;
    }
    cure.lookCured(npc, person);
    return talk(player, npc, person);
  }

  const tradeWith = (which) => (event) => {
    const { player, npc } = event;
    event.handled = true;
    if (!cure.isCured(player, RAZMIRE)) {
      cure.babble(player, npc, RAZMIRE);
      return;
    }
    const refusal = refuseTrade(player);
    if (refusal) play(player, npc, RAZMIRE.cured, refusal);
    else store(player, which);
  };

  /** `pay()` takes the dose and gives the coins: the box's words, or null when there is no dose any more. */
  function thankForPermanent(player, npc, person, pay) {
    play(player, npc, person.cured, [
      voice(person)("Well done - I feel this serum is really working on me. I think you've cracked it, my friend! I'd like to give you something for your trouble!", 569),
      run((now) => {
        const paid = pay();
        return paid === null ? [] : [box(paid, I.COINS), greeting(person), ...topics(now, person)];
      }),
    ]);
  }

  const alreadyPermanent = (player, npc, person) =>
    play(player, npc, person.cured, [voice(person)("You've already used the permanent serum on me, you don't need to use that any more.")]);

  /** `then` puts him back to his nonsense. */
  const notFresh = (player, npc, person, then) => play(player, npc, person.cured, [voice(person)(person.stale), run(then)]);

  /** `reward()` gives it: { item, text } for its box, or null when it has been given. */
  function villagerThanks(player, npc, npcId, permanent, reward) {
    const speaker = NpcDefinition.forId(npcId).getName();
    play(player, npc, npcId, [
      said(speaker)(`Oh... thank you, you used the ${permanent ? "permanent " : ""}serum on me. Here have something for your trouble.`, 568),
      run(() => {
        const given = reward();
        return given ? [box(given.text, given.item)] : [];
      }),
    ]);
  }

  /** A villager while cured: the same line each time (rsprox 231/03088 t3528, t3531). */
  const talkToVillager = ({ player, npc, npcId, definition }) =>
    play(player, npc, npcId, [said(definition.getName())("Oh I feel much better for that super serum, I really hate it when I'm afflicted!", 568)]);

  // ---------------------------------------------------------------------------
  // The Diary, for the Apothecary
  // ---------------------------------------------------------------------------

  function showDiary(event) {
    const { player, slot } = event;
    if (event.npcId !== N.APOTHECARY || event.itemId !== I.DIARY_2 || quest().getStage(player) < 5) return;
    event.handled = true;
    const shown = box("You show the Serum book to the Apothecary.", I.DIARY_2);
    const trained = () => player.getAttribute(attributes.apothecaryTrained) === true;
    play(player, event.target, N.APOTHECARY, trained()
      ? [shown, A("Hmm, this is an interesting tome... But you've already sold me one, thanks!")]
      : [
        shown,
        A("Do you want to trade the diary yet? I'd like to pass the information on to the scientific community in Varrock."),
        menu([
          ask("Yes, I'll trade it for Herblore training.", A("Great..."), run(() => {
            const inventory = player.getInventory();
            // Moved while he talked: wherever it is now.
            const at = inventory.forSlot(slot)?.getId?.() === I.DIARY_2 ? slot : inventory.getSlotForItemId(I.DIARY_2);
            if (trained() || at < 0) return [];
            inventory.deleteAtSlot(at, 1, true);
            player.setAttribute(attributes.apothecaryTrained, true);
            setMulti(player);
            player.getSkillManager().addExperiences(Skill.HERBLORE, APOTHECARY_XP);
            return [
              box("The apothecary trains you in Herblore.", I.DIARY_2),
              A("Ok, that's all I can teach you. Many thanks for the diary."),
            ];
          })),
          ask("No thanks, I want to keep hold if it a bit longer.", A("Oh, that's a shame... Come back if you change your mind.")),
        ]),
      ]);
  }

  function dialogueAction(event) {
    const { step, player } = event;
    if (step?.owner !== OWN_STEP) return;
    if (event.kind === "message") {
      event.box = step.box;
      return;
    }
    if (typeof step.run !== "function") return;
    event.handled = true;
    const steps = step.run(player);
    if (Array.isArray(steps)) event.steps = steps;
  }

  return { alreadyPermanent, dialogueAction, menu, notFresh, option, play, run, showDiary, talk, talkTo, talkToVillager, thankForPermanent, tradeWith, villagerThanks };
}

module.exports = { createTalk, BUILDERS, GENERAL };
