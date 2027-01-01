// Run after `yarn build`: node --test tests/area-overlay-leaving.test.cjs
// Places with an overlay of their own over the screen (toplevel 161:1), and what becomes of the slot as a player leaves them:
// their own overlay goes, what another feature has there by then stays. Client bytes, every plugin and World.process.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");

const SLOT = (161 << 16) | 1, FADE = 174, DARKNESS = 96, ESSENCE = 406, SNOW = 167, SEA = 609, MINE = 611;
const AWAY = [3213, 3424, 0], LOBBY = "3816,3024,0", RED_RUM = 8940;
const ROPE = { id: 26370, x: 2881, y: 5311 }, BANDOS_DOOR = { id: 26503, x: 2863, y: 5354 };
// The rum's black and its opening, in ticks from the drink (docs/trouble-brewing.md).
const BLACK = 5, OPEN = 10, STAND = 13;

const PLACES = [
  { name: "the God Wars Dungeon", at: [2882, 5310, 2], own: ESSENCE },
  { name: "Bandos's chamber", at: [2866, 5356, 2], own: ESSENCE },
  { name: "Armadyl's chamber", at: [2832, 5302, 2], own: ESSENCE },
  { name: "Saradomin's chamber", at: [2897, 5269, 0], own: ESSENCE },
  { name: "Zamorak's chamber", at: [2925, 5325, 2], own: ESSENCE },
  { name: "a private chamber of Bandos", at: [2862, 5354, 2], own: ESSENCE, async enter(f) {
    f.player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 150_000));
    f.player.setAttribute("godwars:essence:bandos", 40);
    require("../plugins/bosses/godwars/Common.GodWars").setEssence(f.player, { key: "bandos", essenceVarbit: 3975 }, 40);
    await click(f, 2, BANDOS_DOOR);
    go(4);
    assert.equal(f.player.getArea().isGodWarsInstance, true);
  } },
  { name: "the Ancient Prison", at: [2856, 5227, 0], own: ESSENCE },
  { name: "Nex's chamber", at: [2910, 5203, 0], own: ESSENCE },
  { name: "the snow north of Trollheim", at: [2836, 3740, 0], own: SNOW },
  { name: "the sea floor off Fossil Island", at: [3732, 10281, 1], own: SEA },
  { name: "the Volcanic Mine", at: [3816, 3808, 0], own: MINE, async enter(f) {
    const Game = require("../plugins/minigames/volcanicmine/Game.VolcanicMine");
    Game.joinable().join(f.player);
    f.t.after(() => { Game.current?.end(); Game.reset(); });
  } },
];

let core;
before(async () => {
  await h.setup([AWAY, [3816, 3024], [2916, 3745], ...PLACES.map(({ at }) => at), [3808, 10193]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const go = (ticks) => { for (let i = 0; i < ticks; i++) core.World.process(); };
const send = (f, bytes) => f.connection.dispatch(decodeClientPackets(Buffer.from(bytes)));
/** A click on an object, its first or second option. */
const click = (f, option, { id, x, y }) => send(f, option === 1
  ? [96, (x + 128) & 255, x >> 8, y & 255, y >> 8, 0, id >> 8, (id + 128) & 255]
  : [28, x >> 8, (x + 128) & 255, y >> 8, (y + 128) & 255, 128, id >> 8, id & 255]);

/** A player who has walked into `place` from elsewhere, its overlay over their screen. */
async function inside(t, place) {
  const f = h.actor(t, { at: AWAY }), { player } = f, sender = player.getPacketSender();
  player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => f.connection.hasTurnInput());
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(Common.api, "emitCustomEvent", (name, e) => {
    if (name === "quest:is-complete" && e.key === "cabin_fever") e.complete = true;
    else emit(name, e);
  });
  go(2);
  player.moveTo(new core.Location(...place.at));
  go(3);
  await place.enter?.(f);
  go(3);
  const mounts = [], mount = sender.mountSubInterface;
  sender.mountSubInterface = function (uid, group, ...rest) {
    if (uid === SLOT) mounts.push([core.World.getProcessCycle() - f.from, group]);
    return mount.call(this, uid, group, ...rest);
  };
  Object.assign(f, {
    sender, mounts, from: core.World.getProcessCycle(),
    over: () => sender.getSubInterfaceAt(SLOT),
    at: () => Common.key(player.getLocation()),
  });
  assert.equal(f.over()?.groupId, place.own, "its overlay is up");
  return f;
}

for (const place of PLACES) {
  test(`${place.name}: moved out, its overlay goes`, async (t) => {
    const f = await inside(t, place);
    f.player.moveTo(new core.Location(...AWAY));
    go(4);
    assert.equal(f.over()?.groupId, undefined);
  });

  for (const group of [FADE, DARKNESS]) {
    test(`${place.name}: moved out under another feature's overlay (${group}), that one stays`, async (t) => {
      const f = await inside(t, place);
      const other = f.sender.mountSubInterface(SLOT, group, 1);
      f.player.moveTo(new core.Location(...AWAY));
      go(4);
      assert.ok(f.over() === other, "the same mount, never closed");
    });
  }

  test(`${place.name}: a drink of rum takes them out, and its black stays until it opens by itself`, async (t) => {
    const f = await inside(t, place), { player } = f;
    player.getInventory().add(new core.Item(RED_RUM, 1));
    const slot = player.getInventory().getSlotForItemId(RED_RUM);
    const op = [2, 3, 4, 6, 7][core.CacheDefinitions.getItem(RED_RUM).inventoryActions.indexOf("Drink")];
    f.mounts.length = 0;
    await send(f, [91, 0, 149, 0, 0, slot >> 8, slot & 255, RED_RUM >> 8, RED_RUM & 255, op]);
    f.from = core.World.getProcessCycle() + 1;
    go(1);
    assert.equal(player.getInventory().getAmount(RED_RUM), 0, "drunk");
    go(STAND);
    assert.equal(f.at(), LOBBY);
    assert.deepEqual(f.mounts, [[BLACK, FADE], [OPEN, FADE]], "black once, open once");
    assert.equal(f.over(), undefined);
  });
}

test("up the rope out of the God Wars Dungeon the snow falls", async (t) => {
  const f = await inside(t, PLACES[0]);
  await click(f, 1, ROPE);
  go(6);
  assert.equal(f.at(), "2916,3745,0");
  assert.equal(f.over()?.groupId, SNOW);
});
