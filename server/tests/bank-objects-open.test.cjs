// The Varlamore Bank table and Bank buffalo are not called "Bank booth" or "Bank chest", so the name hooks miss them. Collect on them still
// belongs to the Grand Exchange's collection box.
const assert = require("node:assert/strict");


const { test } = require("node:test");

const BankBooths = require("../plugins/objects/BankBooths.plugin.js");

function harness() {
  const named = new Map();
  const generic = [];
  const events = [];
  const api = {
    core: {
      Bank: { isOpen: () => false },
      PlayerStatus: {},
      World: { getProcessCycle: () => 1 },
      MapObjects: { stillStands: () => true },
    },
    onObjectInteraction: (nameOrHandler, actions) => {
      if (typeof nameOrHandler === "string") named.set(nameOrHandler, actions);
      else generic.push(nameOrHandler);
    },
    onNpcInteraction: () => {},
    onItemOnNpc: () => {},
    onItemOnObject: () => {},
    onButtonClick: () => {},
    onInterfaceActionClick: () => {},
    onCustomEvent: () => {},
    emitCustomEvent: (name, event) => events.push([name, event]),
    sendMultiChatboxPrompt: () => {},
  };
  BankBooths.register(api);
  return { named, generic, events };
}

function click(h, { id, name, interactions, option }) {
  const clickType = interactions.indexOf(option) + 1;
  const def = { getId: () => id, getName: () => name, getInteractions: () => interactions };
  let opened = 0;
  const player = { getCurrentBankTab: () => 0, getBank: () => ({ open: () => opened++ }) };
  const event = {
    player,
    object: { getId: () => id, getDefinition: () => def, getLocation: () => null },
    definition: def,
    objectId: id,
    clickType,
    option: option.toLowerCase(),
    location: {},
    sourceLocation: {},
    handled: false,
  };
  for (const handler of h.generic) if (!event.handled) handler(event);
  const actions = h.named.get(name);
  if (!event.handled && actions) {
    const action = actions[interactions[clickType - 1]];
    if (action && action(event) !== false) event.handled = true;
  }
  return { event, opened };
}

test("Bank table and Bank buffalo open the bank on Bank", () => {
  for (const [id, name, interactions] of [
    [52396, "Bank table", [null, "Bank", "Collect", null, null]],
    [55199, "<col=ffff00>Bank buffalo</col>", ["Bank", null, "Collect", null, null]],
  ]) {
    const h = harness();
    const { event, opened } = click(h, { id, name, interactions, option: "Bank" });
    assert.equal(event.handled, true, name);
    assert.equal(opened, 1, name);
  }
});

test("Collect on a bank table or bank buffalo is left to the collection box", () => {
  for (const [id, name, interactions] of [
    [52396, "Bank table", [null, "Bank", "Collect", null, null]],
    [55199, "<col=ffff00>Bank buffalo</col>", ["Bank", null, "Collect", null, null]],
  ]) {
    const h = harness();
    const { event, opened } = click(h, { id, name, interactions, option: "Collect" });
    assert.equal(event.handled, false, name);
    assert.equal(opened, 0, name);
  }
});
