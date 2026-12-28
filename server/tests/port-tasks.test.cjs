// Run after `yarn build`: node --test tests/port-tasks.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const hooks = { objects: {}, npcs: {}, items: {}, clicks: [], login: [], custom: {} };
let common;
let board;
let ledger;
let master;

before(async () => {
  await CachePipeline.initialize();
  // Plugin-emitted custom events reach this file's hooks the way they reach a listener on the
  // live server (Cargo.loseCargo -> port-tasks:cargo-lost, below), instead of vanishing into the
  // real dispatcher, which has no plugin registered on it here.
  const core = {
    ...PluginManager.getCoreApi(),
    PluginManager: { emitCustomEvent: (name, payload) => hooks.custom[name]?.(payload) },
    WeaponInterfaceManager: { assign() {} },
  };
  const api = {
    core,
    persistAttribute() {},
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onPlayerLogout() {},
    onPlayerDeath() {},
    onCanEquip() {},
    onCanUnequip() {},
    onCanBankItem() {},
    onObjectInteraction: (name, actions) => { hooks.objects[name] = { ...hooks.objects[name], ...actions }; },
    onNpcInteraction: (name, actions) => { hooks.npcs[name] = actions; },
    onItemAction: (name, actions) => { hooks.items[name] = actions; },
    onInterfaceActionClick: (handler) => hooks.clicks.push(handler),
    onCustomEvent: (name, handler) => { hooks.custom[name] = handler; },
    sendMultiChatboxPrompt: (player, title, ...pairs) => { hooks.prompt = { title, pairs }; },
  };
  require("../plugins/skills/sailing/PortTasks.Sailing").register(api);
  common = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
  board = require("../plugins/skills/sailing/porttasks/Board.PortTasks");
  ledger = require("../plugins/skills/sailing/porttasks/Ledger.PortTasks");
  master = require("../plugins/skills/sailing/porttasks/PortMaster.PortTasks");
});

const PANDEMONIUM_BOARD = { id: 60288, x: 3058, y: 2985 };
const PANDEMONIUM_LEDGER = { x: 3061, y: 2985, z: 0 };
const PORT_SARIM_LEDGER = { x: 3028, y: 3194, z: 0 };
const JEWELLERY_TASK = 20; // Port Sarim jewellery delivery: the Pandemonium to Port Sarim, 78 XP

const nextTick = () => PluginManager.getCoreApi().TaskManager.process();

function createPlayer(level = 99) {
  const attributes = new Map();
  const log = [];
  const equipment = Array.from({ length: 14 }, () => null);
  const inventory = [];
  const { Item } = PluginManager.getCoreApi();
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "sendVarbit" || key === "sendConfig") log.push(`${key} ${args[0]}=${args[1]}`);
      if (key === "sendInterfaceScript") log.push(`script ${args[0]} ${JSON.stringify(args[1])}`);
      if (key === "sendSubInterface") log.push(`open ${args[1]}`);
      if (key === "closeSubInterface") log.push(`close ${args[0]}`);
      return sender;
    },
  });
  const dialogues = [];
  return {
    log, dialogues, inventory, attributes,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    setInterfaceId(id) { this.interfaceId = id; },
    getInterfaceId() { return this.interfaceId; },
    setEnteredAmountAction(action) { this.amountAction = action; },
    sendMessage: (text) => log.push(`message ${text}`),
    performAnimation: (anim) => log.push(`seq ${anim.getId()}`),
    getUpdateFlag: () => ({ flag() {} }),
    getSkillManager: () => ({
      getMaxLevel: () => level,
      addExperiences: (skill, xp) => log.push(`xp ${xp}`),
    }),
    getEquipment: () => ({
      getItems: () => equipment,
      setItem: (slot, item) => { equipment[slot] = item.getId() > 0 ? item : null; },
      refreshItems() {},
    }),
    getInventory: () => ({
      getFreeSlots: () => 28 - inventory.length,
      getAmount: (id) => inventory.filter((item) => item.getId() === id).length,
      addItem: (item) => inventory.push(item),
      contains: (id) => inventory.some((item) => item.getId() === id),
      deleteNumber: (id) => inventory.splice(inventory.findIndex((item) => item.getId() === id), 1),
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => dialogues.push(chain) }),
    getSailing: () => ({ boats: [] }),
    item: (id) => new Item(id, 1),
  };
}

