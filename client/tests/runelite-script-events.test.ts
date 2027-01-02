import assert from "node:assert/strict";
import { GrandExchangeSearched, type ScriptCallbackEvent, type ScriptPostFired, type ScriptPreFired } from "@runelite/api/events";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { createScriptEvent, Cs2Vm } from "../rs/cs2/Cs2Vm";
import { Opcodes } from "../rs/cs2/Opcodes";
import { Script } from "../rs/cs2/Script";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { bindScriptEvents } from "../runelite/impl/ScriptEventSource";

/** A script from [opcode, int operand, string operand] rows. */
function script(id: number, rows: [number, number?, string?][], intArgCount = 0): Script {
    const made = new Script();
    made.id = id;
    made.instructions = Int32Array.from(rows, ([opcode]) => opcode);
    made.intOperands = Int32Array.from(rows, ([, operand]) => operand ?? 0);
    made.stringOperands = rows.map(([, , text]) => text ?? null);
    made.intArgCount = intArgCount;
    made.localIntCount = made.localObjCount = 2;
    return made;
}

const CALL = 40;
const scripts = new Map([
    // 100 calls 101 with 7, then runs a callback.
    script(100, [[Opcodes.ICONST, 7], [CALL, 101], [Opcodes.SCONST, 0, "hello"], [Opcodes.RUNELITE_CALLBACK], [Opcodes.RETURN]]),
    script(101, [[Opcodes.RETURN]], 1),
    // 200 calls 201, which fails.
    script(200, [[CALL, 201], [Opcodes.RETURN]]),
    script(201, [[29999], [Opcodes.RETURN]]),
    // 400 calls 401, which sets off a component's listener halfway.
    script(400, [[CALL, 401], [Opcodes.SCONST, 0, "after"], [Opcodes.RUNELITE_CALLBACK], [Opcodes.RETURN]]),
    script(401, [[Opcodes.SCONST, 0, "nest"], [Opcodes.RUNELITE_CALLBACK], [Opcodes.SCONST, 0, "back"], [Opcodes.RUNELITE_CALLBACK], [Opcodes.RETURN]]),
    script(300, [[Opcodes.SCONST, 0, "message"], [Opcodes.SCONST, 0, "debug"], [Opcodes.RUNELITE_CALLBACK], [Opcodes.RETURN]]),
    // 500 searches the items for "rune" and takes two results.
    script(500, [[Opcodes.SCONST, 0, "rune"], [Opcodes.ICONST, 0], [Opcodes.OC_FIND], [Opcodes.OC_FINDNEXT], [Opcodes.OC_FINDNEXT], [Opcodes.RETURN]]),
].map((made) => [made.id, made]));

const plugins = new ClientPluginManager();
const vm = new Cs2Vm({
    widgetManager: { beginBatch() {}, endBatch() {} },
    loadScript: (id: number) => scripts.get(id),
    objTypeLoader: { getCount: () => 3, load: (id: number) => ({ id, name: ["Bread", "Air rune", "Runestone"][id], placeholderTemplate: -1, noteTemplate: -1 }) },
    onScriptPre: (id: number, on?: Cs2Vm, ints?: number[], objects?: any[]) => plugins.onScriptPreFired(id, on, ints, objects),
} as any);
const bus = new EventBus();
const unbind = bindScriptEvents(vm, () => ({}) as any, bus);
const log: string[] = [];
const took = () => log.splice(0);
const events: ScriptPreFired[] = [];

/** What published plugins have: the client hook of the same name, with its own arguments. */
class OldPlugin extends Plugin {
    onScriptPreFired(id: number, _vm?: Cs2Vm, ints?: readonly number[]): void {
        log.push(`old ${typeof id === "number" ? id : "an event"}${ints ? ` [${ints}]` : ""}`);
    }
}
class NewPlugin extends Plugin {
    static subscribe = { onScriptPreFired: {}, onScriptPostFired: {}, onScriptCallbackEvent: {} };
    onScriptPreFired(event: ScriptPreFired): void {
        events.push(event);
        log.push(`pre ${event.getScriptId()}`);
        // A called script's argument is on the stack, where it can be read.
        if (event.getScriptId() === 101) log.push(`arg ${vm.intStack[vm.intStackSize - 1]}`);
    }
    onScriptPostFired(event: ScriptPostFired): void {
        log.push(`post ${event.getScriptId()}`);
    }
    onScriptCallbackEvent(event: ScriptCallbackEvent): void {
        log.push(`${event.getScript().id} ${event.getEventName()}`);
    }
}

const old = new OldPlugin();
plugins.add(old);
bus.register(old);
vm.run(scripts.get(100)!, [1, 2]);
assert.deepEqual(took(), ["old 100 [1,2]", "old 101"], "a published plugin's hook gets its old arguments, once");

const fresh = new NewPlugin();
plugins.add(fresh);
bus.register(fresh);
vm.run(scripts.get(100)!, [1, 2], ["a"]);
assert.deepEqual(took(), ["old 100 [1,2]", "pre 100", "old 101", "pre 101", "arg 7", "post 101", "100 hello", "post 100"],
    "a listed handler is an event only, and a called script finishes first");
