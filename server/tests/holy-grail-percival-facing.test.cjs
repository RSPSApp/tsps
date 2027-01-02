// Run after `yarn build`: node --test tests/holy-grail-percival-facing.test.cjs
//
// Public normal-world recordings of revision 243 on rsprox.com:
//   B 0fbd6c2925f642fab47e62900ccd9fae t1008 (world 313), C 2868d44e310244c49f1501c15a083ea2 t7790 (world 408).
// On the tick Sir Percival is added at 2961,3505 with his first line, the player (2961,3506) turns from the
// sacks to him and he turns to the player. Clicks are packets.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_TILE = [2961, 3506, 0], PERCIVAL_TILE = [2961, 3505, 0];
const tileOf = (at) => [at.getX(), at.getY(), at.getZ()];
let core;
before(async () => {
  h.key = "holy_grail";
  await h.setup([[2961, 3505], [3222, 3218]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

test("Sir Percival and the player turn to each other as he steps out of the sack (B t1008, C t7790)", async (t) => {
  const I = core.ItemIdentifiers;
  const f = h.actor(t, { at: PLAYER_TILE, stage: 8, done: ["merlins_crystal"], items: [I.MAGIC_GOLD_FEATHER, I.MAGIC_WHISTLE] });
  // Every turn of anyone, to a tile or to an actor, as [who, tile].
  const turns = [], Mobile = Object.getPrototypeOf(core.NPC.prototype);
  for (const name of ["setPositionToFace", "setMobileInteraction"]) {
    const turn = Mobile[name];
    Mobile[name] = function (target, ...rest) {
      const tile = target?.getLocation?.() ?? target;
      if (tile) turns.push([this, tileOf(tile)]);
      return turn.call(this, target, ...rest);
    };
    t.after(() => { Mobile[name] = turn; });
  }
  await h.clickObject(f, 23, [2962, 3506], 2);
  assert.equal(h.shown(f).text, "You hear muffled noises from the sack. You open the sack.");
  turns.length = 0;
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Wow, thank you! I could hardly breathe in there!");
  const percival = [...core.World.getNpcs()].find((npc) => npc?.getId?.() === core.NpcIdentifiers.SIR_PERCIVAL && npc.getOwner?.() === f.player);
  assert.deepEqual(tileOf(percival.getLocation()), PERCIVAL_TILE);
  const last = (who) => turns.filter(([actor]) => actor === who).at(-1)?.[1];
  assert.deepEqual({ player: last(f.player), percival: last(percival) }, { player: PERCIVAL_TILE, percival: PLAYER_TILE });
  assert.ok(percival.getInteractingMobile() === f.player, "he faces the player, not a tile");
});
