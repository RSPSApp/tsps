// House portals in every town: the Enter menu, the loading screen, Friend's house and its refusals.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

let core, api, House, Menu, portalId, exitPortalId, ids;
const PORTAL_TILE = [2542, 3097, 0];
const pinRequests = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  api = PluginManager.createApi("HousePortalsTest");
  api.onCustomEvent("bank-pin:guard", (request) => pinRequests.push(request));
  require("../plugins/skills/construction/Core.Construction").init(api);
  House = require("../plugins/skills/construction/House.Construction");
  Menu = require("../plugins/skills/construction/Menu.Construction");
  House.attach(api);
  require("../plugins/modes/ironman/Common.Ironman").init(api);
  require("../plugins/modes/ironman/Setup.Ironman")(api);
  portalId = require("../plugins/skills/construction/Estate.Construction").HOUSE_LOCATIONS.find(({ id }) => id === 6).portal;
  exitPortalId = core.CacheDefinitions.getLocId("poh_exit_portal");
  const defs = core.CacheDefinitions;
  ids = {
    loading: defs.getInterfaceId("poh_loading"),
    overlay: defs.getComponentId("toplevel_osrs_stretch:overlay_atmosphere"),
    minimap: defs.getVarbitId("minimap_state"),
    busy: defs.getVarbitId("busy"),
  };
});

