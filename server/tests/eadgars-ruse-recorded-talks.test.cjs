// Run after `yarn build`: node --test tests/eadgars-ruse-recorded-talks.test.cjs
//
// Eadgar's Ruse, every talk of a whole live run: its lines, chat heads and menus, and the line with which the stage moves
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

const USUAL_MENU = "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.";
const USUAL_START = [["player", "Hi!", 567], ["Eadgar", GREETING, 567], ["Eadgar", "Would you care to sample our delicious home cooking?", 567]];
const STEW_ASKED = [
  ["player", "What do you have to offer?", 575],
  ["Eadgar", "The chef's recommendation for today is mountain goat stew. I'll give some stew in exchange for logs for my fire. They're hard to come by around here.", 569],
  ["menu", "I'd like some mountain goat stew, please.|No thanks, Eadgar.", { pick: 1 }],
  ["player", "I'd like some mountain goat stew, please.", 588],
];
/** Head 567 with each: 0938ca90 t3725 and rsprox.net 739 t370, ecddac52 t815, a1475de8 t2164; "You'll never ..." by the others (ours). */
const GREETINGS = ["Happiness in a bowl!", "Serving all day, every day!", "We don't serve trolls!", "You'll never want to leave!"];

/** [speaker, words, head, what else came with it], or ["menu", options, { pick }], ["box", words], ["closed"]. */
const TALKS = {
  // t411-452
  "the start": [{ stage: 0, npc: "SANFEW" }, [
    ["Sanfew", "What can I do for you young 'un?", 554],
    ["menu", "Have you any more work for me, to help reclaim the circle?|Actually, I don't need to speak to you.", { pick: 1 }],
    ["player", "Have you any more work for me, to help reclaim the circle?", 589],
    ["Sanfew", "Ah, you've come just in time. I need a certain herb for the next part of the purification ritual...", 568],
    ["Sanfew", "It used to be quite common, but nowadays only the trolls know where to find it. They use it in their cooking, you see. It's a very prized ingredient.", 590],
    ["player", "And what exactly do you want me to do?", 588],
    ["Sanfew", "Journey to the north into the land of the trolls, and find the secret of the herb the trolls call 'goutweed'.", 589],
    ["Sanfew", "My friend Eadgar lives in the area, and he may be able to help you. Bring some goutweed back and I will teach you something useful.", 590],
    ["menu", "Yes.|No.", { pick: 1 }],
    ["player", "I'll do it.", 567, { stage: 10 }],
    ["Sanfew", "Thank you, adventurer!", 567],
    ["closed"],
  ]],
  // t811-839
  "Eadgar, asked for goutweed": [{ stage: 10, npc: "EADGAR" }, [
    ["player", "Hi!", 567],
    ["Eadgar", "Welcome to Mad Eadgar's! Happiness in a bowl!", 567],
    ["Eadgar", "Would you care to sample our delicious home cooking?", 567],
    ["menu", "I need to find some goutweed.|Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 1 }],
    ["player", "I need to find some goutweed. Sanfew said you might be able to help.", 589],
    ["Eadgar", "Sanfew, you say? Ah, haven't seen him in a while...", 554],
    ["Eadgar", "Goutweed is used as an ingredient in troll cooking. You should ask one of their cooks.", 589, { stage: 15 }],
    ["closed"],
  ]],
  // t970-1006
  "Burntmeat, asked for goutweed": [{ stage: 15, npc: "BURNTMEAT" }, [
    ["player", "Er, hi.", 588],
    ["Burntmeat", "Hmm? What human do in troll kitchen? Burntmeat tired of cooking goats. Human look tasty.", 568],
    ["player", "Oh, you don't want to eat me! I'm a tough, hardened adventurer, not tender or tasty at all!", 597],
    ["Burntmeat", "Hmm. Burntmeat think you probably right. What human doing here?", 589],
    ["player", "I'm on a quest to find some goutweed.", 588],
    ["Burntmeat", "Bwahahaha! Burntmeat not give his greatest cooking secret away so easily.", 606],
    ["Burntmeat", "But Burntmeat also has quest for human!", 567],
    ["player", "Really? What is it?", 554],
    ["Burntmeat", "Bring back a tasty human for Burntmeat's stew. If you find tasty human, Burntmeat will give you good reward.", 569],
    ["player", "Right. I'll just...go fetch that for you then. Bye!", 596, { stage: 25 }],
    ["closed"],
  ]],
  // t1140-1181
  "Eadgar's plan": [{ stage: 25, npc: "EADGAR" }, [
    ["Eadgar", "Oh, it's you. Have you talked to the troll cook yet?", 588],
    ["player", "I talked to the troll cook but he wouldn't tell me anything, and now he wants me to find him some tasty human for his stew.", 612],
    ["Eadgar", "Oh dear, that's no good. You can't just go hand over a human to those trolls...", 611],
    ["Eadgar", "Aha! I have a plan!", 567],
    ["player", "Really?", 567],
    ["Eadgar", "Yes! It's bound to work. First of all, I will need a parrot!", 568, { stage: 30 }],
    ["player", "A PARROT? Where am I going to find one of those?", 575],
    ["Eadgar", "At the zoo, where else?", 567],
    ["Eadgar", "Anything else I can do for you?", 588],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar.", 588],
    ["Eadgar", "Your loss!", 567],
    ["closed"],
  ]],
  // t1241-1257
  "Parroty Pete, what they eat": [{ stage: 30, npc: "PARROTY_PETE" }, [
    ["Parroty Pete", "Good day, good day. Come to admire the new parrot aviary have we?", 568],
    ["menu", "It's very nice.|When did you add it?|What do you feed them?", { pick: 3 }],
    ["player", "What do you feed them?", 554],
    ["Parroty Pete", "Well, fruit and grain mostly. I try to give them a balanced diet, but their favourite treat is pineapple chunks.", 569],
    ["closed"],
  ]],
  // t1258-1274
  "Parroty Pete, when he added it": [{ stage: 30, npc: "PARROTY_PETE" }, [
    ["Parroty Pete", "Good day, good day. Come to admire the new parrot aviary have we?", 568],
    ["menu", "It's very nice.|When did you add it?|What do you feed them?", { pick: 2 }],
    ["player", "When did you add it?", 554],
    ["Parroty Pete", "Just recently. It would have been sooner, but some wretch thought it would be amusing to replace their drinking water with vodka. The vet had to nurse them back to health for weeks!", 613],
    ["closed"],
  ]],
  // t1286-1319
  "the hatch": [{ stage: 30, on: HATCH, items: ["ALCO_CHUNKS"] }, [
    ["box", "You manage to attract a parrot and catch it.", { pack: [] }],
    ["player", "Hah! Got you now!", 567],
    ["Parrot", "Sqwaawk...*hic*", 9],
    ["Parroty Pete", "Hey! What are you doing with that parrot?", 614],
    ["player", "Nothing.", 592],
    ["Parroty Pete", "It looks drunk! You should NEVER feed alcohol to a parrot!", 597],
    ["player", "Well, good thing I found it! I'll just take it to the vet for you, shall I?", 568],
    ["Parroty Pete", "Oh, thank you! We're ever so busy here at the Zoo.", 567],
    ["closed", { pack: ["DRUNK_PARROT"] }],
  ]],
  // t1613-1694
  "Eadgar, shown the parrot": [{ stage: 30, npc: "EADGAR", items: ["DRUNK_PARROT"] }, [
    ["Eadgar", "Oh, it's you. Have you got me a parrot yet?", 588],
    ["Parrot", "Raaawk! Polly wanna cracker!", 9],
    ["player", "Here it is! Now are you going to explain your plan?", 567],
    ["Eadgar", "Yes, yes, of course. It's quite ingenious really!", 567],
    ["Eadgar", "What we need is something that looks like a human, sounds like a human, smells like a human and tastes like a human.", 590],
    ["player", "How are we going to make it look like a human?", 554],
    ["Eadgar", "We'll just make a scarecrow. We'll need logs, and 10 sheaves of wheat for stuffing.", 589],
    ["player", "How are we going to make it sound like a human?", 554],
    ["Eadgar", "That's what the parrot's for, of course.", 567],
    ["Parrot", "Who's a pretty boy then?", 9],
    ["Eadgar", "Although the trolls might get suspicious if it doesn't say what they expect a human to say...", 589],
    ["Eadgar", "You should hide it for a while somewhere it can pick up some more appropriate catchphrases.", 589],
    ["player", "How are we going to make it smell like a human?", 554],
    ["Eadgar", "Well, we'll need to dress it up anyway; if we use dirty clothes it'll smell human to the trolls.", 589],
    ["Eadgar", "I'm a man of few clothes myself, so you might want to ask old Sanfew about that one.", 589],
    ["player", "And how are we going to make it taste like a human?", 554],
    ["Eadgar", "That's easy, we'll just stuff it with a few chickens. Everything tastes like chicken! Five raw chickens should be enough.", 569],
    ["Eadgar", "That's the plan. Anything else I can do for you?", 588, { stage: 50 }],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar.", 588],
    ["Eadgar", "Your loss!", 567],
    ["closed"],
  ]],
  // t2186-2218
  "Tegid's robe": [{ stage: 60, npc: "TEGID" }, [
    ["player", "So, you're doing laundry, eh?", 567],
    ["Tegid", "Yes. What is it to you?", 588],
    ["player", "Nice day for it.", 567],
    ["Tegid", "I suppose it is.", 588],
    ["player", "You wouldn't be able to spare any of those dirty robes by any chance? It's a matter of the utmost importance.", 555],
    ["Tegid", "What? No! These are my robes!", 614],
    ["menu", "Fine.|Sanfew won't be happy...|You'll give me those robes right now...", { pick: 2 }],
    ["player", "I'm sure Sanfew won't be happy when I tell him it's your fault he can't perform the purification ritual.", 589],
    ["Tegid", "What? Oh well, if it's a matter of that much importance, I suppose you can borrow one...", 568],
    ["closed", { pack: ["DIRTY_ROBE"] }],
  ]],
  // t2524-2587
  "everything handed in at once": [{ stage: 60, npc: "EADGAR", items: SUPPLIES }, [
    ["player", "I hid the parrot under the rack in the troll prison.", 567],
    ["Eadgar", "Good work. How about those other items?", 567, { stage: 70 }],
    ["player", "I have the logs, five chickens, ten bundles of grain and the dirty clothes.", 589, { pack: [] }],
    ["Eadgar", "That's everything!", 588],
    ["Eadgar", "Good, good, everything is almost finished.", 567],
    ["Eadgar", "Of course, we can't just give him the dummy and expect to get anything useful out of him.", 589],
    ["player", "Oh?", 588],
    ["Eadgar", "No, of course not. We need to make sure he'll tell you what you need to know.", 589],
    ["player", "And how do we do that?", 554],
    ["Eadgar", "I happen to know that the trolls are susceptible to a certain kind of plant that grows around this mountain. I call it Troll Thistle. If properly prepared, it can be made into a sort of Troll truth potion.", 591],
    ["player", "How do you prepare it?", 554],
    ["Eadgar", "You'll have to dry it in a fire, then grind it and mix it into a potion with Ranarr weed.", 589],
    ["player", "Okay, I'll be back with that soon.", 588, { stage: 80 }],
    ["Eadgar", "Anything else I can do for you?", 588],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar.", 588],
    ["Eadgar", "Your loss!", 567],
    ["closed"],
  ]],
  // t2693-2701
  "the potion": [{ stage: 80, npc: "EADGAR", items: ["TROLL_POTION"] }, [
    ["player", "I've got the troll truth potion.", 567],
    ["Eadgar", "Excellent, thank you. Now just go fetch that poor parrot back, it's probably had enough by now.", 568, { stage: 85, pack: [] }],
    ["closed"],
  ]],
  // t2960-2975
  "the parrot under the rack": [{ stage: 85, on: RACK }, [
    ["box", "You look under the rack and find the drunk parrot."],
    ["Parrot", "Ah, hello Sir. Could you please free me? I seem to have ... OW! What are you doing? That's my spleen!", 9],
    ["player", "I think it's probably heard enough.", 567],
    ["closed", { stage: 86, pack: ["DRUNK_PARROT"] }],
  ]],
  // t3122-3144
  "the fake man": [{ stage: 86, npc: "EADGAR", items: ["DRUNK_PARROT"] }, [
    ["player", "I've brought the parrot.", 567],
    ["Eadgar", "Hand it here...there we go! Can you tell this isn't a bona fide human being? I sure can't!", 568],
    ["Fake man", "What am I doing here? Ow! Where's the rest of the Guard? Agh! I won't tell you anything!", -1, { stage: 87, pack: ["FAKE_MAN"] }],
    ["menu", "Why do you live so close to the trolls?|What do you have to offer?|No thanks, Eadgar.", { pick: 3 }],
    ["player", "No thanks, Eadgar.", 588],
    ["Eadgar", "Your loss!", 567],
    ["closed"],
  ]],
  // t3279-3334
  "Burntmeat, given the fake man": [{ stage: 87, npc: "BURNTMEAT", items: ["FAKE_MAN"] }, [
    ["Burntmeat", "Did you find tasty human? Burntmeat smell something good.", 568],
    ["player", "Yes! Look!", 567],
    ["Fake man", "Heeeeeeelp!", -1],
    ["Burntmeat", "Ah, dat look like nice tasty human.", 567],
    ["Fake man", "Aaaargh! Somebody save me!", -1],
    ["Burntmeat", "Yep, sound like human too. Burntmeat put it in stew. Good work, human. Burntmeat give precious reward.", 568],
    ["player", "This is burnt meat.", 588, { stage: 90, pack: ["BURNT_MEAT"] }],
    ["Burntmeat", "It first thing I ever try to cook! Very precious to Burntmeat.", 568],
    ["player", "Thank you... and how's the stew?", 588],
    ["Burntmeat", "Slurp, mmm... Human stew cheer Burntmeat up!", 567],
    ["menu", "So, where can I get some goutweed?|I'll be going now.", { pick: 1 }],
    ["player", "So, where can I get some goutweed?", 588],
    ["Burntmeat", "Hah! Trolls pick it all until none left, many years ago. Only remaining stock in storeroom.", 568],
    ["Burntmeat", "It well guarded, and Burntmeat hide key in fake bottom of kitchen drawer. Nobody find it there.", 568],
    ["player", "That's some well-guarded secret alright. I'll just be off on my way now.", 568],
    ["closed"],
  ]],
  // From here on rsprox.net 739 (revision 233), after the quest: t50-212
  "Eadgar, why he lives there": [{ stage: 110, npc: "EADGAR" }, [
    ...USUAL_START,
    ["menu", USUAL_MENU, { pick: 1 }],
    ["player", "Why do you live so close to the trolls? Isn't it dangerous?", 576],
    ["Eadgar", "Well, I suppose I do keep getting captured by the trolls and thrown in prison...But they always release me in the end, I'm far too old and skinny for their tastes.", 569],
    ["Eadgar", "In any case, this is my home, and I'm not leaving it. And this area has the tastiest goats!", 568],
    ["closed"],
  ]],
  // t368-382
  "Eadgar's stew, without logs": [{ stage: 110, npc: "EADGAR" }, [
    ...USUAL_START,
    ["menu", USUAL_MENU, { pick: 2 }],
    ...STEW_ASKED,
    ["Eadgar", "You don't have any logs! I may be mad, but I'm not stupid!", 615],
    ["closed"],
  ]],
  // t830-850: yew logs in an earlier slot than ordinary ones
  "Eadgar's stew": [{ stage: 110, npc: "EADGAR", items: ["YEW_LOGS", "LOGS"] }, [
    ...USUAL_START,
    ["menu", USUAL_MENU, { pick: 2 }],
    ...STEW_ASKED,
    ["Eadgar", "Here you go! Enjoy!", 567, { pack: ["LOGS"] }],
    ["closed"],
  ]],
  // t601-616
  "Eadgar, turned down": [{ stage: 110, npc: "EADGAR" }, [
    ...USUAL_START,
    ["menu", USUAL_MENU, { pick: 3 }],
    ["player", "No thanks, Eadgar.", 588],
    ["Eadgar", "Your loss!", 567],
    ["closed"],
  ]],
  // ecddac52 t3752-3769
  "Sanfew, given the goutweed": [{ stage: 100, npc: "SANFEW", items: ["GOUTWEED"] }, [
    ["Sanfew", "What can I do for you young 'un?", 554],
    ["player", "I have some goutweed!", 567, { pack: [] }],
    ["Sanfew", "Excellent! I will be able to complete the next part of the ritual now. I will teach you a new spell and give you some of my knowledge in Herblore as a token of thanks.", 570],
    ["Sanfew", "If you ever come across more goutweed, bring it to me; I don't need any more for the ritual, but it's still quite difficult for me to get. I'll exchange it for some other herbs.", 591],
    ["closed", { stage: 110 }],
  ]],
};

for (const [name, [start, lines]] of Object.entries(TALKS)) {
  test(`${name}: as recorded`, async (t) => {
    const f = await open(t, start);
    const seen = watch(f);
    let stage = start.stage, carried = [...(start.items ?? [])].sort();
    for (const [index, [who, text, ...rest]] of lines.entries()) {
      const head = typeof rest[0] === "number" ? rest.shift() : undefined;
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
        if (head !== undefined) {
          assert.equal(shown.who, who === "player" ? "PLAYER" : who, what);
          assert.equal(seen.head(), head, `${what}: head`);
        }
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

test("Eadgar's greeting is one of his four, with the same head, on the quest's page and on his own", async (t) => {
  // Whichever of the four his own page rolls first, the one he says decides the head.
  const random = Math.random;
  const all = new Set();
  for (const stage of [0, 10, 110]) for (const i of GREETINGS.keys()) for (const rolled of [0, 0.3, 0.6, 0.9]) {
    const f = await open(t, { stage, npc: "EADGAR" });
    const seen = watch(f);
    let calls = 0;
    // The roll of the page comes first, then his own; the order in GREETINGS is not the plugin's, so all four are looked for below.
    Math.random = () => (calls++ === 0 ? rolled : i / 4 + 0.1);
    try { await goOn(f); } finally { Math.random = random; }
    all.add(h.shown(f).text);
    assert.equal(seen.head(), 567, `stage ${stage}: ${h.shown(f).text}, rolled ${rolled}`);
  }
  assert.deepEqual([...all].sort(), GREETINGS.map((words) => `${GREETING} ${words}`));
});

test("every head in the data is one a talk above plays, and the other way round", () => {
  const heads = {};
  const put = (who, words, head) => { (heads[who] ??= {})[words] = head; };
  // The transcript's own words for the line the plugin fills in.
  const SUPPLIES_LINE = "I have [no/the] logs, [no/one/two/three/four/five] [chicken/chickens], [no/one/two/three/four/five/six/seven/eight/nine/ten] [bundle/bundles] of grain and [no/the] dirty clothes.";
  for (const [, lines] of Object.values(TALKS)) for (const [who, words, head] of lines) {
    if (typeof head !== "number" || words === GREETING) continue;
    put(who, words.startsWith("I have the logs, five chickens") ? SUPPLIES_LINE : words, head);
  }
  for (const words of GREETINGS) put("Eadgar", `${GREETING} ${words}`, 567);
  const { $comment, ...data } = require("../plugins/quests/data/eadgars-ruse-chatheads.json");
  assert.deepEqual(data, heads);
});
