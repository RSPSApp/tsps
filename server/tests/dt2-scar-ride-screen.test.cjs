// Run after `yarn build`: node --test tests/dt2-scar-ride-screen.test.cjs
// Desert Treasure II: the Catalytic Guardian's ride into the Scar, tick by tick against rsprox 1703 (rev 226, an ordinary
// world): the first ride, 4856-4876, and the way back in, 8235-8242. What the screen shows, that the minimap goes, that the
// player is held until the tick after the light, and that whatever ends the ride gives all of it back. The players' own clicks
// through the client's packets, every plugin loaded; supplied are the accounts, the quest stage, what they carry and where they stand.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const GUARDIAN = 12384, AT = [3611, 9473];
const BLACK = 174, TITLE = 837; // fade_overlay, the chapter title's own black layer
const OVERLAY = (161 << 16) | 1;
const LAST_WORD = { first: "Then may your death come quick, human. Good luck.", again: "Very well. Good luck." };

const LANDING = { first: 16, again: 3 };
/** The black lifts two ticks after the landing; live refuses a click on that tick and takes one on the next (1751, 12452 and 12453). */
const LIGHT = { first: 18, again: 5 };
const BESIDE_GUARDIAN = "3610,9473"; // where a player who left the Scar by logging out comes back
const MINIMAP = 6719; // minimap_state (2: hidden)
const GUARDIAN_ACCEPTED = "desert-treasure-ii:scar-guardian-accepted";

/** The changes of a value over the ticks: [[0, first], [tick, next], ...]. */
const runs = (values) => values.reduce((list, value, tick) => { if (tick === 0 || value !== values[tick - 1]) list.push([tick, value]); return list; }, []);

/**
 * Talks the Guardian into the ride and runs it for 30 ticks from the fade (tick 0). `midway` maps a tick to the action that
 * comes before it; whatever the Guardian says is clicked through, "Yes." included. `meet` brings somebody along first, and
 * `before` runs on each tick of the talk.
 */
async function ride(t, kind, midway = {}, { meet, before, ...setup } = {}) {
  const s = await scenario(t, { at: [AT[0] + 1, AT[1]], quests: { "Desert Treasure II": 7 }, ...setup });
  if (kind === "again") s.player.setAttribute(GUARDIAN_ACCEPTED, true);
  const { read, write } = s.sdk.client;
  read.getNearbyNpcs(); // the client watches what comes into view from its first look on
  const npc = PluginManager.spawnNpc({ id: GUARDIAN, x: AT[0], y: AT[1], z: 0, wanderRadius: 0 });
  t.after(() => PluginManager.removeNpc(npc));
  await s.ticks(2);
  const other = await meet?.(t, s);
  const sender = s.player.getPacketSender(), titles = [];
  let now = 0;
  const overlay = () => sender.getSubInterfaceAt(OVERLAY)?.groupId;
  // What the client draws. The title's interface has a black layer behind its text (1) and one before it (13), both there as it
  // opens; script 7057 shows (0) or clears (255) one, 7059 wipes the text. The plain black fades by 948 as it opens.
  const drawn = { behind: true, before: true, text: false, plain: true };
  const layer = { [(TITLE << 16) | 1]: "behind", [(TITLE << 16) | 13]: "before" };
  const sendString = sender.sendString.bind(sender), sendClientScript = sender.sendClientScript.bind(sender), mount = sender.mountSubInterface.bind(sender);
  t.mock.method(sender, "sendString", (text, ...rest) => { if (text === "The Scar") { titles.push(now); drawn.text = true; } return sendString(text, ...rest); });
  t.mock.method(sender, "sendClientScript", (id, ...args) => {
    if (id === 7057 && layer[args[5]]) drawn[layer[args[5]]] = args[3] === 0;
    if (id === 7059) drawn.text = false;
    return sendClientScript(id, ...args);
  });
  t.mock.method(sender, "mountSubInterface", (...args) => {
    if (args[1] === TITLE) Object.assign(drawn, { behind: true, before: true, text: false });
    if (args[1] === BLACK) drawn.plain = args[3].postScripts[0].args[3] === 0;
    return mount(...args);
  });
  const black = () => (overlay() === TITLE ? drawn.behind || drawn.before : overlay() === BLACK && drawn.plain);
  const said = [];
  const answer = () => {
    const dialog = read.getDialog();
    if (!dialog) return;
    if (dialog.text) said.push(dialog.text);
    if (dialog.kind === "options") write.clickDialog(dialog.options.indexOf("Yes."));
    else write.continueDialog();
  };
  write.interactNpc(npc.getIndex(), "Talk-to");
  for (let tick = 0; tick < 60 && !overlay(); tick++) {
    before?.({ ...s, other }, tick);
    await s.ticks(1);
    answer();
  }
  assert.equal(said.at(-1), LAST_WORD[kind]);
  said.length = 0;
  const seen = { screen: [], black: [], title: [], minimap: [], inScar: [], held: [], at: [] };
  const look = () => {
    seen.screen.push(overlay());
    seen.black.push(black());
    seen.title.push(overlay() === TITLE && drawn.text && !drawn.before);
    seen.minimap.push(read.getVarbit(MINIMAP));
    seen.inScar.push(s.player.getPrivateArea() !== null);
    seen.held.push(!s.player.getMovementQueue().getMobility().canMove());
    seen.at.push(`${s.player.getLocation().getX()},${s.player.getLocation().getY()}`);
  };
  look();
  const r = { ...s, npc, other, said, ...seen, overlay };
  for (now = 1; now <= 30; now++) {
    await midway[now]?.(r);
    await s.ticks(1);
    if (!s.player.isRegistered()) break;
    look();
    answer();
  }
  return Object.assign(r, { landed: seen.inScar.indexOf(true), titles: [...new Set(titles)] });
}

