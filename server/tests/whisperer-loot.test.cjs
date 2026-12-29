// Run after `yarn build`: node --test tests/whisperer-loot.test.cjs
// Where the Whisperer's loot lies (docs/whisperer.md, "The kill in the Shadow Realm"). Every plugin is loaded and the
// world ticks: the Odd Figure is really disturbed, she really pulls the player into the Shadow Realm, dies there through
// the hit queue and the death task, and the loot is taken with a real ground click. Supplied, not played: the account,
// the two killing hits' damage and the player's hitpoints between ticks.
// Live: rsprox 3281, 3285 and 3299 (every post-quest kill they hold, one awakened) and 1703 (the quest's).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { PickupItemPacketListener } = require("../dist/net/packet/impl/PickupItemPacketListener");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const Common = require("../plugins/bosses/whisperer/Common.Whisperer");

const { site, items, killFade } = Common.data;
const SHADOW_MAX_X = site.arena[1] - site.realmOffset;
const CHAPTERS_STAGE = 7;
const inShadow = (location) => location.getX() <= SHADOW_MAX_X;
const tile = (location) => [location.getX(), location.getY(), location.getZ()];

// Her death timing comes with the NPC definitions.
before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard file is neither read nor written.
beforeEach((t) => {
  const owns = (file) => typeof file === "string" && path.basename(file) === "whisperer-scoreboard.json";
  const read = fs.readFileSync, write = fs.writeFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => (owns(file) ? "{}" : read(file, ...args)));
  t.mock.method(fs, "writeFileSync", (file, ...args) => (owns(file) ? undefined : write(file, ...args)));
});

async function fight(t, { quests = { all: "complete" }, inventory = [], prepare, awaken = false } = {}) {
  const v = await bossVisit(t, {
    at: [2655, 6372], quests, inventory: [{ item: items.fragment, amount: 1 }, ...inventory],
  });
  prepare?.(v);
  /** What the world and the client heard, by tick. */
  const log = { fades: [], placed: [], deathAnimation: null };
  const tickNow = () => v.core.World.getProcessCycle();
  const observer = v.PM.createApi(`WhispererLoot-${v.username}`);
  observer.onCustomEvent("npc-drops:placed", (event) => {
    if (event.player === v.player) log.placed.push({ tick: tickNow(), npc: event.npc, items: event.items });
  });
  observer.onNpcDeathAnimation(({ npc }) => { if (npc === v.session?.fight?.boss) log.deathAnimation = tickNow(); });
  const sender = v.player.getPacketSender(), script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => {
    if (id === killFade.script) log.fades.push({ tick: tickNow(), args });
    return script(id, ...args);
  };
  const figure = [...v.core.World.getNpcs()].find((npc) => npc?.getId() === Common.data.npcs.figure && !npc.getPrivateArea());
  assert.ok(figure, "the Odd Figure stands in the cathedral");
  v.input(() => v.clickNpc(figure, "Disturb"));
  if (awaken) {
    v.until(() => MultiChatboxPrompt.getPending(v.player), 10, "the orb's question");
    v.input(() => MultiChatboxPrompt.handleInterfaceActionClick({
      player: v.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1, action: 1,
    }));
  }
  v.log = log;
  v.tickNow = tickNow;
  return v;
}

/** Waits for the fight, then beats her first hitpoints; she heals and starts her last stand. */
function begin(v) {
  v.until(() => Common.sessionOf(v.player)?.fight && !Common.sessionOf(v.player).fight.waking, 30, "she wakes");
  v.session = Common.sessionOf(v.player);
  v.boss = v.session.fight.boss;
  v.lethalHit(v.boss);
  v.until(() => v.session.fight.enraged, 5, "she heals for her last stand");
}

/** Kills her where she is and follows the kill tick by tick until 8 ticks after the count. */
function kill(v) {
  const steps = [];
  let counted = null;
  v.lethalHit(v.boss);
  for (let i = 0; i < 30 && (counted === null || v.tickNow() < counted + 8); i++) {
    v.tick();
    steps.push({ tick: v.tickNow(), at: v.player.getLocation().clone(), boss: v.boss.getLocation().clone() });
    counted ??= v.lines.find(({ text }) => /Whisperer( \(Awakened\))? kill count is/.test(text))?.tick ?? null;
  }
  assert.ok(counted !== null, `a kill count: ${JSON.stringify(v.messages)}`);
  return { steps, counted, at: (tick) => steps.find((step) => step.tick === tick)?.at };
}

const pullIn = (v) => v.until(() => inShadow(v.player.getLocation()), 12, "she pulls the player into the Shadow Realm");

/** The kill's piles: all in the cathedral, and each comes up with a real Take. */
function takeAll(v) {
  assert.equal(v.log.placed.length, 1, "one roll of loot");
  const { items: piles } = v.log.placed[0];
  assert.ok(piles.length > 0, "she dropped something");
  for (const pile of piles) assert.equal(inShadow(pile.getPosition()), false, `loot in the Shadow Realm: ${tile(pile.getPosition())}`);
  for (const pile of piles) {
    const at = pile.getPosition(), id = pile.getItem().getId();
    const carried = () => v.player.getInventory().getAmount(id);
    const had = carried();
    v.until(() => {
      if (carried() > had) return true;
      // A second click inside 300 ms of the last pickup is refused, and test ticks take no time.
      v.player.getLastItemPickup().reset(1);
      v.input(() => PickupItemPacketListener.pickup(v.player, id, at.getX(), at.getY()));
      return carried() > had;
    }, 20, `${id} is taken from ${tile(at)}`);
  }
  return piles;
}

