// Run after `yarn build`: node --test tests/grown-dog-raid-death.test.cjs
// A death in the Theatre of Blood is always a dangerous one (Wiki, Death mechanics), and a grown dog runs off on an unsafe death
// (Wiki "Dog", Loss; Talk:Dog, 7 October 2026: "including TOA wipes"). Real raids, deaths, saves and logins, every plugin loaded.
const h = require("./helpers/theatre-raid.cjs")("grown-dog-raid-death");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Pets = require("../plugins/npcs/Pets.plugin").__internals;

const DOG = 34431, DOG_NPC = 16361, PUPPY = 34503, PUPPY_NPC = 16433;
const follower = ({ player }) => player.getAttribute("pets:current")?.getId() ?? null;

function takeOut(client, item) {
  Pets.drop(client.player, item, true, { silent: true });
  h.ticks(2);
}

function dies({ player }) {
  player.setHitpoints(0);
  player.appendDeath();
}

test("one of two dies in the fight: their dog runs off, the other's stays, and the raid goes on", async (t) => {
  const { raid, party: [dead, alive] } = await h.fight(t, 2, "MAIDEN");
  takeOut(dead, DOG);
  takeOut(alive, DOG);
  assert.deepEqual([follower(dead), follower(alive)], [DOG_NPC, DOG_NPC]);
  dies(dead);
  for (let i = 0; i < 12; i++) { h.heal([alive]); h.ticks(1); }
  assert.equal(raid.member(dead.player).jailed, true);
  assert.equal(raid.member(alive.player).jailed, false);
  assert.deepEqual([follower(dead), dead.player.getInventory().contains(DOG), follower(alive)], [null, false, DOG_NPC]);
});

test("a puppy stays through the same death", async (t) => {
  const { raid, party: [dead, alive] } = await h.fight(t, 2, "MAIDEN");
  takeOut(dead, PUPPY);
  dies(dead);
  for (let i = 0; i < 12; i++) { h.heal([alive]); h.ticks(1); }
  assert.equal(raid.member(dead.player).jailed, true);
  assert.equal(follower(dead), PUPPY_NPC);
});

test("a connection lost in the fight counts as a death there, and the dog is gone at the next login; one lost outside a fight isn't", async (t) => {
  const { raid, party: [away, other] } = await h.fight(t, 2, "MAIDEN");
  takeOut(away, DOG);
  h.heal([away, other]);
  const back = await h.reconnect(away);
  assert.deepEqual([follower(back), back.player.getInventory().contains(DOG)], [null, false]);
  assert.equal(back.player.getAttribute("pets:active-item") ?? null, null, "nor waiting for the login after");
  raid.leave(other.player, "");
  h.ticks(6);
  takeOut(other, DOG);
  const again = await h.reconnect(other);
  assert.equal(follower(again), DOG_NPC);
});
