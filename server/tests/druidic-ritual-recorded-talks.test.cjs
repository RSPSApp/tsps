// Run after `yarn build`: node --test tests/druidic-ritual-recorded-talks.test.cjs
//
// Druidic Ritual, every talk of a whole live run: its lines, their rows and chat heads, its menus, and the line with
// which varp 80 moves and the meats go. Written from rsprox.com 3dd07e20f24e4a20a3072093368e7bac (revision 243, its
// ticks below); 8ccd46aa7e174081b84ee5ea597a41aa (243) has the same heads on every line.
// Real packets, every plugin, the real transcripts and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { watch, goOn, pack } = require("./helpers/eadgars-ruse.cjs");

const PLACES = { KAQEMEEX: [[2925, 3485, 0], [2925, 3486, 0]], SANFEW: [[2899, 3428, 1], [2899, 3429, 1]] };
const MEATS = ["ENCHANTED_BEEF", "ENCHANTED_RAT", "ENCHANTED_BEAR", "ENCHANTED_CHICKEN"];
const PLAYER_BOX = 217, MENU = 219, NPC_BOX = 231, SCROLL = 153;
const VARP_DRUIDIC_RITUAL = 80;

before(async () => {
  h.key = "druidic_ritual";
  await h.setup([[2925, 3486], [2899, 3429]], { definitions: true });
});
after(() => h.teardown());

/** [speaker, rows as the client shows them, head, what comes with the line], or ["menu", options, { pick, ...}]. */
const TALKS = {
  // t272-315
  "Kaqemeex, the start": [{ stage: 0, npc: "KAQEMEEX" }, [
    ["player", "Hello there.", 588],
    ["Kaqemeex", "What brings you to our holy monument?", 554],
    ["menu", "Who are you?|I'm in search of a quest.|Did you build this?", { pick: 2 }],
    ["player", "I'm in search of a quest.", 588],
    ["Kaqemeex", "Hmm. I think I may have a worthwhile quest for you<br>actually. I don't know if you are familiar with the stone<br>circle south of Varrock or not, but...", 590],
    ["Kaqemeex", "That used to be OUR stone circle. Unfortunately,<br>many many years ago, dark wizards cast a wicked spell<br>upon it so that they could corrupt its power for their<br>own evil ends.", 591],
    ["Kaqemeex", "When they cursed the rocks for their rituals they made<br>them useless to us and our magics. We require a brave<br>adventurer to go on a quest for us to help purify the<br>circle of Varrock.", 591],
    ["menu", "Yes.|No.", { pick: 1 }],
    ["player", "Okay, I will try and help.", 588],
    ["Kaqemeex", "Excellent. Go to the village south of this place and speak<br>to my fellow druid, Sanfew, who is working on the<br>purification ritual. He knows what is required to<br>complete it.", 591, { stage: 1 }],
    ["player", "Will do.", 588],
  ]],
  // t366-396
  "Sanfew, the meats": [{ stage: 1, npc: "SANFEW" }, [
    ["Sanfew", "What can I do for you young 'un?", 554],
    ["menu", "I've been sent to help purify the Varrock stone circle.|Actually, I don't need to speak to you.", { pick: 1 }],
    ["player", "I've been sent to assist you with the ritual to purify the<br>Varrockian stone circle.", 589],
    ["Sanfew", "Well, what I'm struggling with right now is the meats<br>needed for the potion to honour Guthix. I need the raw<br>meat of four different animals for it, but not just any<br>old meats will do.", 591],
    ["Sanfew", "Each meat has to be dipped individually into the<br>Cauldron of Thunder for it to work correctly.", 589],
    ["menu", "Where can I find this cauldron?|Ok, I'll do that then.", { pick: 2, stage: 2 }],
    ["player", "Ok, I'll do that then.", 588],
    ["Sanfew", "Well thank you very much!", 567],
  ]],
  // t552-569
  "Sanfew, given the meats": [{ stage: 2, npc: "SANFEW", items: MEATS }, [
    ["Sanfew", "Did you bring me the required ingredients for the<br>potion?", 555],
    ["player", "Yes, I have all four now!", 567],
    ["Sanfew", "Thank you so much adventurer! These meats will allow<br>our potion to honour Guthix to be completed, and bring<br>one step closer to reclaiming our stone circle!", 569],
    ["Sanfew", "Now go and talk to Kaqemeex and he will introduce<br>you to the wonderful world of herblore and potion<br>making!", 590, { stage: 3, pack: [] }],
  ]],
  // t627-679
  "Kaqemeex, the end": [{ stage: 3, npc: "KAQEMEEX" }, [
    ["player", "Hello there.", 588],
    ["Kaqemeex", "I have word from Sanfew that you have been very<br>helpful in assisting him with his preparations for the<br>purification ritual. As promised I will now teach you the<br>ancient arts of Herblore.", 591],
    ["Kaqemeex", "Herblore is the skill of working with herbs and other<br>ingredients, to make useful potions and poison.", 589],
    ["Kaqemeex", "First you will need a vial, which can be found or made<br>with the crafting skill.", 589],
    ["Kaqemeex", "Then you must gather the herbs needed to make the<br>potion you want.", 589],
    ["Kaqemeex", "You must fill your vial with water and add the<br>ingredients you need. There are normally 2 ingredients<br>to each type of potion.", 590],
    ["Kaqemeex", "Bear in mind, you must first clean each herb before<br>you can use it.", 589],
    ["Kaqemeex", "You may also have to grind some ingredients before<br>you can use them. You will need a pestle and mortar<br>in order to do this.", 590],
    ["Kaqemeex", "Herbs can be found on the ground, and are also<br>dropped by some monsters when you kill them.", 589],
    ["Kaqemeex", "Let's try an example Attack potion: The first ingredient<br>is Guam leaf; the next is Eye of Newt.", 589],
    ["Kaqemeex", "Mix these in your water-filled vial, and you will produce<br>an Attack potion. Drink this potion to increase your<br>Attack level.", 590],
    ["Kaqemeex", "Different potions also require different Herblore levels<br>before you can make them.", 589],
    ["scroll", { stage: 4 }],
  ]],
};
const plain = (rows) => rows.replaceAll("<br>", " ");

