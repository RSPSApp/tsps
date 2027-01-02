// Run after `yarn build`: node --test tests/yama-hiscores-engine.test.cjs
// "Do you keep any record of our fights?" played through the real dialogue engine
// (quest-capture-harness: real Player, plugins and packets): the talk ends and
// yama_scoreboard (913) is still open at the end, not closed by the chat's end.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("../plugins/bosses/yama/Records.Yama").resetWorld();
h.key = "one_small_favour";

const TILE = [1435, 10070, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

/** An actor inside their own Yama's Domain, beside his seated throne form, contract signed. */
async function inDomain(t) {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const f = h.actor(t, { at: TILE, stage: 0, done: ["a_kingdom_divided"] });
  assert.equal(Domain.enter(f.player), true);
  for (let i = 0; i < Common.data.domain.fade.inTicks + 2; i++) h.tick(f);
  f.player.getDialogueManager().advance();
  h.ticks(f, 3);
  const { throne } = Domain.sessionOf(f.player);
  t.after(() => Domain.sessionOf(f.player)?.end());
  assert.equal(throne.getContentId(f.player), Common.data.npcs.throneYama, "seated Yama");
  const at = throne.getLocation();
  f.player.moveTo(new h.core.Location(at.getX() + 1, at.getY() - 1, at.getZ()));
  h.ticks(f, 2);
  f.player.setAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE, true);
  f.player.setAttribute(Common.LAST_RESULT_ATTRIBUTE, null);
  return { f, throne };
}

test('"Do you keep any record of our fights?" leaves the hiscores board (913) open', async (t) => {
  const { f, throne } = await inDomain(t);
  const lines = await h.converse(f, () => h.talk(f, throne), [
    "Actually, I have some questions.",
    "Do you keep any record of our fights?",
  ]);
  assert.ok(lines.some((line) => line.includes("For your reading pleasure.")), JSON.stringify(lines));
  assert.equal(f.player.getInterfaceId(), 913, "the board is still open after the talk ends");
});
