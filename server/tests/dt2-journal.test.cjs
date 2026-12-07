// Desert Treasure II's journal against the two journals rsprox 1703 (rev 226) opened, line for line.
// t3310: chapters open, Vardorvis step 16 (serum drunk). t16775: imprisoned, items recovered.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createJournal } = require('../plugins/quests/dt2/Journal.DesertTreasureII');

const T3310 = [
  "<str>I found an Ancient Vault north east of Nardah. I used Ancient",
  "<str>Magicks to open the door, but I was followed inside by",
  "<str>Asgarnia Smith. He explained that he'd been trying to gain",
  "<str>access to the Vault for some time, believing it to contain",
  "<str>valuable treasure.",
  "<str>I had a look around the Vault and found four statues. Each of",
  "<str>the four statues was inscribed with a name, with the four",
  "<str>names being Vardorvis, Perseriya, Duke Sucellus and The",
  "<str>Whisperer.",
  "<str>I spoke to Terry Balando at the Digsite Exam Centre about the",
  "<str>four names. He wasn't able to help, but directed me to Dr",
  "<str>Banikan at a new dig on the eastern edge of the Digsite. He",
  "<str>suspected I'd be able to learn more in an old Military",
  "<str>Installation beneath his dig.",
  "<str>I managed to gain access to the Military Installation and",
  "<str>started exploring it with Dr Banikan. Together, we found a",
  "<str>Modified Golem and managed to activate it. I was then able to",
  "<str>use it to obtain information on the four names. Dr Banikan",
  "<str>also obtained some information from it on something called a",
  "<str>Frostenhorn before leaving in a hurry.",
  "<col=000080>Using the information obtained from the <col=800000>Digsite<col=000080>, I can now",
  "<col=000080>hopefully track down what happened to the four individuals",
  "<col=000080>whose statues I found in the <col=800000>Ancient Vault<col=000080>.",
  "",
  "<str>The information I found at the Digsite implied that Vardorvis",
  "<str>travelled to Kourend. Barus, a local historian, suggested he",
  "<str>might have ended up in the Stranglewood, south west of the",
  "<str>kingdom.",
  "<str>I travelled to the Stranglewood via a boat from south of",
  "<str>Mount Quidamortem. Soon after my arrival, I encountered",
  "<str>Kasonde Shaw, who'd travelled to the Stranglewood to search",
  "<str>for secrets on Soul Transference. However, his search was",
  "<str>hindered by infected creatures inhabiting the area known as",
  "<str>the Strangled.",
  "<str>To avoid attacks from the Strangled, Kasonde directed me to",
  "<str>collect some ingredients for a Potion to help mask us from",
  "<str>them.",
  "<str>I collected the ingredients for Kasonde, but upon returning to",
  "<str>him, I found that some Strangled had attacked and infected",
  "<str>him. Feeling weak, he directed me to the Ritual Site,",
  "<str>suspecting there might be something of use there.",
  "<col=000080>I made and drank the <col=800000>Strangler Serum<col=000080>. I should now be able to",
  "<col=000080>bypass the <col=800000>Strangled<col=000080> on the way to the <col=800000>Ritual Site<col=000080>.",
  "",
  "<col=000080>I need to find out what happened to <col=800000>Perseriya<col=000080>. The",
  "<col=000080>information I found at the <col=800000>Digsite<col=000080> suggested she was sucked",
  "<col=000080>into the <col=800000>Abyssal Rift<col=000080> in the <col=800000>Temple of the Eye<col=000080>. I can access",
  "<col=000080>the <col=800000>Temple<col=000080> via the portal in the <col=800000>Wizards' Tower<col=000080>.",
  "",
  "<col=000080>I need to find out what happened to <col=800000>Duke Sucellus<col=000080>. The",
  "<col=000080>information I found at the <col=800000>Digsite<col=000080> suggested he was once",
  "<col=000080>based in <col=800000>Ghorrock Prison<col=000080>. I should be able to access the",
  "<col=000080><col=800000>Prison<col=000080> via the <col=800000>Dungeon<col=000080> beneath <col=800000>Weiss<col=000080>.",
  "",
  "<col=000080>I need to find out what happened to <col=800000>The Whisperer<col=000080>. The",
  "<col=000080>information I found at the <col=800000>Digsite<col=000080> suggested she was based",
  "<col=000080>at <col=800000>Lassar<col=000080>. Although <col=800000>Lassar<col=000080> has been long since destroyed,",
  "<col=000080>it's possible the city of <col=800000>Camdozaal<col=000080> beneath <col=800000>Ice Mountain<col=000080> was",
  "<col=000080>built atop the ruins. Apparently, some <col=800000>Archaeologists<col=000080>",
  "<col=000080>recently set up a dig in <col=800000>Camdozaal<col=000080>. I should see if they can",
  "<col=000080>help me."
];
const T16775 = [
  "<str>I found an Ancient Vault north east of Nardah. I used Ancient",
  "<str>Magicks to open the door, but I was followed inside by",
  "<str>Asgarnia Smith. He explained that he'd been trying to gain",
  "<str>access to the Vault for some time, believing it to contain",
  "<str>valuable treasure.",
  "<str>I had a look around the Vault and found four statues. Each of",
  "<str>the four statues was inscribed with a name, with the four",
  "<str>names being Vardorvis, Perseriya, Duke Sucellus and The",
  "<str>Whisperer.",
  "<str>I spoke to Terry Balando at the Digsite Exam Centre about the",
  "<str>four names. He wasn't able to help, but directed me to Dr",
  "<str>Banikan at a new dig on the eastern edge of the Digsite. He",
  "<str>suspected I'd be able to learn more in an old Military",
  "<str>Installation beneath his dig.",
  "<str>I managed to gain access to the Military Installation and",
  "<str>started exploring it with Dr Banikan. Together, we found a",
  "<str>Modified Golem and managed to activate it. I was then able to",
  "<str>use it to obtain information on the four names. Dr Banikan",
  "<str>also obtained some information from it on something called a",
  "<str>Frostenhorn before leaving in a hurry.",
  "<str>I followed Vardorvis' trail and it led me to The Stranglewood.",
  "<str>There, with help from Kasonde Shaw, I was able to recover a",
  "<str>Medallion that once belonged to him.",
  "<str>On my way back to the Ancient Vault, I was met by a",
  "<str>Mysterious Figure. She offered to reward me in return for the",
  "<str>Medallion, but I refused. She left, but promised that we'd",
  "<str>meet again soon.",
  "<str>I safely returned the first Medallion to the Ancient Vault.",
  "<str>I followed Perseriya's trail and it led me to The Scar. There,",
  "<str>with help from Wizard Persten, I was able to recover a",
  "<str>Medallion that once belonged to her.",
  "<str>I safely returned the second Medallion to the Ancient Vault.",
  "<str>I followed Duke Sucellus' trail and it led me to Ghorrock Prison.",
  "<str>There, with help from the Assassin, I was able to recover a",
  "<str>Medallion that once belonged to him.",
  "<str>I safely returned the third Medallion to the Ancient Vault.",
  "<str>I followed The Whisperer's trail and it led me to the Lassar",
  "<str>Undercity. There, with help from Ketla, I was able to recover a",
  "<str>Medallion that once belonged to her.",
  "<col=000080>On my way back to the <col=800000>Ancient Vault<col=000080>, I was confronted and",
  "<col=000080>captured by the <col=800000>Mysterious Figure<col=000080>. She imprisoned me and",
  "<col=000080>took the <col=800000>Medallion<col=000080>. I'll need to return to her <col=800000>Hideout<col=000080> north of",
  "<col=000080>the <col=800000>Ruins of Unkah<col=000080> to confront her and recover it."
];