assert.deepEqual(events[0].getScriptEvent()?.getArguments(), [100, 1, 2, "a"], "the script id, then the arguments");
assert.equal(events[0].getScriptEvent()?.getSource(), null);
assert.equal(events[1].getScriptEvent(), null, "a called script has no ScriptEvent");

// The server sends arguments of mixed types; the event keeps their order.
events.length = 0;
vm.run(scripts.get(101)!, [1, 2], ["a"], undefined, undefined, [1, "a", 2]);
assert.deepEqual(events[0].getScriptEvent()?.getArguments(), [101, 1, "a", 2]);

// A component's listener: its source, and its arguments before the event values go in.
events.length = 0;
const MOUSE_X = -2147483647;
vm.runScriptEvent(createScriptEvent({
    args: [101, MOUSE_X], widget: { uid: 77 } as any, mouseX: 12, opIndex: 3, targetName: "Bob",
}));
const event = events[0].getScriptEvent()!;
assert.deepEqual(event.getArguments(), [101, MOUSE_X]);
assert.deepEqual([event.getSource()?.getId(), event.getTarget(), event.getMouseX(), event.getOp(), event.getOpbase()], [77, null, 12, 3, "Bob"]);
took();

// The same for a listener a script or the cache gave a component, run from inside a called script.
const component = (uid: number, listener: object): any => ({ uid, ...listener });
let listening = component(78, { eventHandlers: { onResize: { scriptId: 101, intArgs: [MOUSE_X], objectArgs: ["x"] } } });
vm.scriptCallbackListeners.add((_script, name) => {
    if (name === "nest") vm.invokeEventHandler(listening, "onResize", { mouseX: 5, opIndex: 2, targetName: "Eve" });
});
for (const [uid, args] of [[78, [101, MOUSE_X, "x"]], [79, [101, "y", 4]]] as const) {
    if (uid === 79) listening = component(79, { onResize: args });
    events.length = 0;
    vm.run(scripts.get(400)!, [9]);
    assert.deepEqual(took().filter((line) => !line.startsWith("old") && !line.startsWith("arg")),
        ["pre 400", "pre 401", "401 nest", "pre 101", "post 101", "401 back", "post 401", "400 after", "post 400"],
        "the listener finishes, then the script that set it off goes on");
    const nested = events[2].getScriptEvent()!;
    assert.deepEqual(nested.getArguments(), args, "its own arguments, not the first script's");
    assert.deepEqual([nested.getSource()?.getId(), nested.getMouseX(), nested.getOp(), nested.getOpbase()], [uid, 5, 2, "Eve"]);
}
// One without a source has its own arguments too.
const nest = (_script: Script, name: string): void => void (name === "hello" && vm.execute(scripts.get(101)!, [6]));
vm.scriptCallbackListeners.add(nest);
events.length = 0;
vm.run(scripts.get(100)!, [], [], undefined, undefined, [3]);
assert.deepEqual(events.map((e) => e.getScriptEvent()?.getArguments()), [[100, 3], undefined, [101, 6]]);
vm.scriptCallbackListeners.delete(nest);
took();

const { error, debug } = console;
console.error = console.debug = () => {};
vm.run(scripts.get(200)!);
vm.run(scripts.get(300)!);
Object.assign(console, { error, debug });
assert.deepEqual(took().filter((line) => !line.startsWith("old")), ["pre 200", "pre 201", "pre 300", "post 300"],
    "a failed script and its caller get no post event, and debug is the client's own");

// The item search: the count, then the first two results.
const client = new ClientImpl({ cs2Vm: vm } as any);
const search = (): number[] => {
    vm.run(scripts.get(500)!);
    took();
    return [...vm.intStack.slice(0, 3)];
};
assert.deepEqual(search(), [2, 1, 2], "the game's own search");
let answer: number[] | undefined;
let searches = 0;
const unsubscribe = bus.subscribe(GrandExchangeSearched, (event) => {
    searches++;
    if (!answer) return;
    client.setGeSearchResultIndex(0);
    client.setGeSearchResultCount(answer.length);
    client.setGeSearchResultIds(Int16Array.from(answer));
    event.consume();
    assert.equal(event.isConsumed(), true);
});
assert.deepEqual(search(), [2, 1, 2], "a plugin that only listens leaves the search alone");
answer = [4151, 40000];
assert.deepEqual(search(), [2, 4151, 40000], "a plugin's results, ids above 32767 included");
answer = Array.from({ length: 251 }, (_, id) => id);
assert.deepEqual(search(), [-1, -1, -1], "too many results ask for a longer search, as the game's own do");
unsubscribe();
assert.deepEqual(search(), [2, 1, 2]);
assert.equal(searches, 3);
client.setGeSearchResultIds(null);
assert.deepEqual(vm.itemSearchResults, [], "null is no results");

answer = [4151];
bus.subscribe(GrandExchangeSearched, () => searches++);
unbind();
assert.deepEqual(search(), [2, 1, 2]);
assert.equal(searches, 3, "unbound");
bus.unregister(fresh);
vm.run(scripts.get(100)!);
assert.deepEqual(took(), ["old 100 []", "old 101"].map((line) => line.replace(" []", "")), "unbound");

console.log("runelite-script-events: ok");