/** The black and the hidden minimap end on `tick`, each once, and the hold on `free`: a tick later for a player who stays. */
function givenBack(r, tick, what, free = tick) {
  assert.deepEqual(runs(r.black), [[0, true], [tick, false]], `${what}: the black lifts once, on tick ${tick}`);
  assert.equal(r.title.indexOf(true, tick), -1, `${what}: no title stays`);
  assert.equal(r.screen.at(-1), undefined, `${what}: nothing is left over the screen`);
  for (const [name, values, off, on, until] of [["minimap", r.minimap, 0, 2, tick], ["held", r.held, false, true, free]]) {
    assert.deepEqual(runs(values), until === 1 ? [[0, off]] : [[0, off], [1, on], [until, off]], `${what}: ${name}`);
  }
}
const elsewhere = ({ player, core }) => player.moveTo(new core.Location(3213, 3424, 0));
/** The player has their feet back: a click on one of the tiles around them takes them there. */
async function walks({ player, sdk, ticks }) {
  const from = player.getLocation().clone();
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    sdk.client.write.walk(from.getX() + dx, from.getY() + dy);
    await ticks(2);
    const at = player.getLocation();
    if (at.getX() === from.getX() + dx && at.getY() === from.getY() + dy) return;
  }
  assert.fail(`they don't walk again from ${from}`);
}

test("the first ride stays black from the fade to two ticks after the landing, with the title five ticks in", async (t) => {
  const r = await ride(t, "first");
  assert.equal(r.landed, 16);
  assert.deepEqual(runs(r.screen), [[0, BLACK], [3, TITLE], [20, undefined]]);
  assert.deepEqual([r.titles, runs(r.title)], [[5], [[0, false], [5, true], [13, false]]]);
  givenBack(r, LIGHT.first, "the first ride", LIGHT.first + 1);
  await walks(r);
});

test("the way back in opens two ticks after the landing too, without the title", async (t) => {
  const r = await ride(t, "again");
  assert.equal(r.landed, 3);
  assert.ok(r.screen.slice(0, 5).every((group) => group === BLACK), JSON.stringify(runs(r.screen)));
  assert.deepEqual(r.titles, []);
  givenBack(r, LIGHT.again, "the way back in", LIGHT.again + 1);
  await walks(r);
});

for (const kind of ["first", "again"]) {
  test(`a player taken elsewhere on any tick of the ride sees no more of it, ${kind === "first" ? "the first time" : "on the way back in"}`, async (t) => {
    for (let tick = 1; tick <= LIGHT[kind] + 1; tick++) {
      const what = `taken on tick ${tick}`, r = await ride(t, kind, { [tick]: elsewhere });
      assert.equal(r.landed, tick > LANDING[kind] ? LANDING[kind] : -1, `${what}: the rift takes nobody who has left`);
      assert.deepEqual(r.titles, kind === "first" && tick > 5 ? [5] : [], what);
      givenBack(r, Math.min(tick, LIGHT[kind]), what, tick);
      assert.equal(runs(r.screen).filter(([, group]) => group === undefined).length, 1, `${what}: it doesn't turn black again`);
      assert.deepEqual([r.player.getLocation().getX(), r.player.getLocation().getY()], [3213, 3424], what);
      await walks(r);
    }
  });
}

test("a ride whose player's tasks are cancelled on any tick of it goes on, ends as ever and leaves nothing over the screen", async (t) => {
  const cancel = ({ core, player }) => core.TaskManager.cancelTasks(player);
  for (const kind of ["first", "again"]) {
    for (let tick = 1; tick < LANDING[kind] + 5; tick++) {
      const what = `${kind}, cancelled before tick ${tick}`, r = await ride(t, kind, { [tick]: cancel });
      assert.deepEqual([r.landed, r.titles], [LANDING[kind], kind === "first" ? [5] : []], what);
      givenBack(r, LIGHT[kind], what, LIGHT[kind] + 1);
    }
    for (let tick = 1; tick <= LIGHT[kind]; tick++) {
      const what = `${kind}, taken elsewhere on tick ${tick} and cancelled after it`;
      givenBack(await ride(t, kind, { [tick]: elsewhere, [tick + 1]: cancel }), tick, what);
    }
  }
});

