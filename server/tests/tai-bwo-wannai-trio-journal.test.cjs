// Run after `yarn build`: node --test tests/tai-bwo-wannai-trio-journal.test.cjs
// Tai Bwo Wannai Trio's journal: every line Quest Helper compares is there from its part-step on, and not before.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { lines, open } = require("./helpers/quest-journal.cjs").questJournal("tai_bwo_wannai_trio");

const BLUE = "<col=000080>", RED = "<col=800000>";
/** TaiBwoWannaiTrio.java's texts, letter for letter. */
const HELPER = {
  tiadecheMet: `${BLUE}He will only return to the village once he has caught a`,
  vesselGiven: "<str>He has successfully caught a Karambwan.",
  research: `${BLUE}I must take a ${RED}Karambwan vessel${BLUE} to ${RED}Tinsay${BLUE} and retrieve`,
  manual: "<str>retrieved crafting instructions for Tiadeche.",
  bait: "<str>I have given Lubufu 20 Karambwanji.",
  hunt: "He appears to be having difficulty in the hunt.",
  potion: "<str>I have increased his agility to match the Shaikahan's.",
  spear: "<str>I have give him a stronger and Karambwan poisoned spear.",
  beast: "<str>Tamayu has slain the Shaikahan!",
  tinsayMet: `${BLUE}He requires ${RED}banana in Karamja rum${BLUE} to repair the tribal`,
  rum: "<str>I have given him sliced banana in Karamja rum.",
  sandwich: "<str>I have given him a seaweed in monkey skin sandwich.",
  bones: "<str>I have given him a burnt Jogre bones marinated in",
};
const page = (stage, state) => lines(stage, Object.fromEntries(Object.entries(state).map(([key, value]) => [`quest.tai_bwo_wannai_trio.${key}`, value])));

test("each son's and Lubufu's part-steps have their Quest Helper lines", () => {
  const cases = [
    [{}, ""],
    [{ lubufu: 24 }, ""],
    [{ lubufu: 25 }, "bait"],
    [{ tiadeche: 2, lubufu: 31 }, "tiadecheMet,bait"],
    [{ tiadeche: 3, lubufu: 31 }, "vesselGiven,bait"],
    [{ tiadeche: 4 }, "vesselGiven,research"],
    [{ tiadeche: 5 }, "vesselGiven,manual"],
    [{ tamayu: 2 }, ""],
    [{ tamayu: 3 }, "hunt"],
    [{ tamayu: 3, agility: 2, spear: 1 }, "hunt"],
    [{ tamayu: 3, agility: 4 }, "hunt,potion"],
    [{ tamayu: 3, agility: 4, spear: 7 }, "hunt,potion,spear"],
    [{ tamayu: 4 }, "hunt,potion,spear,beast"],
    [{ tinsay: 2 }, "tinsayMet"],
    [{ tinsay: 4 }, "rum"],
    [{ tinsay: 6 }, "rum,sandwich"],
    [{ tinsay: 7 }, "rum,sandwich,bones"],
  ];
  for (const [state, expected] of cases) {
    const sent = page(3, state);
    assert.equal(Object.keys(HELPER).filter((key) => sent.some((line) => line.includes(HELPER[key]))).join(), expected, JSON.stringify(state));
  }
});

test("the page a recording opened: Tiadeche struck out, his errand open, all of Lubufu's section struck out", () => {
  const sent = page(3, { tiadeche: 4, lubufu: 31 });
  assert.equal(sent.length, 32);
  assert.equal(sent[3], "<str>Tiadeche");
  assert.equal(open(sent).join("|"), "{I need to find the three sons of [Timfraku:|[Tamayu|[Tinsay|{I need to convince them to return to the village.|[Tiadeche:|{I must take a [Karambwan vessel{ to [Tinsay{ and retrieve|[crafting instructions{ for [Tiadeche{.");
});

test("all sons won over: only Timfraku is left; the end page says what each has given", () => {
  assert.match(open(page(4, { tiadeche: 6, tinsay: 7, tamayu: 4, lubufu: 31 })).join("|"), /^\{\[Timfraku's\{ sons[^|]*$/);
  const given = (state) => page(6, state).filter((line) => /^<str>(Tamayu|Tinsay|Tiadeche) has/.test(line)).length;
  assert.equal(given({ tiadeche: 6, tinsay: 7, tamayu: 4 }), 0);
  assert.equal(given({ tiadeche: 7, tinsay: 8, tamayu: 5 }), 3);
});