const S = { STARTED: 1, VAULT: 2, DIG: 3, ROCKS: 4, GUARDIAN: 5, MACHINE: 6, CHAPTERS: 7, FINALE: 11, COMPLETE: 12 };
const KEYS = ['vardorvis', 'leviathan', 'sucellus', 'whisperer'];
function journal(state) {
  const q = {
    S, CHAPTER_KEYS: KEYS, CHAPTER_UNLOCKED: 2,
    stage: () => state.stage,
    chapterValue: (p, key) => state.values?.[key] ?? 2,
    chapterPlaced: (p, key) => (state.placed ?? []).includes(key),
    chapterFound: (p, key) => (state.found ?? []).includes(key) || (state.placed ?? []).includes(key),
    placementOrder: () => state.placed ?? [],
    pursuerMeetings: () => state.meetings ?? 0,
    smithIntroDone: () => state.stage > S.STARTED || !!state.intro,
    vardorvisProgress: () => state.vardorvis ?? 0,
    lastChapter: () => ((state.placed ?? []).length === 3 ? KEYS.find(k => !state.placed.includes(k)) : null),
    inLastMedallionTrial: () => !!state.trial,
    cellActive: () => !!state.cell,
    figureDefeated: () => !!state.figure,
    stepLines: (p, key) => [`Step for ${key}.`],
    lastMedallionLines: () => ['Last medallion step.'],
    finaleLines: () => ['Finale step.'],
  };
  return createJournal(q).buildJournal({});
}