test("nothing the player clicks on the ride starts another, moves them or closes it", async (t) => {
  const click = (action) => (r) => action(r.sdk.client.write, r);
  const guardian = (option) => click((write, r) => write.interactNpc(r.npc.getIndex(), option));
  const clicks = {
    talk: guardian("Talk-to"),
    walk: click((write) => write.walk(AT[0] + 4, AT[1])),
    tablet: click((write) => write.useItem(0, "Break")),
  };
  for (const [kind, also] of [["first", {}], ["again", { travel: guardian("Travel") }]]) {
    for (const [name, action] of Object.entries({ ...clicks, ...also })) {
      const beside = !["walk", "tablet"].includes(name); // the Guardian stays behind
      for (const tick of [1, 2, LANDING[kind], ...(beside ? [] : [LIGHT[kind]])]) {
        const what = `${kind}, ${name} on tick ${tick}`;
        const r = await ride(t, kind, { [tick]: action }, { inventory: ["Varrock teleport"] });
        assert.deepEqual(r.said, [], `${what}: the Guardian says nothing more`);
        assert.equal(r.landed, LANDING[kind], what);
        assert.deepEqual([...new Set(r.at)], [r.at[0], r.at[r.landed]], `${what}: they stay on their tile until the landing, and on that of the landing`);
        givenBack(r, LIGHT[kind], what, LIGHT[kind] + 1);
        assert.equal(r.sdk.client.read.countInventoryItems(/^Varrock teleport$/), 1, `${what}: the tablet is whole`);
      }
    }
  }
});

test("a click on the light's own tick leads nowhere, and one on the next is a step", async (t) => {
  for (const [kind, light] of Object.entries(LIGHT)) {
    const step = async (tick, [dx, dy]) => {
      let to;
      const r = await ride(t, kind, { [tick]: ({ player, sdk }) => {
        const at = player.getLocation();
        to = `${at.getX() + dx},${at.getY() + dy}`;
        sdk.client.write.walk(at.getX() + dx, at.getY() + dy);
      } });
      return r.at.indexOf(to);
    };
    let taken = null;
    for (const side of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (!taken && await step(light + 1, side) === light + 1) taken = side;
    assert.ok(taken, `${kind}: a click on the tick after the light is a step on that tick`);
    assert.equal(await step(light, taken), -1, `${kind}: the same click a tick earlier`);
  }
});

/** Somebody beside the rider, who has the rider's request to trade. */
async function askedToTrade(t, { player, sdk, ticks }) {
  const at = player.getLocation(), other = await scenario(t, { at: [at.getX(), at.getY() + 1], inventory: ["Bones"] });
  other.sdk.client.read.getPlayer();
  await ticks(2); // the two see each other
  sdk.client.write.tradeRequest(other.player.getIndex());
  await ticks(3);
  assert.ok(requestFrom(other, player), "they have been asked");
  return other;
}
const requestFrom = ({ sdk }, player) => sdk.client.read.getChat({ types: ["request"] })
  .some(({ text, from }) => /wishes to trade with you/.test(text) && from === player.getDisplayName());
/** The other player clicks the request, which is their own click on "Trade with". */
const answerTrade = ({ other, player }) => other.sdk.client.write.tradeRequest(player.getIndex());
const trading = ({ sdk }) => sdk.client.read.getTradeState().isOpen;
const escape = ({ sdk }) => sdk.client.write.closeModal();
const held = ({ sdk }, name) => sdk.client.read.countInventoryItems(new RegExp(`^${name}$`));
/** A ride's setup: a trade opens during the talk, and both have offered something before it is over (`seen.offers`). */
const openTrade = (seen) => ({
  inventory: ["Logs"], meet: askedToTrade,
  before(s, tick) {
    if (tick === 1) answerTrade(s);
    if (tick === 3) for (const { sdk } of [s, s.other]) sdk.client.write.offerItem(0);
    if (tick === 5) seen.offers = [s, s.other].filter(({ sdk }) => sdk.client.read.getTradeState().theirOffer.length === 1).length;
  },
});

test("a trade asked for before the ride and answered on it opens for neither, and the player walks in the Scar", async (t) => {
  for (const kind of ["first", "again"]) {
    for (let tick = 1; tick < LANDING[kind]; tick++) {
      const what = `${kind}, answered on tick ${tick}`;
      const r = await ride(t, kind, { [tick]: answerTrade, [tick + 2]: escape }, { meet: askedToTrade });
      assert.ok(requestFrom(r, r.other.player), `${what}: it is a new request`);
      assert.deepEqual([trading(r), trading(r.other)], [false, false], what);
      givenBack(r, LIGHT[kind], what, LIGHT[kind] + 1);
      await walks(r);
    }
  }
});

test("a trade open during the talk has ended as the ride starts, each offer back with its owner", async (t) => {
  const seen = {}, r = await ride(t, "first", { 4: escape }, openTrade(seen));
  assert.equal(seen.offers, 2, "both have offered");
  assert.deepEqual([trading(r), trading(r.other)], [false, false]);
  assert.deepEqual([held(r, "Logs"), held(r.other, "Bones")], [1, 1]);
  givenBack(r, LIGHT.first, "after the trade", LIGHT.first + 1);
  await walks(r);
  await walks(r.other);
});

test("a player who dies on the ride is let go at once, and walks after the respawn", async (t) => {
  for (const tick of [2, 9, 17]) {
    const r = await ride(t, "first", { [tick]: ({ player, core }) => player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(200, core.HitMask.RED)]) });
    assert.equal(r.landed, tick > 16 ? 16 : -1, "the rift takes nobody who has died");
    const lifted = r.black.indexOf(false);
    assert.deepEqual([runs(r.black).length, r.title.indexOf(true, lifted)], [2, -1]);
    assert.ok(lifted - tick <= 2, `the black lifts on tick ${lifted}, dead on ${tick}`);
    assert.equal(r.screen.at(-1), undefined);
    assert.equal(r.minimap.at(-1), 0);
    assert.deepEqual(r.minimap.slice(lifted).filter(Boolean), [], "the minimap stays");
    await r.ticks(10);
    assert.ok(r.player.getHitpoints() > 0 && r.player.getLocation().getY() < 4000, "they are at their respawn");
    await walks(r);
  }
});