/** A board showing the jewellery task last, as the Pandemonium's did in a recording. */
function withBoard(player) {
  const rows = common.DATA.boards.the_pandemonium.filter((row) => common.taskByRow(row)?.id !== JEWELLERY_TASK).slice(0, 7);
  rows.push(common.DATA.tasks.find((task) => task.id === JEWELLERY_TASK).row);
  player.setAttribute(common.BOARDS_ATTRIBUTE, { the_pandemonium: rows });
  return rows;
}

function inspect(player) {
  hooks.objects["Notice board"].Inspect({ player, objectId: PANDEMONIUM_BOARD.id, location: PANDEMONIUM_BOARD });
}

function clickEntry(player, entry) {
  for (const click of hooks.clicks) click({ player, groupId: 941, childId: 3, slot: entry * 6 });
}

test("the data: every courier task has its ports, crate and Wiki XP; 23 boards of 26", () => {
  const courier = common.DATA.tasks.filter((task) => task.type === "courier" && task.board);
  assert.equal(courier.length, 439, "441, less the two quest deliveries (no board)");
  assert.ok(courier.every((task) => task.cargoPort && task.destination && task.crate > 0 && task.xp > 0));
  assert.equal(Object.keys(common.DATA.boards).length, 23);
  const jewellery = common.taskById(JEWELLERY_TASK);
  assert.deepEqual([jewellery.row, jewellery.crate, jewellery.cargoPort, jewellery.destination, jewellery.xp],
    [8683, 32682, "the_pandemonium", "port_sarim", 78], "as recorded and on the Wiki");
});

test("a notice board shows eight tasks, the same each time, and a click opens one's details (rsprox)", () => {
  const player = createPlayer();
  inspect(player);
  const init = player.log.find((line) => line.startsWith("script 8912 "));
  const rows = JSON.parse(init.slice("script 8912 ".length));
  assert.equal(rows.length, 8);
  assert.ok(rows.every((row) => common.DATA.boards.the_pandemonium.includes(row)));
  assert.ok(player.log.includes("open 941"));
  player.log.length = 0;
  inspect(player);
  assert.ok(player.log.includes(`script 8912 ${JSON.stringify(rows)}`), "kept");
  player.log.length = 0;
  clickEntry(player, 7);
  assert.ok(player.log.includes("open 942"));
  assert.ok(player.log.includes(`script 8900 ${JSON.stringify([(941 << 16) | 5, rows[7], 0, 0])}`), "slot 42 is the eighth task");
});

test("accepting fills a slot and redraws the board; the limits refuse (slots by level, level)", () => {
  const player = createPlayer();
  withBoard(player);
  inspect(player);
  clickEntry(player, 7);
  player.log.length = 0;
  player.amountAction.execute(1);
  assert.ok(player.log.includes(`sendVarbit 19574=${JEWELLERY_TASK}`), "port_task_slot_0_id");
  assert.ok(player.log.includes("message You have accepted the <col=0090bc>Port Sarim jewellery delivery</col> port task."));
  assert.ok(player.log.some((line) => line.startsWith("script 8912 ")), "the board again");

  const novice = createPlayer(1);
  novice.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: 1, taken: 0, delivered: 0 }]);
  assert.match(board.refusal(novice, common.taskById(JEWELLERY_TASK)), /any more port tasks/, "one slot at level 1");
  assert.match(board.refusal(createPlayer(1), common.taskById(16)), /Sailing level of 20/);
  assert.equal(board.refusal(createPlayer(), common.taskById(445)), null, "bounty tasks can be taken (Bounty.PortTasks.js)");
});