test('DT2 journal with the chapters open and the serum drunk is rsprox 1703 t3310', () => {
  assert.deepEqual(journal({ stage: S.CHAPTERS, vardorvis: 16, values: { vardorvis: 38 } }), T3310);
});

test('DT2 journal imprisoned with the fourth medallion taken is rsprox 1703 t16775', () => {
  assert.deepEqual(journal({ stage: S.CHAPTERS, placed: ['vardorvis', 'leviathan', 'sucellus'], found: ['whisperer'],
    meetings: 3, trial: true, cell: true }), T16775);
});

test("DT2 journal strikes Smith's meeting once he has spoken and the statues once he hears of them", () => {
  const before = journal({ stage: S.STARTED });
  assert.ok(before.every(line => !line.startsWith('<str>')));
  const met = journal({ stage: S.STARTED, intro: true });
  assert.equal(met[0], T3310[0]);
  assert.ok(!met.some(line => line.includes('four statues was inscribed')));
  const told = journal({ stage: S.VAULT });
  assert.equal(told[5], T3310[5]);
  assert.ok(told.slice(9).join(' ').includes('Terry Balando'), 'the next step names Terry, not Smith (tsps#5607)');
});

test('DT2 journal lists placed chapters first, in placement order, then the open ones', () => {
  const lines = journal({ stage: S.CHAPTERS, placed: ['sucellus'], meetings: 1, values: { sucellus: 70, leviathan: 6 } });
  const at = text => lines.findIndex(line => line.includes(text));
  assert.ok(at("Duke Sucellus' trail") > 0);
  assert.ok(at('I safely returned the first Medallion') > at("Duke Sucellus' trail"));
  assert.ok(at('Mysterious Figure. She offered') < at('I safely returned the first Medallion'));
  assert.ok(at('Step for leviathan.') > at('I safely returned the first Medallion'));
  // The Whisperer chapter is still untouched, so live's tracking line stays under the opening.
  assert.ok(at('Using the information obtained') > 0 && at('Using the information obtained') < at("Duke Sucellus' trail"));
});

test('DT2 journal ends on QUEST COMPLETE after the whole story', () => {
  const lines = journal({ stage: S.COMPLETE, placed: ['vardorvis', 'leviathan', 'sucellus'] });
  assert.equal(lines[lines.length - 1], '<col=ff0000>QUEST COMPLETE!</col>');
  assert.ok(lines.includes("<str>I followed The Whisperer's trail and it led me to the Lassar"));
  // The finale records Smith's medallion as a fourth placement; it was never returned.
  const taken = journal({ stage: S.COMPLETE, placed: ['vardorvis', 'leviathan', 'sucellus', 'whisperer'] });
  assert.equal(taken.some((line) => line.includes('fourth Medallion')), false);
  assert.ok(taken.includes("<str>I followed The Whisperer's trail and it led me to the Lassar"));
});