/** The player's save, and the player it makes at their next login. */
function save(player) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence(), saved = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  return async (t) => {
    const back = await scenario(t, { at: [AT[0] + 1, AT[1]] });
    codec.hydratePlayerSave(JSON.parse(saved, codec.reviver.bind(codec))).applyToPlayer(back.player);
    PluginManager.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
    await back.ticks(20);
    return back;
  };
}
/** The ride is over for them: an open screen, their minimap, and feet that take them somewhere. */
async function rideIsOver(back, at, what) {
  assert.equal(`${back.player.getLocation().getX()},${back.player.getLocation().getY()}`, at, what);
  assert.equal(back.sdk.client.read.getVarbit(MINIMAP), 0, what);
  assert.equal(back.player.getPacketSender().getSubInterfaceAt(OVERLAY), undefined, what);
  await walks(back);
}
const wentIn = ({ player }) => player.getAttribute(GUARDIAN_ACCEPTED) === true;

const LEAVES = {
  "logs out": ({ player }) => player.requestLogout(),
  // As the server treats a closed connection (NetworkBuilder's cleanup): the player leaves the world.
  "loses the connection": ({ player, core }) => { player.setDisconnectSource("socket_close"); core.World.getRemovePlayerQueue().push(player); },
};
for (const [how, leave] of Object.entries(LEAVES)) {
  test(`a player who ${how} on the ride comes back where they were, with their minimap`, async (t) => {
    const r = await ride(t, "first", { 9: leave });
    assert.equal(r.player.isRegistered(), false);
    assert.equal(r.landed, -1, "the rift takes nobody who has left");
    const back = await save(r.player)(t);
    await rideIsOver(back, r.at[0]);
    assert.equal(wentIn(back), false);
  });
}

test("a server that stops on any tick of the ride saves a player who walks at their next login, and what they had offered", async (t) => {
  for (const kind of ["first", "again"]) {
    for (let tick = 1; tick <= LIGHT[kind] + 1; tick++) {
      const what = `${kind}, stopped before tick ${tick}`;
      const seen = {};
      let login;
      const stop = (r) => {
        // Server.gracefulShutdown: the plugins' own stop, then the saves; nobody is logged out first.
        PluginManager.emitServerShutdown({ timestamp: Date.now() });
        login = save(r.player);
        LEAVES["loses the connection"](r); // the world of this player ends here
      };
      const r = await ride(t, kind, { [tick]: stop }, kind === "first" ? openTrade(seen) : {});
      assert.equal(r.player.isRegistered(), false, what);
      const back = await login(t);
      const landed = tick > LANDING[kind];
      await rideIsOver(back, landed ? BESIDE_GUARDIAN : r.at[0], what);
      assert.equal(wentIn(back), landed || kind === "again", what);
      if (kind === "first") assert.deepEqual([seen.offers, held(back, "Logs")], [2, 1], what);
    }
  }
});
