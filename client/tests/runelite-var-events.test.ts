import assert from "node:assert/strict";
import { VarbitChanged, VarClientIntChanged, type VarClientStrChanged } from "@runelite/api/events";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { VarManager } from "../rs/config/vartype/VarManager";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { VarEventSource } from "../runelite/impl/VarEventSource";

// Varp 10 holds varbits 1 (bits 0-3) and 3 (bits 4-31, so the sign bit too); varp 11 has varbit 2 in bits 0-1 only.
const defs: Record<number, object> = {
    1: { baseVar: 10, startBit: 0, endBit: 3 },
    2: { baseVar: 11, startBit: 0, endBit: 1 },
    3: { baseVar: 10, startBit: 4, endBit: 31 },
};
let loads = 0;
const loader = { load: (id: number) => (loads++, defs[id]), getCount: () => 4 } as any;
const makeVars = () => new VarManager(loader, { load: () => ({ persist: false }), getCount: () => 0 } as any);

const bus = new EventBus();
const source = new VarEventSource(bus);
const vars = makeVars();
source.bind(vars);
const log: string[] = [];
const took = () => log.splice(0);

loads = 0;
vars.setVarp(10, 1);
assert.equal(loads, 0, "with no subscriber the varbits are not even decoded");
vars.setVarp(10, 0);

class Plugin {
    static subscribe = { onVarbitChanged: {}, onVarClientIntChanged: {}, onVarClientStrChanged: {} };
    onVarbitChanged(event: VarbitChanged): void {
        log.push(`${event.getVarpId()}:${event.getVarbitId()}=${event.getValue()}`);
    }
    onVarClientIntChanged(event: VarClientIntChanged): void {
        log.push(`int ${event.getIndex()}`);
    }
    onVarClientStrChanged(event: VarClientStrChanged): void {
        log.push(`str ${event.getIndex()}`);
    }
}
bus.register(new Plugin());

vars.setVarp(10, 0x25);
assert.deepEqual(took(), ["10:1=5", "10:3=2"], "one event per changed varbit and none for the varp");
vars.setServerVarp(10, 0x26);
assert.deepEqual(took(), ["10:1=6"], "a varbit that kept its value is left out");
vars.setVarp(10, 0x26);
assert.deepEqual(took(), [], "nothing changed");
vars.setVarp(10, -1);
assert.deepEqual(took(), ["10:1=15", "10:3=268435455"], "a varbit up to the sign bit is not negative");
vars.setVarp(11, 0b101);
assert.deepEqual(took(), ["11:2=1", "11:-1=5"], "bit 2 belongs to no varbit, so the varp gets one too");
vars.setVarp(11, 0b001);
assert.deepEqual(took(), ["11:-1=1"]);
vars.setVarp(12, 7);
assert.deepEqual(took(), ["12:-1=7"]);
vars.setVarbit(2, 3);
assert.deepEqual(took(), ["11:2=3"], "a script's varbit write posts as well");

const longs: bigint[] = [];
const off = bus.subscribe(VarbitChanged, (event: VarbitChanged) => void longs.push(event.getLongValue()));
vars.setVarpLong(20, 0x1_0000_0002n);
assert.deepEqual(took(), ["20:-1=2"]);
assert.deepEqual(longs, [0x1_0000_0002n], "a 64-bit varp keeps its whole value");
off();

// A subscriber that writes the same varp hears of both changes, once each.
const again = bus.subscribe(VarbitChanged, (event: VarbitChanged) => {
    if (event.getVarpId() === 12 && event.getValue() === 8) vars.setVarp(12, 9);
});
vars.setVarp(12, 8);
again();
assert.deepEqual(took(), ["12:-1=8", "12:-1=9"]);

// A login clears the varps silently, then the client syncs.
vars.resetVarps();
assert.deepEqual(took(), []);
source.sync();
assert.deepEqual(took(), ["10:1=0", "10:3=0", "11:2=0", "12:-1=0", "20:-1=0"], "what the last account had set, the 64-bit one too");
source.sync();
assert.deepEqual(took(), []);

vars.setVarcInt(5, 1);
vars.setVarcInt(5, 1);
vars.setVarcString(6, "a");
vars.setVarcString(6, "a");
assert.deepEqual(took(), ["int 5", "int 5", "str 6", "str 6"], "every write, changed or not");

// A plugin's own write posts nothing, so a handler can write the varc it heard of.
const client = new ClientImpl({ varManager: vars } as any);
assert.equal(client.getVarcIntValue(7), 0, "never set");
const echo = bus.subscribe(VarClientIntChanged, (event: VarClientIntChanged) => client.setVarcIntValue(event.getIndex(), 2));
vars.setVarcInt(5, 1);
echo();
client.setVarcStrValue(6, "b");
assert.deepEqual(took(), ["int 5"]);
assert.deepEqual([client.getVarcIntValue(5), client.getVarcStrValue(6)], [2, "b"]);

// A varbit defined later is found.
vars.setVarp(12, 1);
assert.deepEqual(took(), ["12:-1=1"]);
vars.registerVarbit(900, 12, 0, 7);
vars.setVarp(12, 2);
assert.deepEqual(took(), ["12:900=2"]);

// A cache reload makes a new VarManager; the old one no longer posts.
const next = makeVars();
source.bind(next);
source.bind(next);
vars.setVarp(10, 3);
assert.deepEqual(took(), []);
next.setVarp(10, 3);
assert.deepEqual(took(), ["10:1=3"], "bound once");

vars.setServerVarp(10, 0x15);
vars.setVarp(10, 0x16);
assert.deepEqual([vars.getVarbit(1), vars.getServerVarbit(1)], [6, 5], "the server's value stays under a prediction");

console.log("runelite-var-events: ok");
