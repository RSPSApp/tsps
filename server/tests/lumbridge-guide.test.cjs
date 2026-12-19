const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const Shared = require('../plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift');
const Records = require('../plugins/minigames/guardiansoftherift/Records.GuardiansOfTheRift');
let variant, condition, itemUse;
const custom = new Map();
const api = new Proxy({
  core: PluginManager.getCoreApi(),
  onNpcDialogueVariant: handler => { variant = handler; },
  onNpcDialogueCondition: handler => { condition = handler; },
  onItemOnNpc: handler => { itemUse = handler; },
  onCustomEvent: (name, handler) => custom.set(name, [...(custom.get(name) ?? []), handler]),
  emitCustomEvent(name, event) { if (name === 'quest:is-complete') event.complete = event.key === 'temple_of_the_eye' && event.player.questDone; for (const handler of custom.get(name) ?? []) handler(event); },
}, { get: (target, key) => target[key] ?? (() => {}) });
before(async () => {
  await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  Shared.bind(api);
  require('../plugins/npcs/LumbridgeGuide.plugin').register(api);
  require('../plugins/minigames/guardiansoftherift/Amulet.GuardiansOfTheRift').attach(api);
});
function player({ unlocked = false, questDone = true, free = 1, ownedAt, ownedId = 26914 } = {}) {
  const attributes = new Map();
  const items = new Map();
  const sender = { sendVarbit: () => sender, sendString: () => sender, sendInterface: () => sender };
  if (ownedAt === 'inventory') items.set(ownedId, 1);
  const p = {
    questDone, messages: [],
    getAttribute: key => attributes.get(key), setAttribute: (key,value) => attributes.set(key,value),
    getInventory: () => ({ contains: id => items.has(id), getAmount: id => items.get(id) ?? 0, getFreeSlots: () => free, adds: (id,n) => { items.set(id,(items.get(id)||0)+n); return true; }, deleteNumber: id => items.delete(id) }),
    getEquipment: () => ({ contains: id => ownedAt === 'equipment' && id === ownedId, getAmount: id => (ownedAt === 'equipment' && id === ownedId ? 1 : 0) }),
    getBanks: () => ownedAt === 'bank' ? [{ contains: id => id === ownedId, getAmount: id => (id === ownedId ? 1 : 0) }] : [],
    getPacketSender: () => sender, sendMessage: text => p.messages.push(text), items,
  };
  if (unlocked) Records.setSetting(p, 'gotr_amulet_of_the_eye_obtained', 1);
  return p;
}
const event = p => ({ player: p, definition: { getName: () => 'Lumbridge Guide' }, pages: [{ page: 'Lumbridge Guide' }] });
const reclaim = p => { const r = { ...event(p), kind: 'message', stepId: 'xm3rMD' }; api.emitCustomEvent('npc-dialogue:action',r); return r; };
test('Guide offers recovery only after the actual amulet unlock and quest completion', () => {
  for (const p of [player(), player({ unlocked:true, questDone:false })]) {
    assert.match(variant(event(p)).variant, /still-has.*not-unlocked/);
    const denied = reclaim(p);assert.equal(denied.end,true);assert.equal(p.items.has(26914),false);
  }
  assert.match(variant(event(player({unlocked:true}))).variant, /lost-the-amulet/);
});
test('regular and recoloured amulets in inventory, equipment or bank suppress recovery', () => {
  for (const ownedId of [26914,26990,26992,26994]) for (const ownedAt of ['inventory','equipment','bank']) {
    const p=player({unlocked:true,ownedAt,ownedId});assert.match(variant(event(p)).variant,/still-has/);
    const denied=reclaim(p);assert.equal(denied.end,true);assert.equal(p.items.get(26914)??0,ownedAt==='inventory'&&ownedId===26914?1:0);
  }
});
test('an amulet placeholder in a real bank does not suppress recovery; a banked amulet does', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const real = amount => {
    const p = new Player(null);
    p.setUsername('amulet-placeholder-' + amount);
    const sender = new Proxy({}, { get: (_target, key) => (key === 'getVarbit' || key === 'getVarp' ? () => 0 : () => sender) });
    p.getPacketSender = () => sender;
    p.questDone = true;
    Records.setSetting(p, 'gotr_amulet_of_the_eye_obtained', 1);
    p.getBank(0).setItem(0, new (PluginManager.getCoreApi().Item)(26914, amount));
    assert.equal(p.getBank(0).contains(26914), true, 'the real bank holds the amulet id');
    return p;
  };
  assert.match(variant(event(real(0))).variant, /lost-the-amulet/, 'a placeholder (amount 0) is no amulet');
  assert.match(variant(event(real(1))).variant, /still-has/, 'a banked amulet is owned');
});
test('space condition and handout recheck prevent a false full warning, duplicates and stale claims', () => {
  const p=player({unlocked:true});
  assert.equal(condition({...event(p),stepId:'9nafop'}),false);
  const granted=reclaim(p);assert.equal(p.items.get(26914),1);assert.deepEqual(granted.box,{items:[26914]});
  reclaim(p);assert.equal(p.items.get(26914),1);
  const full=player({unlocked:true,free:0});assert.equal(condition({...event(full),stepId:'9nafop'}),true);assert.equal(reclaim(full).end,true);assert.equal(full.items.size,0);
});
test('legitimate locket exchange establishes the persisted unlock and frees its occupied slot', () => {
  const p=player({free:0});p.items.set(26910,1);
  // Inspect, then Read it. (tests/tarnished-locket.test.cjs drives the dialogue itself).
  require('../plugins/minigames/guardiansoftherift/Amulet.GuardiansOfTheRift')._test.readLocketNote(p);
  const exchange={...event(p),kind:'message',stepId:'HnwS8y'};
  api.emitCustomEvent('npc-dialogue:action',exchange);
  assert.equal(p.items.has(26910),false);assert.equal(p.items.get(26914),1);
  assert.equal(Records.setting(p,'gotr_amulet_of_the_eye_obtained'),1);
});

test('an uninspected locket cannot be exchanged and another page cannot trigger the handout', () => {
  const p=player();p.items.set(26910,1);
  const uninspected={...event(p),kind:'message',stepId:'HnwS8y'};
  api.emitCustomEvent('npc-dialogue:action',uninspected);
  assert.equal(uninspected.end,true);assert.equal(p.items.has(26910),true);assert.equal(p.items.has(26914),false);
  const other={...event(player({unlocked:true})),pages:[{page:'Other NPC'}],kind:'message',stepId:'xm3rMD'};
  api.emitCustomEvent('npc-dialogue:action',other);assert.equal(other.handled,undefined);
});

// Wiki (Amulet of the Eye): "If the amulet was recoloured before it was destroyed, then it will still be recoloured when
// it is reclaimed."
test('a recoloured amulet is reclaimed in its colour', () => {
  const p = player({ unlocked: true, ownedAt: 'inventory', ownedId: 26990 }); // gotr_amulet_of_the_eye_red
  assert.equal(reclaim(p).end, true, 'still owned: no reclaim');
  p.items.delete(26990);
  const granted = reclaim(p);
  assert.equal(p.items.get(26990), 1);
  assert.deepEqual(granted.box, { items: [26990] });
  assert.equal(p.items.has(26914), false, 'not the plain amulet');
});
