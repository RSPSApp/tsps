"use strict";
// Death Plateau's journal: Quest Helper's texts at the part-steps it reads them for; the rest is ours, as no recording opens it.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { questJournal } = require("./helpers/quest-journal.cjs");
const journal = questJournal("death_plateau");

const A = "death-plateau:", CERTIFICATE = 3114;
const issued = { [A + "certificate-issued"]: true }, delivered = { ...issued, [A + "certificate-delivered"]: true };
const STAGES = [
  ["started", 10], ["Eohric", 20], ["Harold", 30], ["his weakness", 40], ["ale", 50], ["IOU", 55], ["combination", 60],
  ["room open", 65], ["Saba", 70], ["Tenzing", 72], ["Dunstan", 73], ["certificate carried", 73, issued, [CERTIFICATE]],
  ["certificate given", 73, delivered], ["spiked boots", 75, delivered],
  ["map", 77, { ...delivered, [A + "map-received"]: true }], ["scouted", 78, { ...delivered, [A + "map-received"]: true }],
];
const at = (label) => { const [, stage, attributes, items] = STAGES.find(([name]) => name === label); return journal.lines(stage, attributes, items); };

test("each text Quest Helper compares is there from its part-step on, and not before", () => {
  const texts = [
    [["<col=800000>Saba<col=000080> says that there is a <col=800000>sherpa<col=000080> living"], "Saba", "Tenzing"],
    [["I found the sherpa's house"], "Tenzing", null],
    [["<col=800000>Dunstan<col=000080> will help me if I get his <col=800000>son signed up<col=000080> for the <col=800000>Imperial"], "Dunstan", "certificate given"],
    [["<str>I have given Dunstan the certificate to prove that his son has"], "certificate given", null],
    [["<col=000080>I should go and tell <col=800000>Denulth<col=000080> I've completed my mission."], "scouted", null],
  ];
  const order = STAGES.map(([label]) => label);
  for (const [[text], from, until] of texts) {
    for (const label of order) {
      const expected = order.indexOf(label) >= order.indexOf(from) && (until === null || order.indexOf(label) < order.indexOf(until));
      assert.equal(at(label).some((line) => line.includes(text)), expected, `${label}: ${text}`);
    }
  }
});

test("every part-step says what is left to do, and its page differs from the one before", () => {
  let last = [];
  for (const [label] of STAGES) {
    const open = journal.open(at(label));
    assert.ok(open.length >= 3, label);
    assert.notDeepEqual(open, last, label);
    last = open;
  }
  const sober = journal.open(journal.lines(50)), drunk = journal.open(journal.lines(50, { [A + "harold-drunk"]: true }));
  assert.notDeepEqual(sober, drunk);
  assert.deepEqual(journal.open(journal.lines(80)), ["<col=ff0000>QUEST COMPLETE!</col>"]);
});
