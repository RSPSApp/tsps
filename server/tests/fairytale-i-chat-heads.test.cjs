// Run after `yarn build`: node --test tests/fairytale-i-chat-heads.test.cjs
//
// Fairytale I's chat heads as five public rsprox.com recordings on normal worlds show them; they agree on every line:
// b85fec742e26406f99241ade6214c86a (b85f, revision 241), cb8f268e2ce7447ab66be3701d09505d, e0026b105b1d48278e5baae56c8e26da
// (e002), 6b502198734e43458c1b37e78a9d117d (6b50) and 39e3bdf7192f4aca8656d74c4aab3351 (39e3), revision 243.
// Real packets, every plugin, the real transcripts; what is checked is the head the client is sent with each line.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const { h, OUTSIDE_GROVE, GROVE_WALL, GROVE_WALL_LOC, NATURE_ITEMS, setup, enter, npc, sentAt, play } = require("./fairytale-i-harness.cjs");

const DEFAULT_HEAD = 589;
const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
const GARDENERS = "quest.fairytale-i-growing-pains:gardeners";
const QUEST = "Ask about the quest.", MEMBER = "Are you a member of the Group of Advanced Gardeners?";
const TANGLEFOOT = "I was asking you about fighting a Tanglefoot...";
const BLESSING_ITEMS = ["SECATEURS", "RAW_CAVE_EEL", "EDIBLE_SEAWEED", "OYSTER"];
const recipe = (rows) => ({ attributes: { [NATURE_ITEMS]: rows } });
/** Talks to `count` gardeners already had: ids no test gardener has. */
const asked = (count) => ({ attributes: { [GARDENERS]: [2664, 2665, 2666, 2667].slice(0, count).join(",") } });

