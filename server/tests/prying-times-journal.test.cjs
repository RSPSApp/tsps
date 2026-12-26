// Run after `yarn build`: node --test tests/prying-times-journal.test.cjs
//
// Prying Times' journal as rsprox 235/3455 sends it (the journal opened at ticks 523, 1140, 1217, 2606, 2864 and
// 3214), read off the real openJournal's strings. The between-a-rock harness boots the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const NAVY = "<col=000080>";
const RED = "<col=800000>";
const COURIER = [
  `${NAVY}I spoke to ${RED}Steve Beanie${NAVY} on ${RED}The Pandemonium${NAVY}. He asked me to`,
  `${NAVY}collect a ${RED}Crate${NAVY} from ${RED}Port Sarim${NAVY} for him and bring it back to ${RED}The`,
  `${RED}Pandemonium${NAVY}. I should consult my ${RED}Captain's Log${NAVY} for more`,
  `${NAVY}details.`,
];
const COURIER_DONE = [
  "<str>I spoke to Steve Beanie on The Pandemonium. He asked me to",
  "<str>collect a Crate from Port Sarim for him and bring it back to The",
  "<str>Pandemonium.",
];
const DELIVERED = [
  `${NAVY}I delivered the ${RED}Crate${NAVY} for ${RED}Steve${NAVY} as requested. I should let him`,
  `${NAVY}know it's arrived.`,
];
const SPECIAL_KEY = [
  `${NAVY}I delivered the ${RED}Crate${NAVY} for ${RED}Steve${NAVY} as requested. However, he`,
  `${NAVY}says we'll need a ${RED}Special Key${NAVY} created by a ${RED}Master Smith${NAVY} to`,
  `${NAVY}open it. I should see if ${RED}Thurgo${NAVY} at ${RED}Mudskipper Point${NAVY} can help`,
  `${NAVY}us.`,
];
const SPECIAL_KEY_DONE = [
  "<str>I delivered the Crate for Steve as requested. However,",
  "<str>according to him, only a Special Key created by a Master",
  "<str>Smith would be able to open it.",
];
const CROWBAR = [
  `${NAVY}I spoke with ${RED}Thurgo${NAVY} at ${RED}Mudskipper Point${NAVY} about the ${RED}Special Key${NAVY}`,
  `${NAVY}and he helped me make a ${RED}Crowbar${NAVY}. I should take this ${RED}Crowbar${NAVY}`,
  `${NAVY}to ${RED}Steve${NAVY}. If I lose it, I'll need to ask ${RED}Thurgo${NAVY} about making`,
  `${NAVY}another.`,
];
const CROWBAR_DONE = [
  "<str>I spoke with Thurgo at Mudskipper Point about the Special Key",
  "<str>and he helped me make a Crowbar.",
];
const TEST = [
  `${NAVY}I showed the ${RED}Crowbar${NAVY} to ${RED}Steve${NAVY}. He seemed impressed, but he`,
  `${NAVY}wants me to test it before using it on his ${RED}Crate${NAVY}. To do so, I`,
  `${NAVY}need to sail to the north west island of ${RED}The Pandemonium${NAVY},`,
  `${NAVY}find a ${RED}Crate of Drinks${NAVY} there and use the ${RED}Crowbar${NAVY} to open it.`,
  `${NAVY}Once I've done that, ${RED}Steve${NAVY} would also like me to sample the`,
  `${NAVY}contents of the ${RED}Crate of Drinks${NAVY}.`,
];
const TEST_DONE = [
  "<str>I showed the Crowbar to Steve. He seemed impressed, but he",
  "<str>asked me to test it before using it on his Crate. To do so, I",
  "<str>sailed to the north west island of The Pandemonium, found a",
  "<str>Crate of Drinks there and used the Crowbar to open it. Once",
  "<str>I'd done that, I sampled the contents of the Crate of Drinks.",
];
const OPEN_CRATE = [
  `${NAVY}With the test complete, I can now use the ${RED}Crowbar${NAVY} to open`,
  `${NAVY}${RED}Steve's Crate${NAVY} in ${RED}The Pandemonium${NAVY}.`,
];

const quest = () => QuestRuntime.questNamed("Prying Times");

before(async () => { await H.boot(); });
after(H.shutdown);

function journal(f) {
  const strings = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { if (uid >>> 16 === 119) strings.push(text); return original(text, uid); };
  QuestRuntime.openJournal(f.player, quest());
  sender.sendString = original;
  assert.equal(strings[0], "<col=7f0000>Prying Times</col>");
  return strings.slice(1);
}

test("each recorded stage sends its recorded page, struck-through parts included", (t) => {
  const f = H.actor(t, { at: [3050, 2966, 0] });
  const pages = new Map([
    [5, COURIER],
    [10, [...COURIER_DONE, ...DELIVERED]],
    [15, [...COURIER_DONE, ...SPECIAL_KEY]],
    [20, [...COURIER_DONE, ...SPECIAL_KEY_DONE, ...CROWBAR]],
    [25, [...COURIER_DONE, ...SPECIAL_KEY_DONE, ...CROWBAR_DONE, ...TEST]],
    [30, [...COURIER_DONE, ...SPECIAL_KEY_DONE, ...CROWBAR_DONE, ...TEST_DONE, ...OPEN_CRATE]],
  ]);
  for (const [stage, lines] of pages) {
    quest().setStage(f.player, stage);
    assert.deepEqual(journal(f), lines, `stage ${stage}`);
  }
});