test('the Prying Times prerequisite can query an available port-task slot', () => {
  const player = createPlayer();
  const request = { player, available: false };
  hooks.custom['sailing:has-port-task-slot'](request);
  assert.equal(request.available, true);
  player.setAttribute(common.SLOTS_ATTRIBUTE, Array.from({ length: 5 }, (_, id) => ({ id, taken: 0, delivered: 0 })));
  hooks.custom['sailing:has-port-task-slot'](request);
  assert.equal(request.available, false);
});

test("the ledger table: a crate in both hands at the cargo port, then delivered at the destination (rsprox)", () => {
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 0, delivered: 0 }]);
  hooks.objects["Ledger table"]["Take-cargo"]({ player, location: PORT_SARIM_LEDGER });
  assert.equal(common.heldCrate(player), undefined, "nothing to collect at Port Sarim");
  hooks.objects["Ledger table"]["Take-cargo"]({ player, location: PANDEMONIUM_LEDGER });
  assert.equal(common.heldCrate(player), 32682);
  assert.equal(player.dialogues.length, 0, "its box comes a tick later");
  nextTick();
  assert.ok(player.log.includes("seq 832") && player.log.includes("sendVarbit 19575=1") && player.log.includes("sendVarbit 19134=1"));
  assert.ok(player.log.includes("sendVarbit 19590=1"), "port_task_last_cargo_taken: slot 0");
  player.log.length = 0;
  hooks.objects["Ledger table"]["Take-cargo"]({ player, location: PANDEMONIUM_LEDGER });
  assert.equal(player.dialogues.length, 1, "hands full: a statement, no second crate");

  player.setAttribute(common.BOARDS_ATTRIBUTE, { the_pandemonium: [common.taskById(JEWELLERY_TASK).row] });
  const random = Math.random;
  Math.random = () => 0.5; // a coin bag, no shark paint
  try {
    hooks.objects["Ledger table"]["Deposit-cargo"]({ player, location: PORT_SARIM_LEDGER });
    assert.equal(player.log.some((line) => line.startsWith("xp ")), false, "paid a tick after the crate is set down");
    nextTick();
  } finally {
    Math.random = random;
  }
  assert.equal(common.heldCrate(player), undefined);
  assert.ok(player.log.includes("xp 78"));
  assert.ok(player.log.includes("message You have finished the <col=0090bc>Port Sarim jewellery delivery</col> port task and been given <col=0090bc>1 x Tiny port coin bag</col> as payment."));
  assert.deepEqual(player.inventory.map((item) => item.getId()), [common.DATA.coinBags[0]], "a tiny coin bag");
  assert.equal(common.slots(player)[0], null);
  assert.ok(player.log.includes("sendConfig 5207=1") && player.log.includes("sendVarbit 19591=1"));
  assert.notEqual(player.getAttribute(common.BOARDS_ATTRIBUTE).the_pandemonium[0], common.taskById(JEWELLERY_TASK).row,
    "its entry on the board is drawn again");
});

test("a last crate handed in on the tick the player leaves is paid for once, at the next login", () => {
  const player = createPlayer();
  let online = true;
  player.isRegistered = () => online;
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 1, delivered: 0 }]);
  common.carry(player, 32682, 0);
  hooks.objects["Ledger table"]["Deposit-cargo"]({ player, location: PORT_SARIM_LEDGER });
  online = false;
  nextTick();
  const paid = () => player.log.filter((line) => line === "xp 78").length;
  assert.equal(paid(), 0);
  assert.deepEqual(common.slots(player)[0], { id: JEWELLERY_TASK, taken: 1, delivered: 1 }, "saved as handed in");
  online = true;
  for (let login = 0; login < 2; login++) for (const handler of hooks.login) handler({ player });
  assert.equal(paid(), 1);
  assert.equal(common.slots(player)[0], null);
});