/** [talk, recording and ticks, NPC, place, options, menu picks, the heads of its spoken lines in order]. */
const TALKS = [
  ["the start", "e002 360-456", "MARTIN_THE_MASTER_GARDENER", "martin", {},
    [QUEST, "Anything I can help with?", "Now that I think about it, you're right!", "Yes."],
    [588, 611, 554, 610, 588, 611, 588, 554, 613, 554, 613, 611, 612, 612, 588, 610, 554, 611, 554, 611]],
  ["the first gardener", "b85f 783-791", "ELSTAN", "gardener", { stage: 10 }, [MEMBER], [555, 554, 589, 591, 589, 588, 590]],
  ["a gardener asked again", "b85f 805-810", "ELSTAN", "gardener", { stage: 10, attributes: { [GARDENERS]: "2663" } }, [MEMBER], [555, 554, 589, 588]],
  ["the second gardener", "b85f 867-870", "FRIZZY_SKERNIP", "gardener", { stage: 10, ...asked(1) }, [MEMBER], [555, 554, 589, 590]],
  ["the third gardener", "b85f 960-970", "TREZNOR_2", "gardener", { stage: 10, ...asked(2) }, [MEMBER], [555, 554, 589, 617, 615, 576, 617, 575, 615, 575]],
  ["the fourth gardener", "b85f 1105-1111", "DREVEN", "gardener", { stage: 10, ...asked(3) }, [MEMBER], [555, 554, 589, 590, 589, 589, 589]],
  ["the fifth gardener", "b85f 1150-1174", "HESKEL", "gardener", { stage: 10, ...asked(4) }, [MEMBER],
    [555, 554, 589, 591, 589, 590, 589, 589, 554, 593, 605, 614, 589, 590, 606]],
  // His last but one fills two boxes, with a head each.
  ["back to Martin", "e002 1023-1057", "MARTIN_THE_MASTER_GARDENER", "martin", { stage: 20 }, [QUEST], [611, 589, 554, 589, 594, 589, 613, 610, 588]],
  ["the Godfather", "e002 1179-1242", "FAIRY_GODFATHER", "godfather", { stage: 20 }, ["Where's the Fairy Queen?"],
    [555, 589, 554, 589, 588, 610, 589, 588, 590, 591, 589, 588, 588, 554, 589, 554]],
  ["Fairy Nuff", "e002 1305-1422", "FAIRY_NUFF", "nuff", { stage: 30 }, [],
    [589, 614, 596, 588, 554, 590, 568, 575, 567, 575, 588, 610, 575, 610, 575, 610, 575, 567, 575, 567, 611, 568, 554, 589, 589, 598, 591, 588, 612, 612, 591, 554, 590]],
  ["Zandar", "e002 1514-1595", "ZANDAR_HORFYRE", "zandar", { stage: 40, items: ["SYMPTOMS_LIST"] }, [],
    [588, 616, 571, 571, 590, 590, 571, 556, 555, 589, 589, 567, 591, 589, 554, 591, 588, 589, 591, 588, 589]],
  ["Malignius, the skull in hand", "e002 1959-2042", "MALIGNIUS_MORTIFER", "malignius", { stage: 50, items: ["DRAYNOR_SKULL"] }, ["I need help with fighting a Tanglefoot."],
    [589, 589, 568, 588, 569, 589, 554, 589, 590, 554, 594, 567, 588, 590, 554, 589, 590, 589, 588, 589, 567]],
  ["Malignius on the items again", "6b50 4112-4135", "MALIGNIUS_MORTIFER", "malignius", { stage: 60, ...recipe("14,15,16") },
    [TANGLEFOOT, "What did I need to take to the Nature Spirit again?"], [588, 589, 554, 590, 589, 567]],
  ["the Nature Spirit without the items", "b85f 2468-2475", "NATURE_SPIRIT", "spirit", { stage: 60, amulet: true, ...recipe("11,12,13") }, [],
    [589, 568, 555, 590, 590, 589, 610, 589]],
  ["the Nature Spirit's blessing", "e002 2621-2663", "NATURE_SPIRIT", "spirit", { stage: 60, amulet: true, items: BLESSING_ITEMS, ...recipe("18,19,20") }, [],
    [589, 568, 555, 590, 590, 589, 567, 588, 588, 589]],
  ["the Nature Spirit asked for another pair", "b85f 2520-2525", "NATURE_SPIRIT", "spirit", { stage: 70, amulet: true, items: ["MAGIC_SECATEURS"] },
    ["I'm afraid I've lost the secateurs you enchanted."], [555, 567, 611]],
  ["the Godfather's thanks", "39e3 386-404", "FAIRY_GODFATHER", "godfather", { stage: 80, items: ["QUEENS_SECATEURS"] }, [], [568, 567, 569, 568, 568]],
  // The quest's NPCs outside it and after it, from rsprox.net (normal worlds, revisions 232 and 233).
  ["Malignius, who he is", "466 13, 1080-1089", "MALIGNIUS_MORTIFER", "malignius", { done: ["lost_city", "nature_spirit", "zogre_flesh_eaters"] }, ["... MORE ...", "Who are you and what are you doing here?"], [588, 554, 565, 605, 593, 562, 590, 554, 595, 590, 611]],
  ["Malignius on his clothes", "466 1730-1735", "MALIGNIUS_MORTIFER", "malignius", {}, ["... MORE ...", "Where can I get clothes like those?"], [588, 554, 616, 575, 605, 555, 563]],
  ["Malignius sells a pair", "466 114-125, 270-271", "MALIGNIUS_MORTIFER", "malignius", { stage: 90, coins: 40000 },
    ["About those enchanted secateurs again...", "Can I get another set of enchanted secateurs?", "Ok, great."], [588, 615, 554, 594, 567, 554, 592, 588, 567]],
  ["Malignius's price turned down", "466 177-178", "MALIGNIUS_MORTIFER", "malignius", { stage: 90 },
    ["About those enchanted secateurs again...", "Can I get another set of enchanted secateurs?", "40,000! That's outrageous!"], [588, 615, 554, 594, 567, 554, 592, 614, 593]],
  ["Malignius left alone", "466 99-100", "MALIGNIUS_MORTIFER", "malignius", { stage: 90 },
    ["About those enchanted secateurs again...", "Sorry to have bothered you."], [588, 615, 588, 588]],
  ["Zandar's tower, leaving", "469 1720-1882", "ZANDAR_HORFYRE", "zandar", {}, ["Ok, I was going anyway."], [554, 616, 588, 614]],
  ["Zandar's tower, the hard way", "469 1938-1948", "ZANDAR_HORFYRE", "zandar", {}, ["No, I think I'll stay for a bit."], [554, 616, 588, 615, 614, 605]],
  ["the market's Gatekeeper", "424 12849-12853", "GATEKEEPER_2", "grove", {}, [], [555, 589, 571, 568]],
  ["the grove's Gatekeeper after the quest", "424 18452", "GATEKEEPER_2", "grove", { stage: 80 }, [], [613]],
  ["Martin's skillcape", "3131 5985-5991", "MARTIN_THE_MASTER_GARDENER", "martin", { stage: 90, farming: 99, coins: 99000 },
    ["Ask about the Skillcape of Farming.", "Skillcape", "Sure, not many people own one."], [554, 590, 567, 567]],
];

