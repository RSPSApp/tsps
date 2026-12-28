// Inspect object boxes, from rsprox.net index recordings (rev 235): stormy key 856/3461/3457,
// fetid key 908, serrated key 936, barrel stand 3457/3461, bottled storm 937, captured wind mote and
// Gurtob's fabric roll 908, Gwyna's fabric roll and Heart of Ithell 936, Ralph's fabric roll 3461;
// rev 226: the unscented vyre noble top, legs and shoes 1637; rev 229: Vorkath's head 2628; rev 235:
// the inert sailors' amulet 3837; rev 228: the black tourmaline core 2225. A real Player and cache.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const ItemInspects = require("../plugins/items/ItemInspects.plugin");

const actions = new Map();
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const api = PluginManager.createApi("ItemInspectsTest");
  ItemInspects.register(new Proxy(api, {
    get: (target, name) => name === "onItemAction"
      ? (item, options) => { actions.set(item, options); return target.onItemAction(item, options); }
      : target[name],
  }));
});

const obj = (gameval) => core.CacheDefinitions.getObjId(gameval);

function fixture() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const sent = { strings: [], items: [], messages: [], chatbox: [] };
  const sender = player.getPacketSender();
  const wrap = (name, fn) => { const real = sender[name].bind(sender); sender[name] = (...args) => { fn(...args); return real(...args); }; };
  wrap("sendString", (text, uid) => sent.strings.push([uid, text]));
  wrap("sendItemOnInterfaces", (uid, item, zoom) => sent.items.push([uid, item, zoom]));
  wrap("sendTypedMessage", (_type, text) => sent.messages.push(text));
  wrap("sendChatboxInterface", (group) => sent.chatbox.push(group));
  return { player, sent };
}

// The object box text as live sent it (if_settext objectbox:text), and the chat line.
const CAPTURED = {
  stormy_key: "As you inspect the key, a tingling sensation shoots up<br>your arm. You feel charged and ready to explore for<br>the lock it opens.",
  fetid_key: "As you inspect the key, an acrid aroma fills the air.<br>Hopefully it won't take too long to find what it opens.",
  serrated_key: "As you inspect the key you almost cut yourself on its<br>sharp edges. Whoever created it clearly didn't intend<br>for it to be used easily.",
  barrel_stand: "A collection of oak and steel of exquisite craftsmanship,<br>built to withstand the harsh conditions at sea. It can be<br>used to build a barrel stand on a boat.",
  bottled_storm: "The container shakes violently, thrumming with magical<br>energy. You reckon it might be useful for shipbuilding.",
  captured_wind_mote: "The jar thrums as the mote feverently tries to escape<br>its container, almost slipping from your hand as you<br>inspect it. It can be used to make a wind catcher on a<br>boat.",
  gurtobs_fabric_roll: "A fabulous roll of fabric awarded to those who have<br>achieved the marlin rank at the Jubbly Jive Barracuda<br>Trial. This would make a fine flag to showcase on a<br>boat.",
  gwynas_fabric_roll: "An elegant roll of fabric awarded to those who have<br>achieved the marlin rank at the Gwenith Glide<br>Barracuda trial. This would make a fine flag to<br>showcase on a boat.",
  ralphs_fabric_roll: "An intricate roll of fabric awarded to those who have<br>achieved the marlin rank at the Tempor Tantrum<br>Barracuda Trial. This would make a fine flag to<br>showcase on a boat.",
  heart_of_ithell: "The crystal crackles periodically at a rhythmic rate,<br>reminscent of a slow heartbeat. It can be used to make<br>a crystal extractor on a boat.",
  vyrelord_torso_unf: "The top of a vyre noble disguise. It needs to be<br>scented with vampyre blood before it can be used.",
  vyrelord_legs_unf: "The legs of a vyre noble disguise. They need to be<br>scented with vampyre blood before they can be used.",
  vyrelord_shoes_unf: "The shoes of a vyre noble disguise. They need to be<br>scented with vampyre blood before they can be used.",
  vorkath_head: "Perhaps Ava would like to see this?",
  sailors_amulet_empty: "The amulet is inert. A tiny inscription on its rim reads:<br>'Invoke the Law of the Sea.'",
  tourmaline_core: "Fallen from the centre of a Grotesque Guardian. This<br>could be attached to a pair of Bandos boots...",
};

test("each item's cache name is hooked with Inspect", () => {
  for (const gameval of Object.keys(CAPTURED)) {
    const name = core.ItemDefinition.forId(obj(gameval)).getName();
    assert.ok(actions.get(name)?.Inspect, `${gameval} (${name}) has no Inspect hook`);
  }
});

