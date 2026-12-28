// Run after `yarn build`: node --test tests/quest-crossings.test.cjs
// The quests' crossings follow the ferries' answer: a no, then a yes, with the player's tile, items and quest stage.
// Real plugins, players and clicks; a stand-in gives the answer for one route's landing.
const assert = require("node:assert/strict");
const { test, before, after, beforeEach } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");
const Voyages = require("../plugins/world/ferries/Voyages.Ferries");

const ANSWER = "Not today.";
let closed = null;

before(async () => {
  await h.setup([[2720, 3304], [2784, 3276], [2800, 3320], [2655, 2964], [2753, 3081], [3054, 3245], [1825, 3691]], { definitions: true });
  h.PM.createApi("QuestCrossingsStandIn").onCanTeleport((event) => {
    const to = closed && Common.route(closed).to;
    if (!to || event.destination?.getX?.() !== to[0] || event.destination?.getY?.() !== to[1]) return;
    event.player.sendMessage(ANSWER);
    event.allow = false;
  });
});
after(() => h.teardown());
beforeEach(() => { closed = null; });

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const heard = (f, line) => f.messages.filter(({ text }) => text === line).length;
const carried = (f) => f.player.getInventory().getValidItems().map((item) => `${item.getId()}x${item.getAmount()}`);

function visit(t, key, stage, [npcId, npcAt, at], { items = [], attributes = {} } = {}) {
  h.key = key;
  const f = h.actor(t, { stage, at, done: [], items, attributes });
  f.npc = h.spawn(f, npcId, npcAt);
  h.ticks(f, 1);
  f.messages.length = 0;
  return f;
}

/** Goes through the talk, answering its menus with whichever of `picks` they offer. */
async function talkThrough(f, picks) {
  await h.talk(f, f.npc);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) return;
    if (line.who !== "menu") { await h.continueLine(f); continue; }
    const pick = picks.find((option) => line.text.split("|").includes(option));
    assert.ok(pick, `one of ${JSON.stringify(picks)} in ${line.text}`);
    await h.choose(f, pick);
  }
}

async function option(f, label) {
  const actions = f.npc.getCurrentDefinition(f.player).getActions();
  await h.dispatch(f, { type: "npc_option", index: f.npc.getIndex(), clickType: actions.indexOf(label) + 1 });
}

