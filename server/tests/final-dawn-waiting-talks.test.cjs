// The Final Dawn: who can be talked to in Janus's basement after "I'll make my own way there.", and what Servius says
// between the report and the interrogation. The waiting people and their tiles are rsprox 232/3128 tick 1198.
// From server/: node --test tests/final-dawn-waiting-talks.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DECLINE = "I'll make my own way there.";
const SERVIUS = 14249, QUEEN = 14251, VIBIA = 14252;
const TRAPDOOR = 56512, STAIRS = 56511, WINDOW = 56498, WINDOW_TILE = [1652, 3093];
const WAITING = {
  14249: [1653, 9494], 14250: [1655, 9492], 14251: [1653, 9492], 14252: [1652, 9490],
  14253: [1649, 9490], 14254: [1651, 9495], 14255: [1648, 9495], 14256: [1646, 9490],
};
const CUTSCENE = [14307, 14245, 14290, 14368, 14367, 14371, 14299];
const SERVIUS_WAITS = "Servius, Teokan of Ralos: Nilsal, my child. We will soon be heading to Cam Torum. You should speak with the Queen if you wish to join us.";

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1650, 9493], [1650, 3093], [1680, 3169]], { definitions: true });
});
after(() => h.teardown());

/** An NPC this player's scene put down. */
const find = (f, id) => {
  for (const npc of h.core.World.getNpcs()) if (npc?.getId?.() === id && npc.__questSceneOwner === f.player) return npc;
  return undefined;
};
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
async function enterHouse(f) {
  await h.clickObject(f, WINDOW, WINDOW_TILE);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [1651, 3094, 0]);
}
const actor = (t, stage, at) => h.actor(t, { stage, at, done: ["the_heart_of_darkness"] });

/** Logs in at the Queen's reveal, hears the interrogation out and declines her trip. */
async function decline(t) {
  const f = actor(t, 25, [1650, 9493, 0]);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  for (const id of CUTSCENE) assert.ok(find(f, id), `${id} is in the cutscene`);
  let swapped = false;
  for (let i = 0; i < 400; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") break;
    if (!line) {
      h.tick(f);
      if (!swapped && find(f, SERVIUS)) {
        swapped = true; // 3128 tick 1198: the minimap and walking are back in the tick they appear
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      }
      continue;
    }
    await h.continueLine(f);
  }
  assert.ok(swapped);
  await h.converse(f, async () => {}, [DECLINE]);
  h.ticks(f, 5);
  return f;
}

test("after the cutscene the recorded people wait, and each has their own talk", async (t) => {
  const f = await decline(t);
  assert.equal(h.stage(f), 26);
  for (const id of CUTSCENE) assert.ok(!find(f, id), `cutscene copy ${id} is gone`);
  for (const [id, [x, y]] of Object.entries(WAITING)) {
    const at = find(f, Number(id))?.getLocation();
    assert.deepEqual(at && [at.getX(), at.getY()], [x, y], id);
  }
  assert.deepEqual(await h.converse(f, () => h.talk(f, find(f, SERVIUS))), [SERVIUS_WAITS]);
  const vibia = await h.converse(f, () => h.talk(f, find(f, VIBIA)));
  assert.equal(vibia[0], "Captain Vibia: I hear you're heading to Cam Torum. You should not waste time.");
  assert.equal(vibia[1], "PLAYER: Are you not joining us?");
  assert.equal(vibia.length, 5);
  const queen = await h.converse(f, () => h.talk(f, find(f, QUEEN)), [DECLINE]);
  assert.match(queen[0], /^Queen Zyanyi Arkan: .*, do you wish to travel with us to Cam Torum\?$/);
  assert.equal(queen.at(-1), "Queen Zyanyi Arkan: Very well, but let me know if you change your mind.");
  assert.equal(h.stage(f), 26);
});

test("they still wait for a player who leaves the basement and comes back, and the Queen still takes them", async (t) => {
  const f = await decline(t);
  f.player.moveTo(new h.core.Location(1644, 9493, 0));
  await h.clickObject(f, STAIRS, [1641, 9492]);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), [1644, 3092, 0]);
  assert.ok(!find(f, SERVIUS));
  // Out of the house, and back in by the window and through the open door to the trapdoor.
  f.player.moveTo(new h.core.Location(1653, 3088, 0));
  h.ticks(f, 3);
  await enterHouse(f);
  await h.clickObject(f, TRAPDOOR, [1643, 3092]);
  h.ticks(f, 16);
  assert.deepEqual(tile(f), [1644, 9492, 0]);
  assert.deepEqual(await h.converse(f, () => h.talk(f, find(f, SERVIUS))), [SERVIUS_WAITS]);
  await h.talk(f, find(f, QUEEN));
  for (let i = 0; i < 40 && h.stage(f) === 26; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "Yes, let's go.");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.stage(f), 27);
});

test("a talk cut short after Janus was searched goes on through the trapdoor", async (t) => {
  const f = actor(t, 24, [1644, 3092, 0]);
  h.ticks(f, 3);
  await h.clickObject(f, TRAPDOOR, [1643, 3092]);
  h.ticks(f, 4);
  assert.equal(h.stage(f), 25);
  assert.deepEqual(tile(f), [1650, 9493, 0]);
  for (const id of CUTSCENE) assert.ok(find(f, id), `${id} is in the cutscene`);
  assert.ok(h.shown(f));
});

test("the palace's Servius takes the report as the Queen does, then sends the player to the safe house", async (t) => {
  const f = actor(t, 10, [1680, 3167, 0]);
  const servius = h.spawn(f, 14377, [1680, 3169, 0]);
  const report = await h.converse(f, () => h.talk(f, servius));
  assert.equal(report[0], "Queen Zyanyi Arkan: You've returned. I trust that means you have news for us?");
  assert.equal(h.stage(f), 11);
  const again = await h.converse(f, () => h.talk(f, servius));
  assert.ok(again.length > 0 && !again.some((line) => line.includes("Cam Torum")), again.join(" | "));
});