/** A player whose packets are recorded as [method, ...args], per tick. */
function playerFixture(name = "houseowner") {
  const player = new Player(null);
  player.setUsername(name);
  const saved = require("../plugins/skills/construction/Instance.Construction").createDefaultHouseSave();
  saved.location = 6;
  player.setAttribute("construction:house", saved);
  player.sent = [];
  const sender = new Proxy({}, { get: (_target, key) => {
    if (key === "getVarbit" || key === "getVarp") return () => 0;
    return (...args) => { player.sent.push([key, ...args]); return sender; };
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.setEnteredSyntaxAction = (action) => { player.enteredSyntaxAction = action; };
  player.messages = [];
  player.sendMessage = (message) => { player.messages.push(message); };
  player.getRelations = () => ({ canReceivePrivateMessageFrom: () => true });
  return player;
}

function click(player, objectId, clickType, coordinates = PORTAL_TILE) {
  const location = new core.Location(...coordinates);
  const source = new core.Location(coordinates[0], coordinates[1] - 1, coordinates[2]);
  player.moveTo(source);
  const object = new GameObject(objectId, location, 10, 2, null);
  const definition = ObjectDefinition.forPlayer(objectId, player) ?? ObjectDefinition.forId(objectId);
  return PluginManager.emitObjectInteraction({ player, object, definition, objectId, clickType,
    location: { x: location.getX(), y: location.getY(), z: location.getZ() },
    sourceLocation: { x: source.getX(), y: source.getY(), z: source.getZ() }, handled: false });
}

/** Runs one game tick and returns the packets it sent. */
function tick(player) {
  player.sent = [];
  core.TaskManager.process();
  return player.sent;
}

const has = (sent, method, ...args) => sent.some(([key, ...rest]) => key === method
  && args.every((value, index) => rest[index] === value));

function withPlayerByName(found, run) {
  const original = core.World.getPlayerByName;
  core.World.getPlayerByName = (name) => found(name);
  try { return run(); } finally { core.World.getPlayerByName = original; }
}

function withRefusals(run) {
  const refusals = [];
  const original = Menu.refuse;
  Menu.refuse = (player, problem) => { refusals.push(problem); };
  try { run(refusals); } finally { Menu.refuse = original; }
  return refusals;
}

/** The route event a portal click raises first, from where the player stood when clicking. */
function routeFrom(player, objectId, from) {
  const object = new GameObject(objectId, new core.Location(...PORTAL_TILE), 10, 2, null);
  PluginManager.emitObjectRoute({ player, object, objectId, clickType: 2, sourceLocation: { x: from[0], y: from[1], z: from[2] }, destination: null });
}

test("Home after walking to the portal: screen and jingle at once, the house a tick later, closed the tick after", () => {
  const player = playerFixture("walker");
  routeFrom(player, portalId, [2542, 3090, 0]);
  player.sent = [];
  click(player, portalId, 2);
  const click0 = player.sent;
  assert.ok(has(click0, "sendSound", 984));
  assert.ok(has(click0, "sendSubInterface", ids.overlay, ids.loading, 1));
  assert.ok(has(click0, "sendJingle", 20), "Basic wood's loading jingle");
  assert.ok(has(click0, "sendVarbit", ids.busy, 1));
  assert.equal(House.houseFor(player), null);
  tick(player);
  assert.equal(House.houseFor(player)?.owner, player, "inside a tick after the screen");
  const closing = tick(player);
  assert.ok(has(closing, "closeSubInterface", ids.overlay));
  assert.ok(has(closing, "sendVarbit", ids.busy, 0));
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  House.releaseHouse(player, true);
});

test("each house style plays its own loading jingle", () => {
  const expected = { 0: 20, 1: 21, 2: 18, 3: 19, 4: 16, 5: 22, 6: 112, 7: 20, 9: 286, 10: 308, 11: 307, 12: 112 };
  for (const [style, jingle] of Object.entries(expected)) {
    const player = playerFixture("styled" + style);
    player.getAttribute("construction:house").style = Number(style);
    click(player, portalId, 2);
    assert.ok(has(tick(player), "sendJingle", jingle), `style ${style}`);
    tick(player); tick(player);
    House.releaseHouse(player, true);
  }
});

test("Home while standing at the portal shows the loading screen, loads the house two ticks later and closes the screen the tick after", () => {
  const player = playerFixture();
  player.sent = [];
  assert.equal(click(player, portalId, 2), true);
  const click0 = player.sent;
  assert.ok(has(click0, "sendSound", 984));
  assert.ok(has(click0, "sendVarbit", ids.minimap, 2));
  assert.ok(has(click0, "sendCameraReset"));
  assert.ok(has(click0, "sendSubInterface", ids.overlay, ids.loading, 1));
  assert.equal(has(click0, "sendJingle"), false);
  assert.equal(House.houseFor(player), null, "not inside on the click tick");
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, "held still while loading");

  const tick1 = tick(player);
  assert.ok(has(tick1, "sendJingle", 20));
  assert.ok(has(tick1, "sendVarbit", ids.busy, 1));
  assert.equal(House.houseFor(player), null);

  tick(player);
  assert.equal(House.houseFor(player)?.owner, player, "inside two ticks after the click");

  const tick3 = tick(player);
  assert.ok(has(tick3, "closeSubInterface", ids.overlay));
  assert.ok(has(tick3, "sendVarbit", ids.minimap, 0));
  assert.ok(has(tick3, "sendVarbit", ids.busy, 0));
  assert.deepEqual(player.messages, [], "entering sends no chat line");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "free again once the screen closes");
  House.releaseHouse(player, true);
});

test("Enter opens the Select an option menu, whose choices go home, build or visit", () => {
  const player = playerFixture();
  const original = api.sendMultiChatboxPrompt;
  let menu = null;
  api.sendMultiChatboxPrompt = (who, title, ...options) => { menu = { who, title, options }; };
  try {
    assert.equal(click(player, portalId, 1), true);
  } finally {
    api.sendMultiChatboxPrompt = original;
  }
  assert.equal(House.houseFor(player), null, "Enter itself goes nowhere");
  assert.equal(menu.who, player);
  assert.equal(menu.title, "Select an option");
  const labels = menu.options.filter((_, index) => index % 2 === 0);
  assert.deepEqual(labels, ["Go to your house", "Go to your house (building mode)", "Go to a friend's house", "Cancel"]);
  menu.options[5]();
  assert.deepEqual(player.sent.find(([key]) => key === "sendClientScript").slice(1), [109, "Enter name:"]);
  menu.options[3]();
  for (let i = 0; i < 3; i++) tick(player);
  assert.equal(House.houseFor(player)?.buildingMode, true, "the second choice enters in building mode");
  House.releaseHouse(player, true);
});

test("Build mode asks the Bank PIN under the Housing Security System title", () => {
  const player = playerFixture();
  pinRequests.length = 0;
  click(player, portalId, 3);
  assert.equal(pinRequests.at(-1)?.feature, "poh-building-mode");
  const titles = require("../plugins/interface/data/bank-pin.json").guardTitles;
  assert.equal(titles["poh-building-mode"], "Housing Security System");
  for (let i = 0; i < 3; i++) tick(player);
  House.releaseHouse(player, true);
});

test("Friend's house opens the Enter name: dialog", () => {
  const player = playerFixture();
  player.sent = [];
  click(player, portalId, 4);
  assert.deepEqual(player.sent.find(([key]) => key === "sendClientScript").slice(1), [109, "Enter name:"]);
  assert.equal(typeof player.enteredSyntaxAction?.execute, "function");
});

test("an Ironman clicking Friend's house gets the message box and no prompt", () => {
  const player = playerFixture("ironvisitor");
  require("../plugins/modes/ironman/Common.Ironman").setMode(player, "ironman");
  const refusals = withRefusals(() => click(player, portalId, 4));
  assert.deepEqual(refusals, [Menu.messageBox("Ironmen do not visit their friends.<br>Ironmen stand alone.")]);
  assert.equal(player.enteredSyntaxAction, undefined);
});

function hostWithHouse(name = "hosty") {
  const host = playerFixture(name);
  host.getDisplayName = () => "Hosty";
  click(host, portalId, 2);
  for (let i = 0; i < 3; i++) tick(host);
  assert.equal(House.houseFor(host)?.owner, host);
  return host;
}

test("a Group Ironman may visit a group member's house; anyone else's is refused", () => {
  const Common = require("../plugins/modes/ironman/Common.Ironman");
  const mate = hostWithHouse("matehost");
  const stranger = hostWithHouse("strangerhost");
  // Stands in for Grouping: matehost is the visitor's group mate.
  api.onCustomEvent("grouping:same-group", (query) => {
    query.same = query.other === mate;
    query.ironman = query.same;
  });
  const visitor = playerFixture("gimvisitor");
  Common.setMode(visitor, "group");
  click(visitor, portalId, 4);
  assert.equal(typeof visitor.enteredSyntaxAction?.execute, "function", "a Group Ironman gets the name prompt");
  let refusals = withRefusals(() => withPlayerByName(() => mate, () => {
    visitor.enteredSyntaxAction.execute("matehost");
    tick(visitor);
  }));
  assert.deepEqual(refusals, []);
  assert.equal(House.houseFor(visitor), House.houseFor(mate));
  House.releaseHouse(visitor, true);

  click(visitor, portalId, 4);
  refusals = withRefusals(() => withPlayerByName(() => stranger, () => visitor.enteredSyntaxAction.execute("strangerhost")));
  assert.deepEqual(refusals, [Menu.messageBox("Ironmen do not visit their friends.<br>Ironmen stand alone.")]);
  House.releaseHouse(mate, true);
  House.releaseHouse(stranger, true);
});

test("Teleport to House's Group options land at a group mate's house portal and take the player in; building mode refuses", () => {
  const Common = require("../plugins/modes/ironman/Common.Ironman");
  const mate = hostWithHouse("grouphost");
  api.onCustomEvent("grouping:same-group", (query) => {
    query.same = query.other === mate;
    query.ironman = query.same;
  });
  const visitor = (name) => {
    const player = playerFixture(name);
    Common.setMode(player, "group");
    return player;
  };
  const ask = (player) => {
    const request = { player, owner: mate, destination: null, onArrival: null, refused: false };
    api.emitCustomEvent("construction:group-house", request);
    return request;
  };
  const tablet = visitor("tabletvisitor");
  const request = withPlayerByName(() => mate, () => ask(tablet));
  assert.equal(request.refused, false);
  assert.ok(request.destination, "the owner's house portal");
  withPlayerByName(() => mate, () => request.onArrival());
  assert.equal(House.houseFor(tablet), House.houseFor(mate), "in as a guest");

  const caster = visitor("spellvisitor");
  withPlayerByName(() => mate, () => ask(caster));
  withPlayerByName(() => mate, () => api.emitCustomEvent("spell:teleport-arrival", { player: caster, name: "teleport to house", option: "group" }));
  assert.equal(House.houseFor(caster), House.houseFor(mate), "the spell's arrival, option group, does the same");

  const late = visitor("latevisitor");
  House.houseFor(mate).buildingMode = true;
  const refusals = withRefusals(() => withPlayerByName(() => mate, () => assert.equal(ask(late).refused, true)));
  assert.deepEqual(refusals, ["Hosty is in building mode at the moment."]);
  House.houseFor(mate).buildingMode = false;
  House.releaseHouse(caster, true);
  House.releaseHouse(tablet, true);
  House.releaseHouse(mate, true);
});

const PRIVACY = "That player is offline, or has privacy mode enabled.";
const privacySent = (player) => player.sent.filter(([key]) => key === "sendTypedMessage");

test("each failed visit gets its own line: offline or private, building mode, locked", () => {
  const guest = playerFixture("guesty");
  click(guest, portalId, 4);
  guest.sent = [];
  withPlayerByName(() => null, () => guest.enteredSyntaxAction.execute("nobody"));
  assert.deepEqual(privacySent(guest), [["sendTypedMessage", 4, PRIVACY]], "rsprox.net 2567 tick 309, type=engine");

  const host = hostWithHouse();
  const house = House.houseFor(host);
  host.getRelations = () => ({ canReceivePrivateMessageFrom: () => false });
  guest.sent = [];
  withPlayerByName(() => host, () => guest.enteredSyntaxAction.execute("hosty"));
  assert.deepEqual(privacySent(guest), [["sendTypedMessage", 4, PRIVACY]], "private chat off");
  host.getRelations = () => ({ canReceivePrivateMessageFrom: () => true });

  house.buildingMode = true;
  const refusals = withRefusals(() => withPlayerByName(() => host, () => guest.enteredSyntaxAction.execute("hosty")));
  assert.deepEqual(refusals, ["Hosty is in building mode at the moment."]);
  house.buildingMode = false;

  house.save.locked = true;
  const locked = withRefusals(() => withPlayerByName(() => host, () => guest.enteredSyntaxAction.execute("hosty")));
  assert.deepEqual(locked, ["Hosty has locked his house to visitors."]);
  house.save.locked = false;
  assert.equal(House.houseFor(guest), null);
  House.releaseHouse(host, true);
});

test("an online host with private chat on can be visited; private chat off uses the captured refusal", () => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PrivateChatStatus } = require("../dist/game/model/PlayerRelations");
  const host = hostWithHouse("privacyhost");
  host.getRelations = Player.prototype.getRelations;
  const guest = playerFixture("privacyguest");
  click(guest, portalId, 4);

  host.getRelations().setStatus(PrivateChatStatus.ON, false);
  guest.sent = [];
  withPlayerByName(() => host, () => {
    guest.enteredSyntaxAction.execute("privacyhost");
    assert.deepEqual(privacySent(guest), []);
    assert.ok(has(guest.sent, "sendVarbit", ids.minimap, 2), "private chat on starts the house load");
    tick(guest);
  });
  assert.equal(House.houseFor(guest), House.houseFor(host));
  House.releaseHouse(guest, true);

  host.getRelations().setStatus(PrivateChatStatus.OFF, false);
  click(guest, portalId, 4);
  guest.sent = [];
  withPlayerByName(() => host, () => guest.enteredSyntaxAction.execute("privacyhost"));
  assert.deepEqual(privacySent(guest), [["sendTypedMessage", 4, PRIVACY]]);
  assert.equal(House.houseFor(guest), null);
  assert.equal(has(guest.sent, "sendVarbit", ids.minimap, 2), false);
  House.releaseHouse(host, true);
});