/** The crossing answered no, then yes; `landed` is the stage after it, `kept` the items and `says` its own line. */
async function noThenYes(f, route, go, { landed = h.stage(f), kept = carried(f), says } = {}) {
  const from = place(f), stage = h.stage(f), items = carried(f), { to } = Common.route(route);
  closed = route;
  await go();
  h.ticks(f, 16);
  assert.deepEqual(place(f), from, route);
  assert.equal(h.stage(f), stage, `${route}: the stage`);
  assert.deepEqual(carried(f), items, `${route}: the items`);
  assert.equal(heard(f, ANSWER), 1, `${route}: told once`);
  if (says) assert.equal(heard(f, says), 0, `${route}: its line is the trip's`);
  assert.equal(Common.travelling(f.player), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to walk");
  assert.equal(h.shown(f), null, "the talk is over");
  closed = null;
  await go();
  for (let i = 0; i < 30 && String(place(f)) !== String(to); i++) h.tick(f);
  assert.deepEqual(place(f), to, `${route}: the landing`);
  h.ticks(f, 6);
  assert.equal(h.stage(f), landed);
  assert.deepEqual(carried(f), kept, `${route}: the fare`);
  if (says) assert.equal(heard(f, says), 1);
}

test("Sea Slug: each of Holgart's crossings, by his Travel option", async (t) => {
  for (const [stage, npc, route, landed] of [
    [3, [5071, [2720, 3306, 0], [2720, 3305, 0]], "sea-slug-platform"],
    [4, [5070, [2783, 3276, 0], [2784, 3276, 0]], "sea-slug-island", 5],
    [5, [5069, [2799, 3320, 0], [2800, 3320, 0]], "sea-slug-island-return"],
    [6, [5070, [2783, 3276, 0], [2784, 3276, 0]], "sea-slug-witchaven"],
  ]) {
    const f = visit(t, "sea_slug", stage, npc);
    await noThenYes(f, route, () => option(f, "Travel"), { landed: landed ?? stage });
    assert.equal(f.messages.some(({ text }) => /Nothing interesting/.test(text)), false);
  }
});

test("Sea Slug: Holgart's crossing to the island, asked for", async (t) => {
  const f = visit(t, "sea_slug", 4, [5070, [2783, 3276, 0], [2784, 3276, 0]]);
  await noThenYes(f, "sea-slug-island", () => talkThrough(f, []), { landed: 5 });
});

test("Recipe for Disaster: the ogre boat, both ways, with its fare and the first ride back", async (t) => {
  const { COOKED_CHOMPY, SNAKE_WEED } = h.core.ItemIdentifiers;
  // The boat is an NPC of 5x5: the player stands beside it, not on one of its tiles.
  const FELDIP = [6260, [2655, 2964, 0], [2659, 2963, 0]], KARAMJA = [6261, [2753, 3081, 0], [2752, 3081, 0]];
  const OUT = "Yes please, I'll get a lift to Karamja with you.", BACK = "Yes please, I'll get a lift back with you.";
  const skrach = (rideTaken) => ({ "recipe-for-disaster:skrach-progress": 100, "recipe-for-disaster:skrach-state": rideTaken ? 512 : 0 });
  for (const [dock, route, pick, item, rideTaken, kept, says] of [
    [FELDIP, "ogre-boat-karamja", OUT, COOKED_CHOMPY, true, 1],
    [KARAMJA, "ogre-boat-feldip", BACK, SNAKE_WEED, true, 1, "You hand over two herbs and accept a ride from Fycie and Bugs on the makeshift boat."],
    [KARAMJA, "ogre-boat-feldip", BACK, SNAKE_WEED, false, 3, "You accept a free ride from Fycie and Bugs on the makeshift boat."],
  ]) {
    const f = visit(t, "recipe_for_disaster", 5, dock, { items: [item, item, item], attributes: skrach(rideTaken) });
    await noThenYes(f, route, () => talkThrough(f, [pick]), { kept: Array(kept).fill(`${item}x1`), says });
  }
});

test("Recipe for Disaster: the first ride back counts when a logout or a server stop lands the player too", async (t) => {
  const FREE = "You accept a free ride from Fycie and Bugs on the makeshift boat.";
  const BOAT = [6261, [2753, 3081, 0], [2752, 3081, 0]];
  for (const [ending, end, counted] of [
    ["landed", (f) => h.ticks(f, 14), true],
    ["logout", (f) => f.player.onLogout(), true],
    ["disconnect", (f) => h.core.World.removeNow(f.player), true],
    ["logout hooks alone", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }), true],
    ["server stop", () => Voyages.landEveryone(), true],
    ["death", (f) => h.PM.emitCustomEvent("player:death-began", { player: f.player }), false],
  ]) {
    const f = visit(t, "recipe_for_disaster", 5, BOAT, { attributes: { "recipe-for-disaster:skrach-progress": 100, "recipe-for-disaster:skrach-state": 0 } });
    await talkThrough(f, ["Yes please, I'll get a lift back with you."]);
    assert.equal(heard(f, FREE), 1, ending);
    assert.equal(Common.travelling(f.player), true, ending);
    h.ticks(f, 3);
    end(f);
    assert.equal(Common.travelling(f.player), false, ending);
    if (counted) assert.deepEqual(place(f), Common.route("ogre-boat-feldip").to, ending);
    assert.equal((f.player.getAttribute("recipe-for-disaster:skrach-state") & 512) !== 0, counted, `${ending}: counted`);
    assert.equal(f.player.getPacketSender().getVarbit(6719), 0, `${ending}: the minimap`);
  }
});

test("The Slug Menace: Jeb rows a finished player off the Fishing Platform, however the quest was completed", async (t) => {
  for (const by of ["complete", "login"]) {
    const f = visit(t, "the_slug_menace", 0, [6241, [2783, 3276, 0], [2784, 3276, 0]]);
    if (by === "complete") h.quest().complete(f.player, { experience: false, scroll: false, announce: false, autoCompleted: true });
    else {
      h.quest().setStage(f.player, h.quest().completionValue);
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    }
    h.ticks(f, 2);
    assert.equal(f.npc.getCurrentDefinition(f.player).getName(), "Jeb", by);
    await noThenYes(f, "sea-slug-witchaven", () => talkThrough(f, ["Okay, let's go back."]));
  }
});

test("Client of Kourend: Veos's first trip is his ship's, and counts as the visit", async (t) => {
  const f = visit(t, "client_of_kourend", 0, [8484, [3054, 3245, 0], [3054, 3246, 0]]);
  const visited = () => f.player.getAttribute("kourend:visited") === true;
  await noThenYes(f, "kourend-piscarilius", async () => {
    assert.equal(visited(), false);
    await talkThrough(f, ["That's great, can you take me there please?"]);
  });
  assert.equal(visited(), true);
});