test("Pandemonium's crate is only its box: 100 XP, no bag and no task message (rsprox 235/242)", () => {
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: 599, taken: 1, delivered: 0 }]);
  common.carry(player, common.taskById(599).crate, 0);
  const random = Math.random;
  Math.random = () => 0;
  try {
    hooks.objects["Ledger table"]["Deposit-cargo"]({ player, location: PANDEMONIUM_LEDGER });
    nextTick();
  } finally {
    Math.random = random;
  }
  assert.ok(player.log.includes("xp 100"));
  assert.deepEqual(player.inventory.map((item) => item.getId()), [], "no coin bag or shark paint");
  assert.equal(player.log.some((line) => line.includes("port task.")), false, "no task message");
  assert.equal(player.dialogues.length, 1, "the item box");
  const box = player.dialogues[0].getDialogues().get(0);
  assert.equal(box.text, "You deliver the crate of ship parts.", "the box's own words");
  assert.equal(box.itemId, 32807);
  assert.equal(common.slots(player)[0], null);
});

test("the Prying Times delivery pays only Sailing XP, with no reward bag or shark paint", () => {
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: 600, taken: 1, delivered: 0 }]);
  common.carry(player, common.taskById(600).crate, 0);
  const random = Math.random;
  Math.random = () => 0; // a reward bag and shark paint would both be paid if the task allowed them
  try {
    hooks.objects["Ledger table"]["Deposit-cargo"]({ player, location: PANDEMONIUM_LEDGER });
    nextTick();
  } finally {
    Math.random = random;
  }
  assert.ok(player.log.includes("xp 150"));
  assert.deepEqual(player.inventory.map((item) => item.getId()), []);
  assert.ok(player.log.includes("sendConfig 5207=1") && player.log.includes("sendVarbit 19591=1"),
    "the delivery still counts towards the completed tasks");
});

test("bags: sized by the task's base XP, 1 in 5 the destination's reward bag", () => {
  const medium = { xp: 1011, destination: "port_piscarilius" };
  assert.equal(ledger.rewardBag(medium, () => 0.9), common.DATA.coinBags[2]);
  assert.equal(ledger.rewardBag(medium, () => 0.1), common.DATA.rewardBags.port_piscarilius[2]);
  assert.equal(ledger.rewardBag({ xp: 6000, destination: "aldarin" }, () => 0.9), common.DATA.coinBags[4]);
});

test("a port master cancels a task and its crates, and has nothing to cancel or claim otherwise", () => {
  const player = createPlayer();
  const npc = { getId: () => 15461 };
  hooks.npcs["Port master"]["Cancel-task"]({ player, npc });
  hooks.npcs["Port master"]["Claim-rewards"]({ player, npc });
  assert.equal(player.dialogues.length, 2);
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 1, delivered: 0 }]);
  common.carry(player, 32682, 0);
  master.cancel(player, 0);
  assert.equal(common.slots(player)[0], null);
  assert.equal(common.heldCrate(player), undefined);
  player.setAttribute(common.UNCLAIMED_ATTRIBUTE, [common.DATA.coinBags[1]]);
  hooks.npcs["Port master"]["Claim-rewards"]({ player, npc });
  assert.deepEqual(player.inventory.map((item) => item.getId()), [common.DATA.coinBags[1]]);
});

/** Talk-to's menu choice, as NpcDialogues emits it, then each queued chain's entries run in order. */
function talkChoose(player, npc, option) {
  const choice = { player, npc, npcId: npc.getId(), definition: { getName: () => "Port master" }, option };
  hooks.custom["npc-dialogue:choice"](choice);
  return choice;
}

const ran = new WeakSet();
function said(player) {
  const lines = [];
  for (let i = 0; i < player.dialogues.length; i++) {
    for (const entry of player.dialogues[i].getDialogues().values()) {
      if (typeof entry.getText === "function") lines.push(entry.getText());
      else if (!ran.has(entry)) { ran.add(entry); entry.send(player); }
    }
  }
  return lines;
}