test("Friend's house opens for an owner who is logged in but has not entered", () => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PrivateChatStatus } = require("../dist/game/model/PlayerRelations");
  const host = playerFixture("awayhost");
  host.setLongUsername(core.Misc.stringToLongBigInt("awayhost"));
  host.getRelations = Player.prototype.getRelations;
  host.getDisplayName = () => "Awayhost";
  assert.equal(House.houseFor(host), null);
  const guest = playerFixture("awayguest");
  guest.setLongUsername(core.Misc.stringToLongBigInt("awayguest"));
  click(guest, portalId, 4);

  host.getRelations().setStatus(PrivateChatStatus.ON, false);
  guest.sent = [];
  withPlayerByName(() => host, () => {
    guest.enteredSyntaxAction.execute("awayhost");
    assert.deepEqual(privacySent(guest), []);
    assert.ok(has(guest.sent, "sendVarbit", ids.minimap, 2), "rsprox.net 2568 tick 1784 and 2822 tick 435 start the load");
    tick(guest);
  });
  const house = House.houseFor(guest);
  assert.ok(house, "the guest is inside");
  assert.equal(house.owner, host);
  assert.equal(House.houseFor(host), null, "the owner stays where they were");
  tick(guest);
  House.releaseHouse(guest, true);
  House.releaseHouse(host, true);

  host.getRelations().setStatus(PrivateChatStatus.FRIENDS_ONLY, false);
  click(guest, portalId, 4);
  guest.sent = [];
  withPlayerByName(() => host, () => guest.enteredSyntaxAction.execute("awayhost"));
  assert.deepEqual(privacySent(guest), [["sendTypedMessage", 4, PRIVACY]], "friends only, and the guest is not a friend");
  assert.equal(House.houseFor(guest), null);

  host.getRelations().addFriend(guest.getLongUsername());
  click(guest, portalId, 4);
  guest.sent = [];
  withPlayerByName(() => host, () => {
    guest.enteredSyntaxAction.execute("awayhost");
    assert.deepEqual(privacySent(guest), []);
    tick(guest);
  });
  assert.equal(House.houseFor(guest)?.owner, host, "friends only, and the guest is on the list");
  assert.equal(House.houseFor(host), null);
  tick(guest);
  House.releaseHouse(guest, true);
  House.releaseHouse(host, true);
});