/** Both post-quest kinds of kill: she stays in the Shadow Realm, and the player is back before the count. */
function assertLiveOrder(v, { counted, at }) {
  const died = v.log.deathAnimation;
  // 3281, 5845-5851: death animation, +4 fade out, +5 back in the cathedral as it fades in, +6 the count and the loot.
  assert.deepEqual(v.log.fades.filter(({ tick }) => tick >= died).map(({ tick, args }) => [tick - died, args]),
    [[4, [0, 255, 0, 0, killFade.cycles]], [5, [0, 0, 0, 255, killFade.cycles]]]);
  assert.equal(inShadow(at(died + 4)), true, "still in the Shadow Realm behind the fade");
  assert.equal(inShadow(at(died + 5)), false, "back in the cathedral the tick before the count");
  assert.equal(counted, died + 6);
  assert.equal(v.log.placed[0].tick, counted, "the loot comes with the count");
}

test("a kill in the Shadow Realm leaves its loot in the cathedral, where the player is back a tick before it", async (t) => {
  const v = await fight(t);
  begin(v);
  pullIn(v);
  const fellAt = tile(v.boss.getLocation());
  const done = kill(v);
  for (const pile of takeAll(v))
    assert.deepEqual(tile(pile.getPosition()), [fellAt[0] + site.realmOffset, fellAt[1], fellAt[2]], "her own tile, in the cathedral");
  assertLiveOrder(v, done);
  for (const step of done.steps) assert.deepEqual(tile(step.boss), fellAt, "she stays where she fell");
  assert.equal(v.messages.filter((text) => /kill count is/.test(text)).length, 1);
});

test("an awakened kill leaves its loot in the cathedral too", async (t) => {
  const v = await fight(t, { inventory: [{ item: items.awakenerOrb, amount: 1 }], awaken: true });
  begin(v);
  assert.ok(v.session.fight.awakened);
  pullIn(v);
  const done = kill(v);
  takeAll(v);
  assertLiveOrder(v, done);
});

test("Desert Treasure II's kill counts in the Shadow Realm, with its loot already in the cathedral (rsprox 1703, 16251-16252)", async (t) => {
  const v = await fight(t, {
    quests: { all: "complete", "Desert Treasure II - The Fallen Empire": CHAPTERS_STAGE },
    prepare: ({ player, tick }) => {
      player.setAttribute("desert-treasure-ii:lassar", { entered: true, cathedralEntered: true, sanity: 100 });
      tick(); // in the city before the fight, where the quest lays its finds
    },
  });
  begin(v);
  assert.equal(v.session.quest, true, "the quest's fight");
  pullIn(v);
  const { counted, at } = kill(v);
  const died = tile(v.boss.getLocation());
  const piles = takeAll(v);
  assert.equal(counted, v.log.deathAnimation + 6);
  assert.deepEqual(v.log.fades.filter(({ tick }) => tick >= counted - 1).map(({ tick }) => tick - counted), [0, 1], "the fade out comes with the count");
  assert.equal(inShadow(at(counted)), true);
  assert.equal(inShadow(at(counted + 1)), false);
  const remains = v.player.getAttribute("desert-treasure-ii:lassar").remains;
  assert.deepEqual(remains, [died[0] + site.realmOffset, died[1]], "the entrails lie on her tile in the cathedral, moved once");
  assert.deepEqual(tile(piles[0].getPosition()).slice(0, 2), remains);
  // The quest lays its own keys and schematics in the city and again in the fight's instance: only the first ones are left.
  v.until(() => v.player.getPrivateArea() === null, 5, "the instance ends");
  const finds = [...v.core.World.getItems()].filter((item) => item?.getOwner() === v.player.getUsername() && !item.isPendingRemoval())
    .map((item) => [item.getItem().getId(), ...tile(item.getPosition())].join());
  assert.ok(finds.length > 0, "the quest's finds lie in the city");
  assert.deepEqual(finds.filter((find, i) => finds.indexOf(find) !== i), [], "none lies there twice");
});

test("a kill made before she pulls the player in drops its loot where she fell, with no fade", async (t) => {
  const v = await fight(t);
  begin(v);
  assert.equal(inShadow(v.player.getLocation()), false);
  // No attack reaches her between the heal and the pull; only damage that is none could end her here.
  assert.equal(v.boss.isUntargetable(), true);
  v.boss.setUntargetable(false);
  const fellAt = tile(v.boss.getLocation());
  const { steps } = kill(v);
  assert.equal(steps.some(({ at }) => inShadow(at)), false, "never in the Shadow Realm");
  assert.deepEqual(v.log.fades, []);
  for (const pile of takeAll(v)) assert.deepEqual(tile(pile.getPosition()), fellAt);
});

test("leaving while she dies ends the kill's fade", async (t) => {
  const v = await fight(t);
  begin(v);
  pullIn(v);
  v.lethalHit(v.boss);
  v.until(() => v.log.deathAnimation !== null, 6, "she dies");
  require("../plugins/bosses/whisperer/Site.Whisperer").leave({ player: v.player });
  v.ticks(10);
  assert.deepEqual(v.log.fades.filter(({ tick }) => tick >= v.log.deathAnimation), [], "no fade outside");
  assert.deepEqual(tile(v.player.getLocation()), site.outside);
  for (const { items: piles } of v.log.placed)
    for (const pile of piles) assert.equal(inShadow(pile.getPosition()), false);
});