async function open(t, { npc, stage, items = [] }) {
  const [at, stand] = PLACES[npc];
  const f = h.actor(t, { at, stage, done: [], items: items.map((name) => h.core.ItemIdentifiers[name]), attributes: { "account:onboarded": true } });
  h.ticks(f, 2);
  f.watch = watch(f);
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers[npc], stand));
  return f;
}

/** The words the client was sent, in the rows it breaks them into. */
function rows(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const sent = f.watch.calls.findLast(({ name, args }) => name === "sendString" && args[1] === ((group << 16) | 6))?.args[0];
  return h.core.ChatTextLayout.wrap(sent).join("<br>");
}

for (const [name, [start, lines]] of Object.entries(TALKS)) {
  test(`${name}: as recorded`, async (t) => {
    const f = await open(t, start);
    let stage = start.stage, carried = [...(start.items ?? [])].sort();
    const wrong = [];
    for (const [who, text, ...rest] of lines) {
      const head = typeof rest[0] === "number" ? rest.shift() : undefined;
      const { pick, ...moved } = rest[0] ?? (who === "scroll" ? text : {});
      const what = `${who}: ${text}`, group = f.player.getPacketSender().getChatboxGroupId();
      if (who === "scroll") assert.equal(f.player.getInterfaceId?.() ?? f.player.getPacketSender().getInterfaceId?.(), SCROLL, "the scroll is up");
      else {
        const shown = h.shown(f);
        assert.ok(shown, `${what}: nothing is up`);
        assert.equal(group, who === "menu" ? MENU : who === "player" ? PLAYER_BOX : NPC_BOX, what);
        if (who === "menu") assert.equal(shown.text, text);
        else {
          assert.equal(shown.who, who === "player" ? "PLAYER" : who, what);
          assert.equal(rows(f), text, what);
          if (f.watch.head() !== head) wrong.push(`${what}: head ${f.watch.head()}, recorded ${head}`);
        }
      }
      stage = moved.stage ?? stage;
      carried = moved.pack ?? carried;
      assert.equal(h.stage(f), stage, `${what}: stage`);
      assert.equal(f.watch.varp(VARP_DRUIDIC_RITUAL) ?? start.stage, stage, `${what}: varp 80`);
      assert.deepEqual(pack(f), carried, `${what}: pack`);
      if (who !== "scroll") await goOn(f, pick);
    }
    assert.deepEqual(wrong, [], "every head as recorded");
  });
}

test("every head in the data is one a talk above plays, and the other way round", () => {
  const heads = {};
  for (const [, lines] of Object.values(TALKS)) for (const [who, words, head] of lines) {
    if (typeof head === "number") (heads[who] ??= {})[plain(words)] = head;
  }
  const { $comment, ...data } = require("../plugins/quests/data/druidic-ritual-chatheads.json");
  assert.deepEqual(data, heads);
});

// Kaqemeex and Sanfew say some of these words on other pages too, where the quest has no say about the head.
test("the heads are given on the quest's own page only", (t) => {
  const { $comment, ...data } = require("../plugins/quests/data/druidic-ritual-chatheads.json");
  const f = h.actor(t, { at: PLACES.KAQEMEEX[0], stage: 0, done: [], attributes: { "account:onboarded": true } });
  const ids = { Kaqemeex: h.core.NpcIdentifiers.KAQEMEEX, Sanfew: h.core.NpcIdentifiers.SANFEW, player: h.core.NpcIdentifiers.KAQEMEEX };
  const ALREADY = 1; // no head of the data
  const given = (page) => Object.entries(data).map(([speaker, lines]) => [speaker, Object.fromEntries(Object.keys(lines).map((text) => {
    const npcId = ids[speaker];
    const request = {
      player: f.player, npcId, definition: h.core.NpcDefinition.forId(npcId), step: { [speaker === "player" ? "player" : "npc"]: text }, text,
      pages: [{ page }], playing: { page }, expression: ALREADY,
    };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return [text, request.expression];
  }))]);
  assert.deepEqual(Object.fromEntries(given("Druidic Ritual")), data, "on its page");
  const others = given("A page of something else").flatMap(([, lines]) => Object.values(lines));
  assert.deepEqual([...new Set(others)], [ALREADY], "the same speakers and words on another page");
});
