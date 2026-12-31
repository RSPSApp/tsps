// Run after `yarn build`: node --test tests/tombs-filtered-lines.test.cjs
// The raid's lines that live sends on the filtered channel (type 105, never 0, in rsprox.net 101, 553, 1751, 1753, 1762, 1844, 1852, 3429
// and 3431), and the ones beside them that it doesn't. Nobody eats a honey locust there: its line is type 105 with other food.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const h = require("./helpers/tombs-raid.cjs")("tombs-filtered-lines");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Shared, fight, ticks } = h;

/** What the player is sent from now on: "filtered" or "plain", and the line without its colours. */
function lines(t, { player }) {
  const sent = [];
  const sender = player.getPacketSender();
  const bare = (text) => text.replace(/<[^>]*>|@mes_[a-z_]+@/g, "");
  const { sendTypedMessage, sendMessage } = sender;
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => {
    sent.push([type === h.core.ChatType.SPAM ? "filtered" : "plain", bare(text)]);
    return sendTypedMessage.call(sender, type, text, ...rest);
  });
  t.mock.method(sender, "sendMessage", (text, ...rest) => { sent.push(["plain", bare(text)]); return sendMessage.call(sender, text, ...rest); });
  // Without the raid's own tasks ("You have failed ...").
  return () => sent.splice(0).filter(([, text]) => !/^You have failed/.test(text));
}

test("the raid's supplies: nectar, honey locust, the doses left and the last one are filtered, tears are not", async (t) => {
  const { party: [client] } = await fight(t, 1, "HET_PUZZLE");
  const { ItemIdentifiers: I, Item, TimerKey } = h.core;
  const { player } = client;
  const sent = lines(t, client);
  const use = (id) => {
    player.getTimers().cancel(TimerKey.FOOD);
    player.getTimers().cancel(TimerKey.POTION);
    const item = new Item(id, 1);
    player.getInventory().setItem(0, item);
    sent();
    PM.emitItemAction({ player, item, itemId: id, slot: 0, clickType: 1, interfaceId: 149, handled: false });
    return sent();
  };
  assert.deepEqual(use(I.NECTAR_4_), [["filtered", "You drink some of the nectar. It hurts! This was not made for mortals."], ["filtered", "You have 3 doses left."]]);
  assert.deepEqual(use(I.TEARS_OF_ELIDINIS_2_), [["plain", "You drink some of the tears."], ["filtered", "You have 1 dose left."]]);
  assert.deepEqual(use(I.TEARS_OF_ELIDINIS_1_), [["plain", "You drink some of the tears."], ["filtered", "You have used the last of it."]]);
  assert.deepEqual(use(I.HONEY_LOCUST), [["filtered", "It heals some health."]]);
});

test("a raider pushed off the Wardens' core or a siphon, or out of Ba-Ba's rubble", async (t) => {
  const pushed = async (name, push) => {
    const { room, party: [client] } = await fight(t, 1, name);
    h.stand(client, Shared.ROOMS[name].challenge);
    const sent = lines(t, client);
    push(room, client.player);
    return sent().filter(([, text]) => /^You are/.test(text));
  };
  const rubble = { getLocation: () => new h.core.Location(0, 0, 0), getSize: () => 1 };
  assert.deepEqual(await pushed("WARDENS_P1", (room, player) => room.shove(player, "You are pushed off the core.")), [["filtered", "You are pushed off the core."]]);
  assert.deepEqual(await pushed("APMEKEN_BOSS", (room, player) => room.shoveOut(player, rubble)), [["filtered", "You are knocked back from the rubble."]]);
});

test("Het's mirrors", async (t) => {
  const { room, party: [client] } = await fight(t, 1, "HET_PUZZLE");
  const sent = lines(t, client);
  const { LOOSE_MIRRORS: [[x, y, rotation]], MIRROR_DIRTY, MIRROR_ITEM } = require("../plugins/minigames/toa/Het.TombsOfAmascut");
  room.placeLayout({ x, y, z: 0 }, MIRROR_DIRTY, 10, rotation); // a raid of three has the first
  room.useMirror(client.player, { getLocation: () => new h.core.Location(x, y, 0) }, 1);
  client.player.getInventory().setItem(0, new h.core.Item(MIRROR_ITEM, 1));
  room.takeMirrors(true);
  assert.deepEqual(sent(), [["filtered", "You quickly brush away the dust coating the mirror."], ["filtered", "The shaking breaks the mirrors you're holding."]]);
});

test("Akkha's elements", async (t) => {
  const { room, party: [client] } = await fight(t, 1, "HET_BOSS");
  h.stand(client, Shared.ROOMS.HET_BOSS.challenge);
  room.attack = () => [];
  const sent = lines(t, client);
  const seen = [];
  for (const quadrant of [0, 1, 2]) {
    sent();
    room.applyEffect(client.player, quadrant);
    seen.push(...sent());
  }
  assert.deepEqual(seen, [
    ["filtered", "You have been consumed by darkness!"],
    ["filtered", "You have been struck by lightning and can't use protection prayers!"],
    ["filtered", "Your attacks have been slowed by some ice!"],
  ]);
  let melted = [];
  for (let i = 0; i < 40 && !melted.length; i++) { h.heal([client]); ticks(1); melted = sent().filter(([, text]) => /ice/.test(text)); }
  assert.deepEqual(melted, [["plain", "The ice around you melts away."]]);
});

test("the steps out of Zebak's water", async (t) => {
  const { room, party: [client] } = await fight(t, 1, "CRONDIS_BOSS");
  const sent = lines(t, client);
  const rock = client.player.getLocation();
  room.startSwimming(client.player);
  sent();
  room.climbOut(client.player, { x: rock.getX(), y: rock.getY() });
  assert.deepEqual(sent(), [["filtered", "You use the steps to get yourself back onto the island."]]);
});

test("the Wardens' divine attack: the prayers' line, not the one before it", async (t) => {
  const { room, party: [client] } = await fight(t, 1, "WARDENS_P1");
  h.stand(client, Shared.ROOMS.WARDENS_P1.challenge);
  const sent = lines(t, client);
  room.moving = client.player; // the projectile's start
  room.movingCanAttack = false;
  room.sendDivine({ style: "magic", message: "The warden launches an arcane spell.", sound: 208 });
  assert.deepEqual(sent(), [["plain", "The warden launches an arcane spell."], ["filtered", "Your protection prayers have been disabled!"]]);
});
