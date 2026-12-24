"use strict";

const { api, CacheDefinitions, DialogueChainBuilder, NpcDialogue, PlayerDialogue, OptionDialogue, EndDialogue, StatementDialogue } = require("./Core.Construction");
const Ids = require("./Ids.Construction");

// Mounted head Talk-to. Dialogue is the Wiki transcript of each mounted head. The chathead NPCs
// are the cache's poh_mounted_* defs, which carry the trophy models; the combat monsters do not.
// rsprox.net 4065 tick 256 Talk-to on mounted Vorkath starts "A defeated dragon is a good dragon."
const WOODS = ["teak", "mahogany", "gilded"];
const KQ_HEAD_TASK = "speak-to-the-kq-head-in-your-poh";
const kbd = () => ({
  left: Ids.npc("poh_mounted_kbd_left"),
  middle: Ids.npc("poh_mounted_kbd_middle"),
  right: Ids.npc("poh_mounted_kbd_right"),
});
const KBD_NAME = {
  left: "King Black Dragon (left head)",
  middle: "King Black Dragon (middle head)",
  right: "King Black Dragon (right head)",
};
const FIXED = {
  6: "poh_mounted_kq",
  7: "poh_mounted_vorkath",
  8: "poh_mounted_hydra",
};
const WOOD_NPC = {
  0: (wood) => `poh_mounted_crawlinghand_${wood}`,
  1: (wood) => `poh_mounted_cockatrice_${wood}`,
  2: (wood) => `poh_mounted_basilisk_${wood}`,
  3: (wood) => `poh_mounted_kurask_${wood}`,
  4: (wood) => `poh_mounted_abyssaldemon_${wood}`,
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const ownerName = (house) => house.owner.getDisplayName();
const ownerHim = (house) => (house.owner.getAppearance?.()?.isMale?.() === false ? "she" : "he");
const ownerPronoun = (house) => ["him", "her", "them"][house.owner.getAppearance?.()?.getPronouns?.() ?? 0] ?? "him";

function chathead(trophy, display) {
  if (trophy.key === 5) return kbd().middle;
  if (FIXED[trophy.key]) return Ids.npc(FIXED[trophy.key]);
  const wood = WOODS[(display?.tier ?? 1) - 1] ?? "teak";
  const named = WOOD_NPC[trophy.key];
  if (!named) return null;
  // Kurask and the abyssal demon have no teak chathead; their first wood is mahogany.
  const name = CacheDefinitions.getNpcId(named(wood)) != null ? named(wood) : named("mahogany");
  return Ids.npc(name);
}

function play(player, lines) {
  const chain = new DialogueChainBuilder();
  lines.forEach((line, index) => {
    if (line.choose) chain.add(new OptionDialogue(index, { executeOption: (option) => line.choose(Number(option)) }, ...line.choose.options));
    else if (line.player) chain.add(new PlayerDialogue(index, line.player));
    else if (line.statement) chain.add(new StatementDialogue(index, line.statement));
    else chain.add(new NpcDialogue(index, line.npc, line.text, line.name));
  });
  if (!lines.at(-1)?.choose) chain.add(new EndDialogue(lines.length));
  player.getDialogueManager().startDialogues(chain);
}

function choose(options, pickOption) {
  pickOption.options = options;
  return { choose: pickOption };
}

function talk(player, found, trophy) {
  const { house, display } = found;
  const head = chathead(trophy, display);
  if (head == null && trophy.key !== 5) return false;
  const owner = house.owner === player;
  const name = ownerName(house);
  const npc = (text, id = head, speaker) => ({ npc: id, text, name: speaker });
  const you = (text) => ({ player: text });

  if (trophy.key === 0) {
    if (!owner) return play(player, [you("Hey, a crawling hand!"), npc("Yes, what?"), you(`${name} must be pretty handy to have slayed that!`)]), true;
    const jokes = [
      [you("Hey, I was going to make some furniture, do you think you could lend a HAND?"), npc("Very funny.")],
      [you("Hey, hand, do you want to know how I slayed you?"), npc("I don't know, how?"), you("Because you're just a hand! You're ARMLESS!")],
      [you("Hey, you're just a hand, right? So what do you eat?"), npc("Finger food, of course!")],
    ];
    return play(player, pick(jokes)), true;
  }

  if (trophy.key === 1) {
    if (!owner) return play(player, [you("Hey, a cockatrice!"), npc(`${name} deaded me! That wasn't very nice!`)]), true;
    return play(player, [
      npc("You deaded me!"), you("Well, yes."), npc("What did you do that for?"),
      choose(["A slayer master told me to.", "So I could mount your head on my wall.", "I just wanted to."], (option) => {
        if (option === 1) play(player, [you("A slayer master told me to."), npc("Why do the slayer masters all pick on poor cockatrice?"), you("They pick on lots of other creatures too."), npc("Then mount one of them on your wall and let poor cockatrice rest in peace!")]);
        else if (option === 2) play(player, [you("So I could mount your head on my wall."), npc("Another cockatrice falls victim to the dreaded mirror shield!"), you("Don't take it personally! You look good on my wall!"), npc("I don't care! I think I looked better with a body!")]);
        else play(player, [
          you("I just wanted to."), npc("You dirty rotten swine, you!"), you("Steady on..."),
          npc("I will kill you with my paralyzing-type magic eyes look!"),
          npc("Dots appear in air between eyes and victim. Dot! Dot! Dotty!"),
          you("Er, nothing's happening..."),
          npc("Concentrates mental power. Eyes narrow beak clenches veins on head stand out."),
          npc("Strain!"), you("You're dead, cockatrice. Your eyes are glass beads. It won't work."),
          npc("STRA-A-AIN!"), you("I think I'll leave you to it."),
        ]);
      }),
    ]), true;
  }

  if (trophy.key === 2) {
    if (!owner) return play(player, [npc("What do you want?"), you("Oh, er, nothing!")]), true;
    return play(player, [
      npc("What do you want?"),
      choose(["I want to mock you.", "I want to apologise for killing you.", "I just wanted to check that you're okay.", "Nothing."], (option) => {
        if (option === 1) {
          const insult = `You're a ${pick(["boring", "fat", "hideous", "puny", "smelly", "stupid"])} ${pick(["beetle", "chicken", "egg", "mud", "slime", "worm"])}-${pick(["brained", "eating", "like", "loving", "smelling", "witted"])} ${pick(["basilisk", "idiot", "lizard", "mudworm", "slimeball", "weakling"])}!`;
          play(player, [you("I want to mock you."), npc("All right. Go on then."), you(insult), npc("I'm going back to sleep.")]);
        } else if (option === 2) talkBasiliskApology(player, npc, you);
        else if (option === 3) play(player, [
          you("I just wanted to check that you're okay."),
          npc("Apart from being dead and stuffed and hanging on a wall, you mean?"),
          you("Uh... yeah, apart from that are you okay?"),
          npc("Actually there's something blocking my view of the far wall."),
          you("I don't see anything."),
          npc("Perhaps if you were to move to one side of me."),
          { statement: "You walk to the side of the basilisk head..." },
          you("I still don't see anything."),
          npc("Oh, it's moved away. I can see now."),
        ]);
        else play(player, [you("Nothing."), npc("Leave me alone.")]);
      }),
    ]), true;
  }

  if (trophy.key === 3) {
    if (!owner) return play(player, [npc("I KILL YOU!!!"), you(`No, ${name} kill you!`)]), true;
    return play(player, [
      npc("I KILL YOU!!!"), you("No, I kill you!"), npc("UUUHRG! Now I kill you!"),
      you("How are you going to do that? You're just a head on a wall!"), npc("Uhhhhrrr..."),
      choose(["Why are you so violent?", "I'm sorry I killed you.", "I killed you really easily!", "What do you think about up there?"], (option) => {
        if (option === 1) play(player, [
          you("Why are you so violent?"), npc("You kill me! Uuurgh! That make me angry!"),
          choose(["You seemed pretty angry before I killed you!", "I'm sorry I killed you."], (next) => {
            if (next === 1) play(player, [you("You seemed pretty angry before I killed you!"), npc("I like angry!")]);
            else talkKuraskSorry(player, npc, you);
          }),
        ]);
        else if (option === 2) talkKuraskSorry(player, npc, you);
        else if (option === 3) talkKuraskEasy(player, npc, you);
        else talkKuraskThink(player, npc, you);
      }),
    ]), true;
  }

  if (trophy.key === 4) {
    if (!owner) return play(player, [you(`${name} killed an abyssal demon! Cool!`), npc(`Cool for ${ownerPronoun(house)} maybe. How would you like to be stuck on a wall?`)]), true;
    return play(player, [
      npc("Have you considered visiting THE ABYSS?"),
      choose(["I visit the abyss all the time!", "It's too scary for me!", "Could I get an abyssal whip?"], (option) => {
        if (option === 1) play(player, [
          you("I visit the abyss all the time!"),
          npc("I bet you just rush through it though. Everyone there is in such a rush. No one stops to appreciate the beauty of THE ABYSS."),
          choose(["I have to run through it quickly or I'll die!", "The abyss looks pretty ugly to me."], (next) => {
            if (next === 1) play(player, [you("I have to run through it quickly or I'll die!"), npc("Death is a small thing compared to the beauty of THE ABYSS.")]);
            else play(player, [you("The abyss looks pretty ugly to me."), npc("Poor deluded fool. There is no hope for you at all.")]);
          }),
        ]);
        else if (option === 2) play(player, [
          you("It's too scary for me!"),
          npc("But does not the fear contribute to your appreciation of THE ABYSS?"),
          choose(["No, it's just scary.", "I suppose fear does heighten the senses."], (next) => {
            if (next === 1) play(player, [you("No, it's just scary."), npc("Poor human. You must not judge THE ABYSS by the standards of this world. You must learn to embrace your fear as part of the experience of THE ABYSS.")]);
            else play(player, [you("I suppose fear does heighten the senses."), npc("Then you should enhance them further by raising the stakes. Next time you go to THE ABYSS you should take all your most valuable items with you.")]);
          }),
        ]);
        else play(player, [
          you("Could I get an abyssal whip?"),
          npc("You must take all your gold and all your most valued items, and take them into THE ABYSS without weapons or armour."),
          you("And then will I get an abyssal whip?"),
          npc("You'll get an ABYSSAL WHIPPING!"),
          you("That pun was abyssmal."),
        ]);
      }),
    ]), true;
  }

  if (trophy.key === 5) {
    const heads = kbd();
    const speak = (which, text) => npc(text, heads[which], KBD_NAME[which]);
    if (!owner) {
      return play(player, [
        you(`Hey, ${name} killed the King Black Dragon!`),
        speak("middle", `No ${ownerHim(house)} didn't!`),
        speak("left", `What? Oh, ah, no, of course ${ownerHim(house)} didn't. We're actually an artificial likeness of the King Black Dragon. No one could really kill the King Black Dragon!`),
        speak("middle", "No! We're - I mean, it's - far too powerful!"),
        speak("right", "What are you talking about? Of course we're the King Black Dragon!"),
        speak("middle", "Shut up, you idiot!"),
      ]), true;
    }
    return play(player, [
      speak("middle", "What?"),
      choose(["How do you feel about all the more powerful monsters?", "Which of you heads is..."], (option) => {
        if (option === 1) play(player, [
          you("How do you feel about all the more powerful monsters?"),
          speak("left", "There are no monsters more powerful than us!"),
          speak("middle", "We're the top monster of all Gielinor!"),
          you("No you're not. The Kalphite Queen is more powerful than you!"),
          speak("middle", "Kalphite Queen? What's that?"),
          you("She's a giant insect who lives in the desert."),
          speak("middle", "An insect?"),
          speak("right", "Ha ha ha ha!"),
          speak("left", "No insect could be tougher than us! We're the best!"),
          you("No, she's way tougher than you!"),
          speak("left", "I don't believe it!"),
          speak("middle", "And even if this Kalphite Queen is real, which I doubt, second best isn't bad, is it?"),
          you("But it's not just the Kalphite Queen. What about the TzTok-Jad?"),
          speak("left", "Never heard of it!"),
          you("Or the Dagannoth Rex?"),
          speak("right", "You're making it up!"),
          you("Or the Chaos Elemental?"),
          speak("middle", "Now then, how do you know you're not just making all these monsters up to demoralise us?"),
          you("All right then, what about me?"),
          speak("left", "Puny human! You're not a fearsome monster!"),
          you("I defeated you, didn't I? So I must be stronger than you!"),
          speak("left", "You got lucky! I'll get you next time!"),
          you("Now that you're a stuffed head? I don't think so!"),
        ]);
        else play(player, [
          you("Which of you heads is..."),
          speak("left", "I am!"),
          speak("right", "Shut up! I am!"),
          speak("middle", "Don't be silly! It's obvious that I am!"),
          you("But you don't even know what I was going to say!"),
          speak("middle", "It doesn't matter. I'm the strongest, cleverest, and most attractive. Whatever it is, I am the most of it!"),
          speak("left", "Just a minute. What if it's something bad?"),
          speak("middle", "Good point. What is it you were going to say? Because if it's something good, I'm it, but if it's something bad then it's one of these two ugly mugs."),
          you("I've forgotten what I was going to ask now."),
          speak("right", "Me! I am!"),
          speak("middle", "What?"),
          speak("right", "Sorry, just said that on reflex."),
        ]);
      }),
    ]), true;
  }

  if (trophy.key === 6) {
    if (owner) api.emitCustomEvent("diary:task", { player, diary: "desert", task: KQ_HEAD_TASK });
    if (!owner) {
      return play(player, [
        npc("Soft-thing! How dare you approach the queen of the kalphite?"),
        you(`${name} killed you! I can do what I like.`),
        npc(`${name} killed me but you could not. My successor will be as strong as me. Come down to meet her, she is unafraid.`),
      ]), true;
    }
    return play(player, [
      npc("Soft-thing! How dare you approach the queen of the kalphite?"),
      you("I killed you, remember?"),
      npc("Yes, you killed this queen, but by now another will have risen up! One kalphite may die but the hive goes on!"),
      npc("The kalphite race grows stronger every day, and our young feed on the blood of the soft-things that invade from above!"),
      npc("Someday we will overrun the world again and all soft creatures will die. But we will reserve the worst fate for those who have killed a queen and hung her head in their house."),
      npc("We will lay our eggs in your brain and you will not die until it explodes and a million kalphite emerge to make a grand hive of all the world!"),
      choose(["You don't scare me!", "Please don't kill me!"], (option) => {
        const brave = option === 1;
        play(player, [
          you(brave ? "You don't scare me!" : "Please don't kill me!"),
          npc(brave ? "Your pitiful misplaced confidence is irrelevant. You will all die!" : "Ha ha ha! It is too late for pleading now, pathetic mammal! Your fate is sealed!"),
        ]);
      }),
    ]), true;
  }

  if (trophy.key === 7) {
    const lines = [
      you("A defeated dragon is a good dragon."),
      npc("With the power of my 3 legs, I will get my revenge."),
      you("Sorry to tell you this... but you don't even have 3 legs now, you're a head."),
      npc("Who do I have to blame for this?"),
    ];
    if (!owner) lines.push(you(`You should probably talk to ${name} about that.`));
    else lines.push(you("Erm... about that."), you("Now seems like a good time to run..."));
    return play(player, lines), true;
  }

  if (trophy.key === 8) {
    const lines = [
      you("You look a bit put out there, what's wrong?"),
      npc("I will crush you with the power of all five heads!"),
      you("Well three seem to be missing now!"),
      npc("What? HOW?"),
    ];
    lines.push(you(owner ? "Well it might have been me." : `You should probably talk to ${name} about that.`));
    return play(player, lines), true;
  }

  return false;
}

function talkBasiliskApology(player, npc, you) {
  play(player, [
    you("I want to apologise for killing you."), npc("Go on then."),
    you("I'm, um, very sorry I killed you."), npc("Really sorry?"),
    choose(["No, not really", "Yes, really"], (option) => {
      if (option === 1) play(player, [you("No, not really!"), npc("I don't care.")]);
      else play(player, [
        you("Yes really!"), npc("Really really?"),
        choose(["Yes, really really", "I'm not THAT sorry", "But will you forgive me?", "I promise not to do it again"], (next) => {
          if (next === 1) play(player, [you("Yes, really really!"), npc("Fat lot of good that does, I'm still dead."), ...basiliskAfterReally(player, npc, you)]);
          else if (next === 2) play(player, [you("I'm not THAT sorry!"), npc("I don't care.")]);
          else if (next === 3) play(player, [you("Will you forgive me?"), npc("Of course I'll forgive you!"), you("Really?"), npc("No!")]);
          else talkBasiliskPromise(player, npc, you);
        }),
      ]);
    }),
  ]);
}

function basiliskAfterReally(player, npc, you) {
  return [choose(["I'm not THAT sorry", "But will you forgive me?", "I promise not to do it again"], (option) => {
    if (option === 1) play(player, [you("I'm not THAT sorry!"), npc("I don't care.")]);
    else if (option === 2) play(player, [you("Will you forgive me?"), npc("Of course I'll forgive you!"), you("Really?"), npc("No!")]);
    else talkBasiliskPromise(player, npc, you);
  })];
}

function talkBasiliskPromise(player, npc, you) {
  play(player, [
    you("I promise not to do it again."),
    npc("Of couse you won't do it again, you can only kill me once."),
    choose(["That's why I won't do it again", "But I won't do it to any other basilisks", "Don't start that again!", "Don't push it"], (option) => {
      if (option === 1) play(player, [you("That's why I won't do it again! There'd be no point!"), npc("I don't care.")]);
      else if (option === 2) play(player, [
        you("But I won't do it to any other basilisks!"), npc("Really?"),
        choose(["Yes, really!", "No, not really!"], (next) => {
          if (next === 1) play(player, [you("Yes, really!"), npc("All right then. Apology accepted. Now leave me alone.")]);
          else play(player, [you("No, not really!"), npc("I don't care.")]);
        }),
      ]);
      else if (option === 3) play(player, [you("Don't start that again!"), npc("Leave me alone then.")]);
      else play(player, [you("Don't push it!"), npc("I don't care anyway.")]);
    }),
  ]);
}

function talkKuraskSorry(player, npc, you) {
  play(player, [
    you("I'm sorry I killed you."), npc("I hate sorry! Makes me more angry! WANT TO KILL YOU!"),
    choose(["Please try to calm down!", "I'm not really sorry!"], (option) => {
      if (option === 1) play(player, [you("Please try to calm down!"), npc("Hate calm! Smash it! Hur hur hur!")]);
      else play(player, [you("I'm not really sorry!"), npc("That make me more angry! Uuuurgh!"), you("Is there anything that doesn't make you angry?"), npc("No! I like angry! Hur hur hur!")]);
    }),
  ]);
}

function talkKuraskEasy(player, npc, you) {
  play(player, [
    you("I killed you really easily!"), npc("Uhhhhrrr..."),
    you("Yeah! I could kill you again in my sleep! I think I might go off and kill some other kurask!"),
    npc("Uuuurrrrh! Hate you!"),
    you("What are you going to do about it? Eh? I totally owned you!"),
    npc("Hate you hate you hate you!!!"),
  ]);
}

function talkKuraskThink(player, npc, you) {
  play(player, [
    you("What do you think about up there?"), npc("Think?"),
    you("You know, what goes through your tiny stuffed head?"), npc("Little bugs..."),
    you("You have bugs living in you? Eww!"), npc("Little bugs! Stomp and crush and stomp!"),
    choose(["Yeah! Stomp the bugs!", "What have the bugs done to you?", "You can't, you've got no feet!", "I killed you really easily!"], (option) => {
      if (option === 1) play(player, [
        you("Yeah! Stomp the bugs!"), npc("Stomp crush splat!"),
        npc("Smash! Destroy! Crunch break tear destroy splunch! Hurt wound kill hit punch stab slash kill!"),
        choose(["'Splunch'? That is not a word!", "You said 'kill' twice!", "Yeah! Kill smash destroy!"], (next) => {
          if (next === 1) play(player, [you("'Splunch'? That is not a word!"), npc("I HATE WORDS! Kill all words!")]);
          else if (next === 2) play(player, [you("You said 'kill' twice!"), npc("I like kill! Hur hur hur hur!")]);
          else play(player, [you("Yeah! Kill smash destroy!"), npc("Kill smash destroy! Hur hur hur!")]);
        }),
      ]);
      else if (option === 2) play(player, [you("What have the bugs done to you?"), npc("Skitter skitter through head noise in ears behind eyes."), npc("HATE THEM! Kill kill kill!")]);
      else if (option === 3) play(player, [
        you("You can't, you've got no feet!"), npc("No feet..."),
        npc("Hate lack of feet! Stomp lack of feet! Kill crush destroy smash!"),
        you("That makes no sense! You can't destroy the absence of something!"),
        npc("Hate requirement to make sense! Smash it kill it destroy kill kill!"),
        you("You can't physically destroy an abstract concept! It's impossible!"),
        npc("Hate abstract concepts! Hate impossible! Kill kill kill destroy smash!"),
        you("This is getting both surreal and repetitive."),
      ]);
      else play(player, [
        you("I killed you really easily!"),
        you("Yeah! I could kill you again in my sleep! I think I might go off and kill some other kurask!"),
        npc("Uuuurrrrh! Hate you!"),
        you("What are you going to do about it? Eh? I totally owned you!"),
        npc("Hate you hate you hate you!!!"),
      ]);
    }),
  ]);
}

function talkToKqHead(player, house) {
  talk(player, { house, display: { tier: 3 } }, { key: 6 });
}

Object.assign(module.exports, { talk, talkToKqHead, chathead });
