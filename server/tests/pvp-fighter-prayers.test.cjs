// The prayers a fighting script manages (plugins/bots/bot-scripts/pvp-fighter/Prayers.BotScripts.js), over a client that takes a click on
// the next tick. Run after `yarn build`.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Prayers = require("../plugins/bots/bot-scripts/pvp-fighter/Prayers.BotScripts");

const MAGIC = 1;
const RANGED = 2;

/** A client with two prayers of which one at a time is on, and those of `shut` never. */
function client(shut = []) {
  const on = new Set();
  let tick = 0;
  let clicks = [];
  return {
    clicked: 0,
    next() {
      tick += 1;
      for (const id of clicks) {
        if (!on.delete(id) && !shut.includes(id)) on.add(id);
      }
      clicks = [];
    },
    client: {
      read: { tick: () => tick, self: () => "me", prayerActive: (_, id) => on.has(id) },
      queries: { canPray: () => true },
      write: { togglePrayer(id) { clicks.push(id); this.owner.clicked += 1; } },
    },
    on,
  };
}

function fight(shut, ticks) {
  const sdk = client(shut);
  sdk.client.write.owner = sdk;
  const state = {};
  const seen = [];
  for (let n = 0; n < ticks; n++) {
    Prayers.set(sdk, state, n % 2 ? MAGIC : RANGED, false);
    Prayers.set(sdk, state, n % 2 ? RANGED : MAGIC, true);
    sdk.next();
    seen.push([...sdk.on][0] ?? null);
  }
  return { sdk, seen };
}

test("prayers swapped for each other every tick are never taken for refused", () => {
  const { seen } = fight([], 40);
  assert.deepEqual(seen, Array.from({ length: 40 }, (_, n) => (n % 2 ? RANGED : MAGIC)));
});

test("a prayer that never comes on is left alone after two clicks", () => {
  const { sdk } = fight([MAGIC, RANGED], 40);
  assert.equal(sdk.clicked, 4);
});