test("Talk-to's claim option hands in the rewards instead of only saying so (rsprox 3467 t19-20)", () => {
  const player = createPlayer();
  const npc = { getId: () => 15471 };
  const empty = talkChoose(player, npc, "I'd like to claim my port task rewards.");
  assert.equal(empty.end, true, "the transcript's unanswered conditions don't play");
  assert.deepEqual(said(player), ["I'd like to claim my port task rewards.",
    "According to my records, you don't have any port task rewards to claim."]);

  const paid = createPlayer();
  paid.setAttribute(common.UNCLAIMED_ATTRIBUTE, [common.DATA.coinBags[1]]);
  talkChoose(paid, npc, "I'd like to claim my port task rewards.");
  assert.deepEqual(said(paid), ["I'd like to claim my port task rewards.", "Thanks, sailor. Here's your payment."]);
  assert.deepEqual(paid.inventory.map((item) => item.getId()), [common.DATA.coinBags[1]]);
  assert.deepEqual(paid.getAttribute(common.UNCLAIMED_ATTRIBUTE), []);
});

test("Talk-to's cancel option lists the held tasks and cancels the one picked (Wiki transcript)", () => {
  const player = createPlayer();
  const npc = { getId: () => 15471 };
  talkChoose(player, npc, "I'd like to cancel a port task.");
  assert.deepEqual(said(player), ["I'd like to cancel a port task.", "I'm afraid you don't have any assigned tasks for me to cancel."]);

  const holder = createPlayer();
  holder.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 0, delivered: 0 }]);
  hooks.prompt = undefined;
  talkChoose(holder, npc, "I'd like to cancel a port task.");
  assert.deepEqual(said(holder), ["I'd like to cancel a port task."]);
  assert.equal(hooks.prompt.title, "Select a port task to cancel.");
  assert.deepEqual(hooks.prompt.pairs.filter((entry) => typeof entry === "string"),
    [common.taskById(JEWELLERY_TASK).name, "Never mind"]);
  hooks.prompt.pairs[1]();
  assert.equal(common.slots(holder)[0], null);
  assert.ok(holder.log.some((line) => line.startsWith("message You have cancelled the ")));
  assert.equal(said(holder).at(-1), "There you go. That's all sorted for you.");
});

test("five held tasks: the cancel picker pages with More... (a menu holds 5 options)", () => {
  const player = createPlayer();
  const npc = { getId: () => 15471 };
  const ids = common.DATA.tasks.filter((task) => task.cancellable !== false).slice(0, 5).map((task) => task.id);
  player.setAttribute(common.SLOTS_ATTRIBUTE, ids.map((id) => ({ id, taken: 0, delivered: 0 })));
  hooks.prompt = undefined;
  talkChoose(player, npc, "I'd like to cancel a port task.");
  said(player);
  const first = hooks.prompt.pairs.filter((entry) => typeof entry === "string");
  assert.deepEqual(first, [...ids.slice(0, 4).map((id) => common.taskById(id).name), "More..."]);
  hooks.prompt.pairs[9]();
  assert.deepEqual(hooks.prompt.pairs.filter((entry) => typeof entry === "string"), [common.taskById(ids[4]).name, "Never mind"]);
  hooks.prompt.pairs[1]();
  assert.equal(common.slots(player)[4], null);
  assert.equal(common.slots(player)[0]?.id, ids[0]);
});

test("Talk-to leaves other NPCs' options and the port master's other options to the transcript", () => {
  const player = createPlayer();
  const npc = { getId: () => 15471 };
  assert.equal(talkChoose(player, npc, "I'm good, thanks.").end, undefined);
  const other = { player, npc, definition: { getName: () => "Junior Jim" }, option: "I'd like to claim my port task rewards." };
  hooks.custom["npc-dialogue:choice"](other);
  assert.equal(other.end, undefined);
  assert.equal(player.dialogues.length, 0);
});

