import assert from "node:assert/strict";
import { ClientThread } from "@runelite/client/callback/ClientThread";

const log: string[] = [];
const thread = new ClientThread();
const note = (text: string) => () => void log.push(text);
const took = () => log.splice(0).join(" ");

thread.invoke(note("now"));
assert.equal(took(), "now", "invoke runs at once");
thread.runInvokes();
assert.equal(took(), "", "and only once");

thread.invokeLater(note("later"));
assert.equal(took(), "", "invokeLater waits for the next client tick");
thread.runInvokes();
thread.runInvokes();
assert.equal(took(), "later");

// Returning false tries again each tick; undefined and true finish.
let tries = 0;
const retry = () => (log.push("try"), ++tries >= 3);
thread.invoke(retry);
for (let i = 0; i < 5; i++) thread.runInvokes();
assert.equal(took(), "try try try");

// A task added while another is still waiting joins the pass; one added by the last task waits.
thread.invokeLater(() => { log.push("a"); thread.invokeLater(note("from a")); });
thread.invokeLater(() => { log.push("b"); thread.invokeLater(note("from b")); });
thread.runInvokes();
assert.equal(took(), "a b from a from b");
thread.runInvokes();
took();
thread.invokeLater(() => { log.push("only"); thread.invokeLater(note("next")); });
thread.runInvokes();
assert.equal(took(), "only");
thread.runInvokes();
assert.equal(took(), "next");

// One that throws is dropped and the rest still run.
const error = console.error;
console.error = () => {};
thread.invokeLater(() => { throw new Error("broken"); });
thread.invokeLater(note("after"));
thread.runInvokes();
thread.runInvokes();
console.error = error;
assert.equal(took(), "after");

// Tick-end work has its own queue and never repeats.
thread.invokeAtTickEnd(() => (log.push("end"), false));
thread.runInvokes();
assert.equal(took(), "");
thread.runInvokesAtTickEnd();
thread.runInvokesAtTickEnd();
assert.equal(took(), "end");

console.log("runelite-client-thread: ok");