test("Friend's house at the wrong portal names the house's town", () => {
  const host = playerFixture("townhost");
  host.getAttribute("construction:house").location = 1;
  const guest = playerFixture("townguest");
  click(guest, portalId, 4);
  const refusals = withRefusals(() => withPlayerByName(() => host, () => guest.enteredSyntaxAction.execute("townhost")));
  assert.deepEqual(refusals, ["Their house is in Rimmington."], "rsprox.net 272 tick 28 and 1579 tick 996");
  assert.equal(House.houseFor(guest), null);
  assert.equal(House.houseFor(host), null);
});

test("a visit plays the loading screen with the host house's jingle, arrives a tick later and sends no welcome line", () => {
  const host = hostWithHouse("hostv");
  House.houseFor(host).save.style = 10; // Civitas
  const guest = playerFixture("guestv");
  click(guest, portalId, 4);
  guest.sent = [];
  let closing;
  withPlayerByName(() => host, () => {
    guest.enteredSyntaxAction.execute("hostv");
    assert.ok(has(guest.sent, "sendSound", 984));
    assert.ok(has(guest.sent, "sendJingle", 308), "the host's style, not the guest's");
    assert.ok(has(guest.sent, "sendVarbit", ids.busy, 1));
    assert.ok(has(guest.sent, "sendSubInterface", ids.overlay, ids.loading, 1));
    assert.equal(House.houseFor(guest), null);
    tick(guest);
    assert.equal(House.houseFor(guest), House.houseFor(host), "inside a tick after the name");
    closing = tick(guest);
  });
  assert.ok(has(closing, "closeSubInterface", ids.overlay));
  assert.deepEqual(guest.messages, []);
  House.releaseHouse(guest, true);
  House.releaseHouse(host, true);
});