test("crewmates carrying crates: the ledger counts theirs, says they'll help, and takes theirs first (rsprox)", () => {
  const SCIMITARS = 31; // Corsair Cove scimitar delivery: 3 crates from the Pandemonium, as recorded
  const crate = common.taskById(SCIMITARS).crate;
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: SCIMITARS, taken: 0, delivered: 0 }]);
  const events = [];
  const core = common.core();
  const real = core.PluginManager;
  // Courier.Crew.js answers these; here the crew take the 2 left, as Jenkins did.
  core.PluginManager = { emitCustomEvent: (name, event) => {
    events.push([name, event]);
    if (name === "port-tasks:cargo-taken") {
      event.helped = event.left;
      common.setCrewCargo(event.player, event.index, { crate, amount: event.left });
    }
  } };
  try {
    hooks.objects["Ledger table"]["Take-cargo"]({ player, location: PANDEMONIUM_LEDGER });
    nextTick();
    assert.equal(events[0][0], "port-tasks:slots-changed");
    const [name, taken] = events.find(([event]) => event === "port-tasks:cargo-taken") ?? [];
    assert.equal(name, "port-tasks:cargo-taken");
    assert.equal(taken.left, 2);
    const box = player.dialogues.at(-1).getDialogues().get(0);
    assert.equal(box.getText?.() ?? box.text,
      "You pick up a crate of scimitars. There are two more crates of this type to collect, but your crew can help with that.");
    assert.ok(player.log.includes(`sendConfig 5174=${crate}`) && player.log.includes("sendVarbit 19473=2"), "sailing_crew_held_cargo_0");
    assert.deepEqual(ledger.collectable(player, "the_pandemonium"), [], "the crew carry the rest: nothing left to collect");

    // At Corsair Cove, all three packed (taken 3), the crew carrying 2 out of the hold.
    player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: SCIMITARS, taken: 3, delivered: 0 }]);
    common.setCrewCargo(player, 0, { crate, amount: 2, boatSlot: 0 });
    player.log.length = 0;
    const random = Math.random;
    Math.random = () => 0.5; // a coin bag, no shark paint line in between
    try {
      hooks.objects["Ledger table"]["Deposit-cargo"]({ player, location: { x: 2577, y: 2840, z: 0 } });
      nextTick();
    } finally {
      Math.random = random;
    }
    const delivered = events.find(([event]) => event === "port-tasks:crew-delivered")?.[1];
    assert.deepEqual([delivered?.crate, delivered?.amount, delivered?.boatSlot], [crate, 2, 0]);
    const messages = player.log.filter((line) => line.startsWith("message "));
    assert.equal(messages[0], "message Your crew drop off the cargo that needed to be delivered here.");
    assert.match(messages[1], /You have finished the .*Corsair Cove scimitar delivery/);
    assert.equal(common.slots(player)[0], null, "the crew's two and the player's crate complete it");
    assert.equal(common.crewAmount(player, 0), 0);
  } finally {
    core.PluginManager = real;
  }
  assert.equal(ledger.moreToGo(1, "collect"), " There is one more crate of this type to collect.");
  assert.equal(ledger.moreToGo(4, "deliver"), " There are four more crates of this type to deliver.");
});

// A boat lost at sea takes its hold with it (Wiki, Sailing → Death & Capsizing: courier crates,
// bounty items, salvage and trawling fish go, supplies stay), and the task slot has to take the
// crate back or the cargo port refuses to hand out a replacement (#6878).
test("a sunk boat's courier crates go back to their task slot, and its supplies stay aboard", () => {
  const Cargo = require("../plugins/skills/sailing/Cargo.Sailing");
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 1, delivered: 0 }]);
  const task = common.taskById(JEWELLERY_TASK);
  const boat = { slot: 0, type: "raft", cargo: [{ id: task.crate, amount: 1 }, { id: Cargo.REPAIR_KIT, amount: 2 }] };

  hooks.custom["sailing:boat-sunk"]({ player, boat });

  assert.equal(common.slots(player)[0].taken, 0, "taken drops by the lost crate, so the ledger can re-issue");
  assert.equal(boat.cargo[0], null, "the crate went down with the boat");
  assert.deepEqual(boat.cargo[1], { id: Cargo.REPAIR_KIT, amount: 2 }, "repair kits are kept");
  assert.equal(ledger.collectable(player, "the_pandemonium").length, 1,
    "the cargo port has the crate for them again");
});