test("Inspect opens the object box with the item at zoom 400 and live's wrapped line, and the chat line", () => {
  for (const [gameval, text] of Object.entries(CAPTURED)) {
    const { player, sent } = fixture();
    const name = core.ItemDefinition.forId(obj(gameval)).getName();
    actions.get(name).Inspect({ player, itemId: obj(gameval), slot: 0 });
    assert.deepEqual(sent.chatbox, [193], gameval);
    assert.deepEqual(sent.items, [[(193 << 16) | 1, obj(gameval), 400]], gameval);
    assert.deepEqual(sent.strings, [[(193 << 16) | 2, text]], gameval);
    assert.deepEqual(sent.messages, [text.replace(/<br>/g, " ")], gameval);
  }
});

test("Inspect changes nothing in the inventory", () => {
  const { player } = fixture();
  player.getInventory().setItem(3, new core.Item(obj("stormy_key"), 1));
  actions.get("Stormy key").Inspect({ player, itemId: obj("stormy_key"), slot: 3 });
  assert.equal(player.getInventory().getItems()[3]?.getId(), obj("stormy_key"));
  assert.equal(player.getInventory().getAmount(obj("stormy_key")), 1);
});

// Read (#783): the Trouver parchment's packets are rsprox 3177 (rev 232) tick 139's; the notes' words, picture and colours are the Wiki's.
const NOTE = (item) => `The Bank of RuneScape promises to pay the bearer, on demand, one ${item}, provided the bearer is eligible to receive one. Use this Note on a bank booth to exchange it.`;
const READS = {
  24587: { colour: "00007f", picture: 12791, text: NOTE("Rune Pouch") },
  24187: { picture: 24187, text: "This is a powerful scroll. Perdu, the dwarf, can use it to help lock certain items to their owners, so that the items aren't destroyed on death in deep Wilderness." },
};

test("Read on the Trouver parchment sends the recorded box and chat line", () => {
  const { player, sent } = fixture();
  actions.get("Trouver parchment").Read({ player, itemId: 24187, slot: 7 });
  assert.deepEqual(sent.chatbox, [193]);
  assert.deepEqual(sent.items, [[(193 << 16) | 1, 24187, 400]]);
  assert.deepEqual(sent.strings, [[(193 << 16) | 2, "This is a powerful scroll. Perdu, the dwarf, can use it<br>to help lock certain items to their owners, so that the<br>items aren't destroyed on death in deep Wilderness."]]);
  assert.deepEqual(sent.messages, ["This is a powerful scroll. Perdu, the dwarf, can use it to help lock certain items to their owners, so that the items aren't destroyed on death in deep Wilderness."]);
});

test("Read on the looting bag note is the Wiki's coloured chat message, with no box", () => {
  const { player, sent } = fixture(), lines = [];
  player.sendMessage = (text) => lines.push(text);
  player.getInventory().setItem(3, new core.Item(24585, 2));
  actions.get("Looting bag note").Read({ player, itemId: 24585, slot: 3 });
  assert.deepEqual(lines, [`<col=b19cd9>${NOTE("Looting Bag")}</col>`]);
  assert.deepEqual([sent.chatbox, sent.items, sent.strings], [[], [], []]);
  assert.equal(player.getInventory().getAmount(24585), 2);
});

test("Read opens the object box with the item's words, picture and colour, and changes nothing", () => {
  for (const [id, { picture, text, colour }] of Object.entries(READS)) {
    const itemId = Number(id), { player, sent } = fixture();
    assert.ok(core.CacheDefinitions.getItem(itemId).inventoryActions.includes("Read"), `${id}: the cache offers Read`);
    player.getInventory().setItem(3, new core.Item(itemId, 1));
    actions.get(core.ItemDefinition.forId(itemId).getName()).Read({ player, itemId, slot: 3 });
    assert.deepEqual(sent.chatbox, [193], id);
    assert.deepEqual(sent.items, [[(193 << 16) | 1, picture, 400]], id);
    assert.equal(sent.strings.length, 1, id);
    const lines = sent.strings[0][1].split("<br>");
    assert.ok(lines.length <= 4, `${id}: fits the box`);
    // The client drops a colour at a line break, so each line opens it again; only the last closes it.
    if (colour) lines.forEach((line, i) => assert.match(line, new RegExp(`^<col=${colour}>[^<]+${i === lines.length - 1 ? "</col>" : ""}$`), id));
    assert.equal(lines.join(" ").replace(/<\/?col[^>]*>/g, ""), text, id);
    assert.equal(sent.messages.length, 1, id);
    assert.equal(player.getInventory().getItems()[3]?.getId(), itemId);
  }
});
