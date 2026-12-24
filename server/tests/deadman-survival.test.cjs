// Run after `yarn build`: node --test tests/deadman-survival.test.cjs
// Deadman takes away the ring of life and escape crystal, and closes some doors to the skulled.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const attach = require("../plugins/modes/deadman/Survival.DeadmanMode");

function world(enabled) {
  const custom = {};
  const before = [];
  attach({
    getPluginConfig: () => enabled,
    onCustomEvent: (name, handler) => (custom[name] = handler),
    onBeforeObjectInteraction: (handler) => before.push(handler),
  });
  return { custom, before };
}

function character(profile, skulled = false) {
  const messages = [];
  return { messages, getProfile: () => profile, isSkulled: () => skulled, sendMessage: (text) => messages.push(text) };
}

test("a Deadman character loses the ring of life and escape crystal; a main character keeps them", () => {
  const { custom } = world(true);
  for (const [profile, expected] of [["deadman", true], ["main", false]]) {
    const escape = { player: character(profile), refused: false };
    custom["ring-of-life:can-escape"](escape);
    assert.equal(escape.refused, expected);
    const crystal = { player: character(profile), claimed: false };
    custom["escape-crystal:claimed"](crystal);
    assert.equal(crystal.claimed, expected);
  }
});

test("only a skulled Deadman character is refused the dive, the private fight and the Colosseum", () => {
  const { custom, before } = world(true);
  for (const [profile, skulled, expected] of [["deadman", true, true], ["deadman", false, false], ["main", true, false]]) {
    for (const name of ["fossil-island:dive", "hueycoatl:private", "colosseum:enter"]) {
      const request = { player: character(profile, skulled), refused: false };
      custom[name](request);
      assert.equal(request.refused, expected, `${name} ${profile} ${skulled}`);
    }
    const click = { objectId: 50751, player: character(profile, skulled), handled: false };
    before[0](click);
    assert.equal(click.handled, expected);
  }
});

test("during combat a Deadman character is refused the Theatre of Blood (another player) and Death's Office (anyone)", () => {
  const { custom, before } = world(true);
  const fighting = (profile, sinceAttacked, sincePlayer, coming = false) => Object.assign(character(profile), {
    getCombat: () => ({ getHitQueue: () => ({ hasIncomingPlayerHit: () => coming }), ticksSinceAttacked: () => sinceAttacked, ticksSinceAttackedByPlayer: () => sincePlayer }),
  });
  // [profile, ticks since attacked, ticks since a player's attack, a hit on its way, theatre refused, office refused]
  for (const [profile, attacked, byPlayer, coming, theatre, office] of [
    ["deadman", 15, 15, false, true, true], ["deadman", 16, 16, false, false, false], ["deadman", 3, Infinity, false, false, true],
    ["deadman", Infinity, Infinity, true, true, true], ["main", 1, 1, true, false, false],
  ]) {
    const enter = { player: fighting(profile, attacked, byPlayer, coming), refused: false };
    custom["tob:enter"](enter);
    assert.equal(enter.refused, theatre);
    const click = { objectId: 1, definition: { getName: () => "Death's domain" }, player: fighting(profile, attacked, byPlayer, coming), handled: false };
    for (const handler of before) handler(click);
    assert.equal(click.handled, office);
  }
});

test("an ordinary world attaches nothing", () => {
  const { custom, before } = world(false);
  assert.deepEqual([Object.keys(custom), before.length], [[], 0]);
});