test("a house teleport lands inside at once behind the loading screen, closed two ticks later", () => {
  const player = playerFixture("teleporter");
  player.sent = [];
  api.emitCustomEvent("spell:teleport-arrival", { player, name: "teleport to house" });
  assert.equal(House.houseFor(player)?.owner, player);
  assert.ok(has(player.sent, "sendJingle", 20));
  assert.ok(has(player.sent, "sendSubInterface", ids.overlay, ids.loading, 1));
  assert.equal(has(player.sent, "sendSound", 984), false);
  assert.deepEqual(player.messages, []);
  assert.equal(has(tick(player), "closeSubInterface", ids.overlay), false);
  assert.ok(has(tick(player), "closeSubInterface", ids.overlay));
  House.releaseHouse(player, true);
});

test("a move during the loading screen (another teleport) cancels the entry and closes the screen", () => {
  const player = playerFixture("moved");
  click(player, portalId, 2);
  tick(player);
  player.moveTo(new core.Location(3222, 3218, 0));
  const sent = tick(player);
  assert.ok(has(sent, "closeSubInterface", ids.overlay));
  tick(player);
  assert.equal(House.houseFor(player), null, "no house after being moved away");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("loading keeps a movement block another system already held", () => {
  const player = playerFixture("held");
  player.getMovementQueue().setBlockMovement(true);
  click(player, portalId, 2);
  for (let i = 0; i < 3; i++) tick(player);
  assert.equal(House.houseFor(player)?.owner, player);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  House.releaseHouse(player, true);
});

test("the board lists the owner's own house only while it is open to guests", () => {
  const host = hostWithHouse("boardhost");
  const house = House.houseFor(host);
  assert.equal(withPlayerByName(() => host, () => House.canVisitHouse(host, house)), true);
  house.save.locked = true;
  assert.equal(withPlayerByName(() => host, () => House.canVisitHouse(host, house)), false);
  house.save.locked = false;
  house.buildingMode = true;
  assert.equal(withPlayerByName(() => host, () => House.canVisitHouse(host, house)), false);
  house.buildingMode = false;
  House.releaseHouse(host, true);
});

test("leaving by the exit portal plays the portal sound", () => {
  const player = hostWithHouse("leaver");
  player.sent = [];
  const exit = House.houseFor(player).getEntryLocation();
  click(player, exitPortalId, 1, [exit.getX(), exit.getY(), exit.getZ()]);
  assert.equal(House.houseFor(player), null);
  assert.ok(has(player.sent, "sendSound", 984));
});
