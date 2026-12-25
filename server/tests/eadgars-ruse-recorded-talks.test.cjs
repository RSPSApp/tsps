// Run after `yarn build`: node --test tests/eadgars-ruse-recorded-talks.test.cjs
//
// Eadgar's Ruse, every talk of a whole live run: its lines and menus, and the line with which the stage moves
// and an item comes or goes. Written from rsprox.com ecddac52ebfe4430917c02d771fcb34f (revision 243, its ticks below);
// bf3b46f2ea5a4bee9c8b8d35a2f84f63 (243) and 0938ca90e1c54e09abfbf0d21f3526e2 (241) agree on every line they share.
// Real packets, every plugin, the real transcripts and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, open, watch, goOn, pack } = require("./helpers/eadgars-ruse.cjs");

const GREETING = "Welcome to Mad Eadgar's!";
const HATCH = "hatch", RACK = "rack";
const SUPPLIES = ["LOGS", ...Array(5).fill("RAW_CHICKEN"), ...Array(10).fill("GRAIN"), "DIRTY_ROBE"];
const MESSAGE_BOX = 229, PLAYER_BOX = 217, NPC_BOX = 231, MENU = 219;

before(setup);
after(h.teardown);

/** [speaker, words, what else came with it], or ["menu", options, { pick }], ["box", words], ["closed"]. */
const TALKS = {
  // t411-452
  "the start": [{ stage: 0, npc: "SANFEW" }, [
    ["Sanfew", "What can I do for you young 'un?"],
    ["menu", "Have you any more work for me, to help reclaim the circle?|Actually, I don't need to speak to you.", { pick: 1 }],
    ["player", "Have you any more work for me, to help reclaim the circle?"],
    ["Sanfew", "Ah, you've come just in time. I need a certain herb for the next part of the purification ritual..."],
    ["Sanfew", "It used to be quite common, but nowadays only the trolls know where to find it. They use it in their cooking, you see. It's a very prized ingredient."],
    ["player", "And what exactly do you want me to do?"],
    ["Sanfew", "Journey to the north into the land of the trolls, and find the secret of the herb the trolls call 'goutweed'."],
    ["Sanfew", "My friend Eadgar lives in the area, and he may be able to help you. Bring some goutweed back and I will teach you something useful."],
    ["menu", "Yes.|No.", { pick: 1 }],
    ["player", "I'll do it.", { stage: 10 }],
    ["Sanfew", "Thank you, adventurer!"],
    ["closed"],
  ]],
  // t811-839
  "Eadgar, asked for goutweed": [{ stage: 10, npc: "EADGAR" }, [
    ["player", "Hi!"],
    ["Eadgar", "Welcome to Mad Eadgar's! Happiness in a bowl!"],
    ["Eadgar", "Would you care to sample our delicious home cooking?"],
    ["menu", "I need to find some goutweed.|Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 1 }],
    ["player", "I need to find some goutweed. Sanfew said you might be able to help."],
    ["Eadgar", "Sanfew, you say? Ah, haven't seen him in a while..."],
    ["Eadgar", "Goutweed is used as an ingredient in troll cooking. You should ask one of their cooks.", { stage: 15 }],
    ["closed"],
  ]],
  // t970-1006
  "Burntmeat, asked for goutweed": [{ stage: 15, npc: "BURNTMEAT" }, [
    ["player", "Er, hi."],
    ["Burntmeat", "Hmm? What human do in troll kitchen? Burntmeat tired of cooking goats. Human look tasty."],
    ["player", "Oh, you don't want to eat me! I'm a tough, hardened adventurer, not tender or tasty at all!"],
    ["Burntmeat", "Hmm. Burntmeat think you probably right. What human doing here?"],
    ["player", "I'm on a quest to find some goutweed."],
    ["Burntmeat", "Bwahahaha! Burntmeat not give his greatest cooking secret away so easily."],
    ["Burntmeat", "But Burntmeat also has quest for human!"],
    ["player", "Really? What is it?"],
    ["Burntmeat", "Bring back a tasty human for Burntmeat's stew. If you find tasty human, Burntmeat will give you good reward."],
    ["player", "Right. I'll just...go fetch that for you then. Bye!", { stage: 25 }],
    ["closed"],
  ]],
  // t1140-1181
  "Eadgar's plan": [{ stage: 25, npc: "EADGAR" }, [
    ["Eadgar", "Oh, it's you. Have you talked to the troll cook yet?"],
    ["player", "I talked to the troll cook but he wouldn't tell me anything, and now he wants me to find him some tasty human for his stew."],
    ["Eadgar", "Oh dear, that's no good. You can't just go hand over a human to those trolls..."],
    ["Eadgar", "Aha! I have a plan!"],
    ["player", "Really?"],
    ["Eadgar", "Yes! It's bound to work. First of all, I will need a parrot!", { stage: 30 }],
    ["player", "A PARROT? Where am I going to find one of those?"],
    ["Eadgar", "At the zoo, where else?"],
    ["Eadgar", "Anything else I can do for you?"],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar."],
    ["Eadgar", "Your loss!"],
    ["closed"],
  ]],
  // t1241-1257
  "Parroty Pete, what they eat": [{ stage: 30, npc: "PARROTY_PETE" }, [
    ["Parroty Pete", "Good day, good day. Come to admire the new parrot aviary have we?"],
    ["menu", "It's very nice.|When did you add it?|What do you feed them?", { pick: 3 }],
    ["player", "What do you feed them?"],
    ["Parroty Pete", "Well, fruit and grain mostly. I try to give them a balanced diet, but their favourite treat is pineapple chunks."],
    ["closed"],
  ]],
  // t1258-1274
  "Parroty Pete, when he added it": [{ stage: 30, npc: "PARROTY_PETE" }, [
    ["Parroty Pete", "Good day, good day. Come to admire the new parrot aviary have we?"],
    ["menu", "It's very nice.|When did you add it?|What do you feed them?", { pick: 2 }],
    ["player", "When did you add it?"],
    ["Parroty Pete", "Just recently. It would have been sooner, but some wretch thought it would be amusing to replace their drinking water with vodka. The vet had to nurse them back to health for weeks!"],
    ["closed"],
  ]],
  // t1286-1319
  "the hatch": [{ stage: 30, on: HATCH, items: ["ALCO_CHUNKS"] }, [
    ["box", "You manage to attract a parrot and catch it.", { pack: [] }],
    ["player", "Hah! Got you now!"],
    ["Parrot", "Sqwaawk...*hic*"],
    ["Parroty Pete", "Hey! What are you doing with that parrot?"],
    ["player", "Nothing."],
    ["Parroty Pete", "It looks drunk! You should NEVER feed alcohol to a parrot!"],
    ["player", "Well, good thing I found it! I'll just take it to the vet for you, shall I?"],
    ["Parroty Pete", "Oh, thank you! We're ever so busy here at the Zoo."],
    ["closed", { pack: ["DRUNK_PARROT"] }],
  ]],
  // t1613-1694
  "Eadgar, shown the parrot": [{ stage: 30, npc: "EADGAR", items: ["DRUNK_PARROT"] }, [
    ["Eadgar", "Oh, it's you. Have you got me a parrot yet?"],
    ["Parrot", "Raaawk! Polly wanna cracker!"],
    ["player", "Here it is! Now are you going to explain your plan?"],
    ["Eadgar", "Yes, yes, of course. It's quite ingenious really!"],
    ["Eadgar", "What we need is something that looks like a human, sounds like a human, smells like a human and tastes like a human."],
    ["player", "How are we going to make it look like a human?"],
    ["Eadgar", "We'll just make a scarecrow. We'll need logs, and 10 sheaves of wheat for stuffing."],
    ["player", "How are we going to make it sound like a human?"],
    ["Eadgar", "That's what the parrot's for, of course."],
    ["Parrot", "Who's a pretty boy then?"],
    ["Eadgar", "Although the trolls might get suspicious if it doesn't say what they expect a human to say..."],
    ["Eadgar", "You should hide it for a while somewhere it can pick up some more appropriate catchphrases."],
    ["player", "How are we going to make it smell like a human?"],
    ["Eadgar", "Well, we'll need to dress it up anyway; if we use dirty clothes it'll smell human to the trolls."],
    ["Eadgar", "I'm a man of few clothes myself, so you might want to ask old Sanfew about that one."],
    ["player", "And how are we going to make it taste like a human?"],
    ["Eadgar", "That's easy, we'll just stuff it with a few chickens. Everything tastes like chicken! Five raw chickens should be enough."],
    ["Eadgar", "That's the plan. Anything else I can do for you?", { stage: 50 }],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar."],
    ["Eadgar", "Your loss!"],
    ["closed"],
  ]],
  // t2186-2218
  "Tegid's robe": [{ stage: 60, npc: "TEGID" }, [
    ["player", "So, you're doing laundry, eh?"],
    ["Tegid", "Yes. What is it to you?"],
    ["player", "Nice day for it."],
    ["Tegid", "I suppose it is."],
    ["player", "You wouldn't be able to spare any of those dirty robes by any chance? It's a matter of the utmost importance."],
    ["Tegid", "What? No! These are my robes!"],
    ["menu", "Fine.|Sanfew won't be happy...|You'll give me those robes right now...", { pick: 2 }],
    ["player", "I'm sure Sanfew won't be happy when I tell him it's your fault he can't perform the purification ritual."],
    ["Tegid", "What? Oh well, if it's a matter of that much importance, I suppose you can borrow one..."],
    ["closed", { pack: ["DIRTY_ROBE"] }],
  ]],
  // t2524-2587
  "everything handed in at once": [{ stage: 60, npc: "EADGAR", items: SUPPLIES }, [
    ["player", "I hid the parrot under the rack in the troll prison."],
    ["Eadgar", "Good work. How about those other items?", { stage: 70 }],
    ["player", "I have the logs, five chickens, ten bundles of grain and the dirty clothes.", { pack: [] }],
    ["Eadgar", "That's everything!"],
    ["Eadgar", "Good, good, everything is almost finished."],
    ["Eadgar", "Of course, we can't just give him the dummy and expect to get anything useful out of him."],
    ["player", "Oh?"],
    ["Eadgar", "No, of course not. We need to make sure he'll tell you what you need to know."],
    ["player", "And how do we do that?"],
    ["Eadgar", "I happen to know that the trolls are susceptible to a certain kind of plant that grows around this mountain. I call it Troll Thistle. If properly prepared, it can be made into a sort of Troll truth potion."],
    ["player", "How do you prepare it?"],
    ["Eadgar", "You'll have to dry it in a fire, then grind it and mix it into a potion with Ranarr weed."],
    ["player", "Okay, I'll be back with that soon.", { stage: 80 }],
    ["Eadgar", "Anything else I can do for you?"],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar."],
    ["Eadgar", "Your loss!"],
    ["closed"],
  ]],
  // t2693-2701
  "the potion": [{ stage: 80, npc: "EADGAR", items: ["TROLL_POTION"] }, [
    ["player", "I've got the troll truth potion."],
    ["Eadgar", "Excellent, thank you. Now just go fetch that poor parrot back, it's probably had enough by now.", { stage: 85, pack: [] }],
    ["closed"],
  ]],
  // t2960-2975
  "the parrot under the rack": [{ stage: 85, on: RACK }, [
    ["box", "You look under the rack and find the drunk parrot."],
    ["Parrot", "Ah, hello Sir. Could you please free me? I seem to have ... OW! What are you doing? That's my spleen!"],
    ["player", "I think it's probably heard enough."],
    ["closed", { stage: 86, pack: ["DRUNK_PARROT"] }],
  ]],
  // t3122-3144
  "the fake man": [{ stage: 86, npc: "EADGAR", items: ["DRUNK_PARROT"] }, [
    ["player", "I've brought the parrot."],
    ["Eadgar", "Hand it here...there we go! Can you tell this isn't a bona fide human being? I sure can't!"],
    ["Fake man", "What am I doing here? Ow! Where's the rest of the Guard? Agh! I won't tell you anything!", { stage: 87, pack: ["FAKE_MAN"] }],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar."],
    ["Eadgar", "Your loss!"],
    ["closed"],
  ]],
  // t3279-3334
  "Burntmeat, given the fake man": [{ stage: 87, npc: "BURNTMEAT", items: ["FAKE_MAN"] }, [
    ["Burntmeat", "Did you find tasty human? Burntmeat smell something good."],
    ["player", "Yes! Look!"],
    ["Fake man", "Heeeeeeelp!"],
    ["Burntmeat", "Ah, dat look like nice tasty human."],
    ["Fake man", "Aaaargh! Somebody save me!"],
    ["Burntmeat", "Yep, sound like human too. Burntmeat put it in stew. Good work, human. Burntmeat give precious reward."],
    ["player", "This is burnt meat.", { stage: 90, pack: ["BURNT_MEAT"] }],
    ["Burntmeat", "It first thing I ever try to cook! Very precious to Burntmeat."],
    ["player", "Thank you... and how's the stew?"],
    ["Burntmeat", "Slurp, mmm... Human stew cheer Burntmeat up!"],
    ["menu", "So, where can I get some goutweed?|I'll be going now.", { pick: 1 }],
    ["player", "So, where can I get some goutweed?"],
    ["Burntmeat", "Hah! Trolls pick it all until none left, many years ago. Only remaining stock in storeroom."],
    ["Burntmeat", "It well guarded, and Burntmeat hide key in fake bottom of kitchen drawer. Nobody find it there."],
    ["player", "That's some well-guarded secret alright. I'll just be off on my way now."],
    ["closed"],
  ]],
  // t3752-3769
  "Sanfew, given the goutweed": [{ stage: 100, npc: "SANFEW", items: ["GOUTWEED"] }, [
    ["Sanfew", "What can I do for you young 'un?"],
    ["player", "I have some goutweed!", { pack: [] }],
    ["Sanfew", "Excellent! I will be able to complete the next part of the ritual now. I will teach you a new spell and give you some of my knowledge in Herblore as a token of thanks."],
    ["Sanfew", "If you ever come across more goutweed, bring it to me; I don't need any more for the ritual, but it's still quite difficult for me to get. I'll exchange it for some other herbs."],
    ["closed", { stage: 110 }],
  ]],
};

for (const [name, [start, lines]] of Object.entries(TALKS)) {
  test(`${name}: as recorded`, async (t) => {
    const f = await open(t, start);
    const seen = watch(f);
    let stage = start.stage, carried = [...(start.items ?? [])].sort();
    for (const [index, [who, text, ...rest]] of lines.entries()) {
      const { pick, ...moved } = rest[0] ?? (who === "closed" ? text ?? {} : {});
      const what = `line ${index + 1}, ${who}: ${text}`;
      const group = f.player.getPacketSender().getChatboxGroupId();
      if (who === "closed") {
        for (let i = 0; i < 2; i++) h.tick(f);
        assert.equal(h.shown(f), null, what);
      } else {
        const shown = h.shown(f);
        assert.ok(shown, `${what}: nothing is up`);
        // The greeting is one of four (below); this run had this one.
        if (text.startsWith(GREETING)) assert.ok(shown.text.startsWith(GREETING), what);
        else assert.equal(shown.text, text, what);
        assert.equal(group, who === "menu" ? MENU : who === "box" ? MESSAGE_BOX : who === "player" ? PLAYER_BOX : NPC_BOX, what);
        if (who !== "menu" && who !== "box") assert.equal(shown.who, who === "player" ? "PLAYER" : who, what);
      }
      stage = moved.stage ?? stage;
      carried = moved.pack ?? carried;
      assert.equal(h.stage(f), stage, `${what}: stage`);
      assert.equal(seen.varp(335) ?? start.stage, stage, `${what}: varp 335`);
      if (start.npc !== "SANFEW" || stage !== 110) assert.deepEqual(pack(f), [...carried].sort(), `${what}: pack`);
      if (who !== "closed") await goOn(f, pick);
    }
  });
}

test("Eadgar's greeting is one of his four, as Transcript:Eadgar has them", async (t) => {
  const said = new Set();
  for (let i = 0; i < 60 && said.size < 4; i++) {
    const f = await open(t, { stage: i % 2 ? 110 : 10, npc: "EADGAR" });
    await goOn(f);
    said.add(h.shown(f).text);
  }
  assert.deepEqual([...said].sort(), ["Happiness in a bowl!", "Serving all day, every day!", "We don't serve trolls!", "You'll never want to leave!"]
    .map((words) => `${GREETING} ${words}`));
});