test("a write-off never undoes a delivery already credited, and a shipwright's recovery does the same", () => {
  const player = createPlayer();
  // Delivered equals taken: the crate that went down was already handed in; nothing to give back.
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 1, delivered: 1 }]);
  const task = common.taskById(JEWELLERY_TASK);
  hooks.custom["sailing:boat-sunk"]({ player, boat: { slot: 0, cargo: [{ id: task.crate, amount: 1 }] } });
  assert.equal(common.slots(player)[0].taken, 1, "taken never drops below delivered");

  // The same accounting for the crates a shipwright's recovery drops (boat left at another port).
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 2, delivered: 0 }]);
  hooks.custom["sailing:cargo-lost"]({ player, boat: { slot: 0, cargo: [] }, crates: [{ id: task.crate, amount: 2 }] });
  assert.equal(common.slots(player)[0].taken, 0);
});

// `::quest <key> reset` releases the slot the quest took, so an already-wedged save can hand its
// crate in and take a replacement instead of being stuck (#6878).
test("a released task slot keeps only what it delivered, and only that task", () => {
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [
    { id: JEWELLERY_TASK, taken: 3, delivered: 1 },
    { id: 1, taken: 1, delivered: 0 },
  ]);

  common.releaseTask(player, JEWELLERY_TASK);

  assert.equal(common.slots(player)[0].taken, 1, "taken drops to delivered");
  assert.equal(common.slots(player)[1].taken, 1, "another task keeps its cargo out");
});

// Every cargo-loss path goes through Cargo.loseCargo, so a capsize - which empties the hold with
// BoatHp before the escape sinks the boat - still gives the crate back (#6878 review, finding 1).
test("a capsize writes the crate off before the sink, and the sink then charges nothing", () => {
  const Cargo = require("../plugins/skills/sailing/Cargo.Sailing");
  const BoatHp = require("../plugins/skills/sailing/seacombat/BoatHp.SeaCombat");
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 1, delivered: 0 }]);
  const task = common.taskById(JEWELLERY_TASK);
  const boat = { slot: 0, type: "raft", cargo: [{ id: task.crate, amount: 1 }] };

  BoatHp.loseCargo(player, boat);              // the capsize: hold emptied, slot given back
  assert.equal(common.slots(player)[0].taken, 0, "the capsize's loss is written off");
  assert.equal(boat.cargo[0], null);

  hooks.custom["sailing:boat-sunk"]({ player, boat });  // ...and the escape that follows charges nothing
  assert.equal(common.slots(player)[0].taken, 0, "the sink after a capsize must not write off twice");
  assert.deepEqual(Cargo.dropLostOnRecovery(boat), [], "and finds nothing left to drop");
});

// Summon Boat and the cape's boat teleport take the same routine with the player in hand.
test("one loss routine covers every path that empties a hold", () => {
  const Cargo = require("../plugins/skills/sailing/Cargo.Sailing");
  const player = createPlayer();
  player.setAttribute(common.SLOTS_ATTRIBUTE, [{ id: JEWELLERY_TASK, taken: 1, delivered: 0 }]);
  const task = common.taskById(JEWELLERY_TASK);
  const boat = { slot: 0, type: "raft", cargo: [{ id: task.crate, amount: 1 }, { id: Cargo.REPAIR_KIT, amount: 1 }] };

  Cargo.loseCargo(player, boat);

  assert.equal(common.slots(player)[0].taken, 0, "the slot takes the crate back");
  assert.deepEqual(boat.cargo[1], { id: Cargo.REPAIR_KIT, amount: 1 }, "supplies stay in the hold");
});
