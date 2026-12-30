// Run after `yarn build`: node --test tests/temple-of-the-eye-sedridor-zmi.test.cjs
// Archmage Sedridor's tower topic (his page's post-Rune Mysteries variant)
// ends on whether the player spoke to the Mage of Zamorak about the abyssal
// incantation after Temple of the Eye: if they did, Sedridor adds the ritual
// exchange ("Something about a ritual gone wrong?"). That state is Temple of
// the Eye's mage-postquest flag, recorded only when the incantation
// option is actually chosen in the Mage's ordinary Talk-to dialogue. Before this the page variant's two conditions were unanswered and
// the exchange never played there. Wiki evidence (Transcript:Archmage
// Sedridor); no recording checked.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "rune_mysteries";

const SEDRIDOR = 5034, TILE = [3103, 9571, 0], SPOT = [3103, 9570, 0];
const TOWER = "Could you tell me about the old Wizards' Tower?";
before(() => h.setup([[3103, 9571], [3260, 3383]], { definitions: true }));
after(() => h.teardown());

async function towerTopic(f) {
  const npc = h.spawn(f, SEDRIDOR, TILE);
  return h.converse(f, () => h.talk(f, npc), [TOWER]);
}

test("without the Mage post-quest conversation the tower topic ends without the ritual exchange", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"] });
  const lines = await towerTopic(f);
  assert.ok(lines.some((line) => line.includes("We have you to thank for that.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("ritual gone wrong")), JSON.stringify(lines));
});

const MAGE_FLAG = "quest.temple_of_the_eye.mage-postquest";
const INCANTATION = "About that incantation your initiate gave me...";

async function mageActor(t) {
  h.key = "temple_of_the_eye";
  return h.actor(t, {
    at: [3260, 3382, 0], stage: h.quest().completionValue,
    done: ["lost_city", "nature_spirit", "rune_mysteries"],
    attributes: { "quest.enter_the_abyss.stage": 4, "enter-the-abyss:pending-rewards": [] },
  });
}

async function talkMage(f, picks) {
  const npc = h.spawn(f, 2582, [3260, 3383, 0]);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("closing the Mage's menu without the incantation does not set the flag", async (t) => {
  try {
    const f = await mageActor(t);
    const lines = await talkMage(f, ["Nothing. I'm just looking around."]);
    assert.ok(lines.some((line) => line.includes("Ah, you again. What do you want?")), JSON.stringify(lines));
    assert.equal(f.player.getAttribute(MAGE_FLAG) ?? false, false);
    f.player.setLocation(new h.core.Location(...SPOT));
    const sed = await towerTopic(f);
    assert.ok(!sed.some((line) => line.includes("ritual gone wrong")), JSON.stringify(sed));
  } finally {
    h.key = "rune_mysteries";
  }
});

test("the incantation choice records the flag; first talk is long, repeat is short", async (t) => {
  try {
    const f = await mageActor(t);
    const first = await talkMage(f, [INCANTATION, "No thanks."]);
    assert.ok(first.some((line) => line.includes("the one to trace that amulet")), JSON.stringify(first));
    assert.ok(f.player.getAttribute(MAGE_FLAG));
    const second = await talkMage(f, [INCANTATION, "No thanks."]);
    assert.ok(second.some((line) => line.includes("the one that led those fools")), JSON.stringify(second));
    assert.ok(!second.some((line) => line.includes("the one to trace that amulet")), JSON.stringify(second));
    f.player.setLocation(new h.core.Location(...SPOT));
    const sed = await towerTopic(f);
    assert.ok(sed.some((line) => line.includes("Something about a ritual gone wrong?")), JSON.stringify(sed));
  } finally {
    h.key = "rune_mysteries";
  }
});

test("after speaking to the Mage post-quest the tower topic adds the ritual exchange", async (t) => {
  const f = h.actor(t, {
    at: SPOT, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"],
    attributes: { "quest.temple_of_the_eye.mage-postquest": true },
  });
  const lines = await towerTopic(f);
  assert.ok(lines.some((line) => line.includes("Something about a ritual gone wrong?")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Nothing more than Zamorakian hearsay!")), JSON.stringify(lines));
});
