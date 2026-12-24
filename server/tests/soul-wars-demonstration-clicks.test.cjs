/**
 * Nomad's demonstration in a running world, by the player's own clicks: a bone buried on the very tick
 * a scene ends the player's pose must not take the place of that end. The client ignores the burying
 * (827, interrupt priority 5) under the tele-other or the cast (6) and the fall (10), so without the
 * end the player stays folded away, or lies dead, with every step withheld.
 */
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const W = require("./helpers/boss-world.cjs");

const BONES = 526, BURY = 827;
let core, Tutorial, Common;

before(async () => {
  ({ core } = await W.start([[2212, 2857], [2176, 2816], [1935, 5958], [2020, 5990], [2095, 5990]]));
  Tutorial = require("../plugins/minigames/soulwars/Tutorial.SoulWars");
  Common = require("../plugins/minigames/soulwars/Common.SoulWars");
});
after(() => W.stop());

/** A player with bones, and what every tick's update sends them of their own animations. */
function recruit(t) {
  const p = W.player(t, [2211, 2857]);
  p.getInventory().adds(BONES, 1);
  p.sent = [];
  const reset = p.resetUpdating.bind(p);
  p.resetUpdating = () => {
    const id = p.getAnimation()?.getId();
    p.sent.push(id === 65535 ? -1 : id);
    reset();
  };
  return p;
}

const dialogue = (p) => p.getDialogueManager();
const asking = (p) => typeof dialogue(p).getCurrent()?.getOptions === "function";

async function talkThrough(p, npc) {
  const talk = npc.getCurrentDefinition(p).getActions().indexOf("Talk-to") + 1;
  await W.send(p, { type: "npc_option", index: npc.getIndex(), clickType: talk });
  assert.ok(W.until(() => dialogue(p).isActive(), 60), "the talk opens");
  for (let page = 0; page < 60 && dialogue(p).isActive(); page++) {
    const group = p.getPacketSender().getChatboxGroupId();
    await W.send(p, asking(p)
      ? { type: "dialogue_continue", widgetId: (core.OptionDialogue.OPTIONS_WIDGET_ID), childIndex: 1 }
      : { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
    W.tick(1);
  }
  assert.equal(dialogue(p).isActive(), false, "to its end");
}

async function enter(t) {
  const p = recruit(t);
  const nomad = core.NPC.create(10555, new core.Location(2212, 2857, 0));
  core.World.getAddNPCQueue().push(nomad);
  t.after(() => core.World.getRemoveNPCQueue().push(nomad));
  W.tick(2);
  await talkThrough(p, nomad);
  return p;
}

/** In the demonstration at `step`, its opening over, having heard out the Nomad who stands there. */
async function hearOut(t, step) {
  const p = await enter(t);
  assert.ok(W.until(() => Tutorial.inTutorial(p), 10));
  W.tick(32);
  p.setAttribute(Tutorial.ATTRIBUTES.step, step);
  Common.varbit(p, "soul_wars_tutorial", step);
  const shown = (npc) => core.CacheDefinitions.getNpc(npc.getId()).transforms?.[step] ?? -1;
  const nomad = [...Tutorial.states.get(p).area.npcs].find((npc) => npc.getId() >= 10548 && npc.getId() <= 10553 && shown(npc) === 10516);
  p.moveTo(nomad.getLocation().clone().add(0, -1));
  W.tick(2);
  await talkThrough(p, nomad);
  return p;
}

for (const [scene, begin, pose] of [
  ["the teleport in", enter, 1816],
  ["the teleport to the red base", (t) => hearOut(t, 12), 714],
  ["the fall at the red base", (t) => hearOut(t, 13), 836],
]) {
  test(`${scene}: a bone buried on the tick its pose ends leaves nobody in it`, async (t) => {
    // Once to see how long after it starts the pose ends, once to click then.
    const watched = await begin(t);
    assert.ok(W.until(() => watched.sent.includes(-1, watched.sent.lastIndexOf(pose) + 1) && watched.sent.includes(pose), 40), JSON.stringify(watched.sent));
    const start = watched.sent.lastIndexOf(pose);
    const length = watched.sent.indexOf(-1, start) - start;
    Tutorial.leave(watched);

    const p = await begin(t);
    assert.ok(W.until(() => p.sent.includes(pose), 40));
    W.tick(p.sent.lastIndexOf(pose) + length - p.sent.length);
    await W.clickItem(p, BONES, "Bury");
    W.tick(1);
    assert.equal(p.getInventory().getAmount(BONES), 0, "buried on that tick");
    assert.equal(p.sent.at(-1), -1, `the pose's end is sent, not the burying (${BURY})`);
    Tutorial.leave(p);
  });
}
