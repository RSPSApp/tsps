// Run after `yarn build`: node --test tests/pandemonium-journal.test.cjs
//
// Pandemonium's journal as rsprox 235 sends it (3651 ticks 543, 730, 774, 1108 and 1352; 3448 ticks 909, 971, 1017
// and 1197), read off the real openJournal's strings. The between-a-rock harness boots the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

// Each recorded page, keyed by the sailing_intro (varbit 18314) stage it was opened at.
const PAGES = new Map([
  [10, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<col=000080>I spoke to <col=800000>Will<col=000080> and <col=800000>Anne<col=000080> on their <col=800000>Boat<col=000080> and they asked me to",
    "<col=000080>sail them to a spot east of the <col=800000>Karamja Shipyard<col=000080> to gather",
    "<col=000080>some salvage.",
  ]],
  [20, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<str>I joined Will and Anne on their Boat and sailed them to a spot",
    "<str>east of the Karamja Shipyard to gather some salvage.",
    "<str>I manned the Salvaging Hook on the Boat and used it to collect",
    "<str>a Cup and a Medallion. However, I was then betrayed by Will",
    "<str>and Anne. They took the Medallion and pushed me overboard,",
    "<str>but I washed up on a nearby Island. I explored this Island and",
    "<str>found it to be home to a bar called The Pandemonium.",
    "<col=000080>I spoke to <col=800000>Steve Beanie<col=000080>, the bartender of <col=800000>The Pandemonium<col=000080>. I",
    "<col=000080>learned from him that <col=800000>Will<col=000080> and <col=800000>Anne<col=000080> recently stole a <col=800000>Map<col=000080> from",
    "<col=000080><col=800000>The Pandemonium<col=000080> and it was that <col=800000>Map<col=000080> that led them to the",
    "<col=000080><col=800000>Medallion<col=000080>. <col=800000>Steve<col=000080> suggested I discuss the <col=800000>Map<col=000080> with its",
    "<col=000080>previous owner, <col=800000>Ribs<col=000080>, a regular at <col=800000>The Pandemonium<col=000080>.",
  ]],
  [22, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<str>I joined Will and Anne on their Boat and sailed them to a spot",
    "<str>east of the Karamja Shipyard to gather some salvage.",
    "<str>I manned the Salvaging Hook on the Boat and used it to collect",
    "<str>a Cup and a Medallion. However, I was then betrayed by Will",
    "<str>and Anne. They took the Medallion and pushed me overboard,",
    "<str>but I washed up on a nearby Island. I explored this Island and",
    "<str>found it to be home to a bar called The Pandemonium.",
    "<str>I spoke to Steve Beanie, the bartender of The Pandemonium. I",
    "<str>learned from him that Will and Anne recently stole a Map from",
    "<str>The Pandemonium and it was that Map that led them to the",
    "<str>Medallion.",
    "<col=000080>At <col=800000>Steve's<col=000080> suggestion, I spoke with <col=800000>Ribs<col=000080>, the previous owner",
    "<col=000080>of the <col=800000>Map<col=000080> and a regular at <col=800000>The Pandemonium<col=000080>. He believed the",
    "<col=000080><col=800000>Medallion<col=000080> taken by <col=800000>Will<col=000080> and <col=800000>Anne<col=000080> to be cursed, and suggested",
    "<col=000080>I might want to try and hunt them down. I should discuss this",
    "<col=000080>with <col=800000>Steve<col=000080>.",
  ]],
  [24, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<str>I joined Will and Anne on their Boat and sailed them to a spot",
    "<str>east of the Karamja Shipyard to gather some salvage.",
    "<str>I manned the Salvaging Hook on the Boat and used it to collect",
    "<str>a Cup and a Medallion. However, I was then betrayed by Will",
    "<str>and Anne. They took the Medallion and pushed me overboard,",
    "<str>but I washed up on a nearby Island. I explored this Island and",
    "<str>found it to be home to a bar called The Pandemonium.",
    "<str>I spoke to Steve Beanie, the bartender of The Pandemonium. I",
    "<str>learned from him that Will and Anne recently stole a Map from",
    "<str>The Pandemonium and it was that Map that led them to the",
    "<str>Medallion.",
    "<str>At Steve's suggestion, I spoke with Ribs, the previous owner",
    "<str>of the Map and a regular at The Pandemonium. He believed the",
    "<str>Medallion taken by Will and Anne to be cursed, and suggested",
    "<str>I might want to try and hunt them down.",
    "<col=000080>I spoke to <col=800000>Steve<col=000080> about hunting down <col=800000>Will<col=000080> and <col=800000>Anne<col=000080>. He told me",
    "<col=000080>I'd need a <col=800000>Boat<col=000080> of my own and directed me to <col=800000>Junior Jim<col=000080> on",
    "<col=000080>the docks of <col=800000>The Pandemonium<col=000080>.",
  ]],
  [30, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<str>I joined Will and Anne on their Boat and sailed them to a spot",
    "<str>east of the Karamja Shipyard to gather some salvage.",
    "<str>I manned the Salvaging Hook on the Boat and used it to collect",
    "<str>a Cup and a Medallion. However, I was then betrayed by Will",
    "<str>and Anne. They took the Medallion and pushed me overboard,",
    "<str>but I washed up on a nearby Island. I explored this Island and",
    "<str>found it to be home to a bar called The Pandemonium.",
    "<str>I spoke to Steve Beanie, the bartender of The Pandemonium. I",
    "<str>learned from him that Will and Anne recently stole a Map from",
    "<str>The Pandemonium and it was that Map that led them to the",
    "<str>Medallion.",
    "<str>At Steve's suggestion, I spoke with Ribs, the previous owner",
    "<str>of the Map and a regular at The Pandemonium. He believed the",
    "<str>Medallion taken by Will and Anne to be cursed, and suggested",
    "<str>I might want to try and hunt them down.",
    "<str>I spoke to Steve about hunting down Will and Anne. He told me",
    "<str>I'd need a Boat of my own and directed me to Junior Jim on",
    "<str>the docks of The Pandemonium.",
    "<col=000080>I spoke to <col=800000>Junior Jim<col=000080> and traded the <col=800000>Cup<col=000080> I found in exchange",
    "<col=000080>for a <col=800000>Raft<col=000080>. He then helped me build myself a <col=800000>Cargo Hold<col=000080> on my",
    "<col=000080>new <col=800000>Raft<col=000080>. With that done, I should speak to him again about",
    "<col=000080>heading out to sea.",
  ]],
  [36, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<str>I joined Will and Anne on their Boat and sailed them to a spot",
    "<str>east of the Karamja Shipyard to gather some salvage.",
    "<str>I manned the Salvaging Hook on the Boat and used it to collect",
    "<str>a Cup and a Medallion. However, I was then betrayed by Will",
    "<str>and Anne. They took the Medallion and pushed me overboard,",
    "<str>but I washed up on a nearby Island. I explored this Island and",
    "<str>found it to be home to a bar called The Pandemonium.",
    "<str>I spoke to Steve Beanie, the bartender of The Pandemonium. I",
    "<str>learned from him that Will and Anne recently stole a Map from",
    "<str>The Pandemonium and it was that Map that led them to the",
    "<str>Medallion.",
    "<str>At Steve's suggestion, I spoke with Ribs, the previous owner",
    "<str>of the Map and a regular at The Pandemonium. He believed the",
    "<str>Medallion taken by Will and Anne to be cursed, and suggested",
    "<str>I might want to try and hunt them down.",
    "<str>I spoke to Steve about hunting down Will and Anne. He told me",
    "<str>I'd need a Boat of my own and directed me to Junior Jim on",
    "<str>the docks of The Pandemonium.",
    "<str>I spoke to Junior Jim and traded the Cup I found in exchange",
    "<str>for a Raft. He then helped me build myself a Cargo Hold on my",
    "<str>new Raft. He also gave me a Captain's Log to track my",
    "<str>adventures out at sea with.",
    "<col=000080>For my first adventure on my new <col=800000>Raft<col=000080>, <col=800000>Junior Jim<col=000080> suggested",
    "<col=000080>I pick up some <col=800000>Cargo<col=000080> from <col=800000>Port Sarim<col=000080> for him. I should sail",
    "<col=000080>there and collect the <col=800000>Cargo<col=000080>. <col=800000>Jim<col=000080> said the <col=800000>Port Master<col=000080> there",
    "<col=000080>would be able to help me if needed.",
  ]],
  [40, [
    "<str>I spoke to Will and Anne on the Port Sarim docks. They offered",
    "<str>me a role within their new salvaging business.",
    "<str>I joined Will and Anne on their Boat and sailed them to a spot",
    "<str>east of the Karamja Shipyard to gather some salvage.",
    "<str>I manned the Salvaging Hook on the Boat and used it to collect",
    "<str>a Cup and a Medallion. However, I was then betrayed by Will",
    "<str>and Anne. They took the Medallion and pushed me overboard,",
    "<str>but I washed up on a nearby Island. I explored this Island and",
    "<str>found it to be home to a bar called The Pandemonium.",
    "<str>I spoke to Steve Beanie, the bartender of The Pandemonium. I",
    "<str>learned from him that Will and Anne recently stole a Map from",
    "<str>The Pandemonium and it was that Map that led them to the",
    "<str>Medallion.",
    "<str>At Steve's suggestion, I spoke with Ribs, the previous owner",
    "<str>of the Map and a regular at The Pandemonium. He believed the",
    "<str>Medallion taken by Will and Anne to be cursed, and suggested",
    "<str>I might want to try and hunt them down.",
    "<str>I spoke to Steve about hunting down Will and Anne. He told me",
    "<str>I'd need a Boat of my own and directed me to Junior Jim on",
    "<str>the docks of The Pandemonium.",
    "<str>I spoke to Junior Jim and traded the Cup I found in exchange",
    "<str>for a Raft. He then helped me build myself a Cargo Hold on my",
    "<str>new Raft. He also gave me a Captain's Log to track my",
    "<str>adventures out at sea with.",
    "<col=000080>For my first adventure on my new <col=800000>Raft<col=000080>, <col=800000>Junior Jim<col=000080> suggested",
    "<col=000080>I pick up some <col=800000>Cargo<col=000080> from <col=800000>Port Sarim<col=000080> for him. I sailed there",
    "<col=000080>and collected the <col=800000>Cargo<col=000080>. I should now deliver it to the <col=800000>Port",
    "<col=800000>Master<col=000080> on <col=800000>The Pandemonium<col=000080>.",
  ]],
]);

const quest = () => QuestRuntime.questNamed("Pandemonium");

before(async () => { await H.boot(); });
after(H.shutdown);

function journal(f) {
  const strings = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { if (uid >>> 16 === 119) strings.push(text); return original(text, uid); };
  QuestRuntime.openJournal(f.player, quest());
  sender.sendString = original;
  assert.equal(strings[0], "<col=7f0000>Pandemonium</col>");
  return strings.slice(1);
}

test("each recorded stage sends its recorded page, struck-through parts included", (t) => {
  const f = H.actor(t, { at: [3050, 2966, 0] });
  for (const [stage, lines] of PAGES) {
    quest().setStage(f.player, stage);
    assert.deepEqual(journal(f), lines, `stage ${stage}`);
  }
});

test("an unrecorded stage between two recorded ones shows the earlier stage's recorded page", (t) => {
  const f = H.actor(t, { at: [3050, 2966, 0] });
  for (const [stage, recorded] of [[26, 24], [32, 30], [38, 36], [42, 40]]) {
    quest().setStage(f.player, stage);
    assert.deepEqual(journal(f), PAGES.get(recorded), `stage ${stage}`);
  }
});