before(setup);
after(h.teardown);

const spoken = (lines) => lines.filter(({ who, npcId }) => who === "PLAYER" || npcId !== undefined);
/** The head each line reached the client with, on the tick the line did. */
const sentHead = (f, { who, tick }) => f.packets.filter((entry) => entry.tick === tick)
  .flatMap(({ packet }) => HEADS.filter((head) => packet.equals(Buffer.from(encodeWidgetSetAnimation(who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD, head))))).at(-1);
const HEADS = Array.from({ length: 80 }, (_, i) => 550 + i);
const headsOf = (f, lines) => spoken(lines).map((line) => sentHead(f, line));

for (const [name, source, id, place, options, picks, expected] of TALKS) {
  test(`${name} (${source}): every line has its recorded head`, async (t) => {
    const f = enter(t, { place, ...options });
    // The first three items: the recipe's head follows the rows their names fill.
    if (options.stage === 50) t.mock.method(h.core.Misc, "randomInclusive", (min) => min);
    // Combat 80 and 30 Farming: no box about low levels before the offer.
    for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 70);
    if (options.coins) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, options.coins), false);
    await h.talk(f, npc(f, id, place));
    const lines = await play(f, picks);
    assert.deepEqual(headsOf(f, lines), expected, JSON.stringify(spoken(lines).map(({ who, text, head }) => [who, head, text])));
  });
}

test("the Gate Keeper lets the player through with head 589 (39e3 tick 29)", async (t) => {
  const f = enter(t, { stage: 70, at: OUTSIDE_GROVE, items: ["MAGIC_SECATEURS"] });
  await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
  const line = { ...h.shown(f), tick: f.tick };
  assert.equal(line.text, "I've received orders to let you through if you want. Good luck.");
  assert.ok(sentAt(f, encodeWidgetSetAnimation(NPC_HEAD, DEFAULT_HEAD)).length);
});

test("Fairy Nuff's own greeting (b85f tick 1580)", async (t) => {
  const f = enter(t, { stage: 40, place: "nuff", items: ["SYMPTOMS_LIST"] });
  await h.talk(f, npc(f, "FAIRY_NUFF", "nuff"));
  assert.deepEqual(headsOf(f, await play(f)), [567]);
});

test("the Gate Keeper after the quest (rsprox.net 424 ticks 18514, 18680)", async (t) => {
  const f = enter(t, { stage: 90, at: OUTSIDE_GROVE, items: ["MAGIC_SECATEURS"] });
  await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
  assert.equal(h.shown(f).text, "Be careful in there, there are still some of those baby Tanglefootii around.");
  assert.equal(sentAt(f, encodeWidgetSetAnimation(NPC_HEAD, 597)).length, 1);
});

test("a mushroom's \"MMMmmph!\" (rsprox.net 466 ticks 1738, 4466)", async (t) => {
  const f = enter(t, { stage: 50, place: "malignius" });
  await h.talk(f, npc(f, "MALIGNIUS_MORTIFER", "malignius"));
  await play(f, ["Where can I get clothes like those?"], ({ text }) => text.startsWith("How about if I turn you into a mushroom"));
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(sentAt(f, encodeWidgetSetAnimation(PLAYER_HEAD, 571)).length, 1);
});

// Live picks the head by the rows a line fills: the Godfather's thanks fill two with the recorded names (568).
for (const [name, head] of [["ab", 568], ["wwwwwwwwwwww", 569]]) {
  test(`a line that names a player called ${name} has the head of its rows, ${head}`, async (t) => {
    const f = enter(t, { name, stage: 80, place: "godfather", items: ["QUEENS_SECATEURS"] });
    await h.talk(f, npc(f, "FAIRY_GODFATHER", "godfather"));
    const lines = await play(f, [], () => true);
    assert.equal(h.core.ChatTextLayout.wrap(lines[0].text).length, head - 566, lines[0].text);
    assert.deepEqual(headsOf(f, lines), [head]);
  });
}

test("a line no public recording shows keeps the default head", async (t) => {
  const f = enter(t, { stage: 80, place: "nuff" });
  await h.talk(f, npc(f, "FAIRY_NUFF", "nuff"));
  assert.deepEqual([...new Set(headsOf(f, await play(f)))], [DEFAULT_HEAD]);
});
