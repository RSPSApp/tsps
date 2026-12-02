import assert from "node:assert/strict";
import test from "node:test";
import { WebRtcGameSocket } from "../network/serverConnection/connection/WebRtcGameSocket";

/** A socket with only its content-request table, fed the frames the server sends. */
function socketWithRequest(id: number) {
    const socket = Object.create(WebRtcGameSocket.prototype) as any;
    socket.contentRequests = new Map();
    const result = new Promise((resolve, reject) => {
        socket.contentRequests.set(id, { body: "", resolve, reject, timeout: setTimeout(() => socket.timeOutContent(id), 10_000) });
    });
    return { socket, result };
}

function send(socket: any, id: number, body: string) {
    for (let offset = 0; offset < body.length; offset += 4096) {
        socket.receiveContent(JSON.stringify({ id, chunk: body.slice(offset, offset + 4096), done: offset + 4096 >= body.length }));
    }
}

test("a 2.5 MB interface definition arrives whole over WebRTC", async () => {
    const { socket, result } = socketWithRequest(1);
    send(socket, 1, JSON.stringify({ value: "z".repeat(2_500_000) }));
    assert.equal(((await result) as { value: string }).value.length, 2_500_000);
});

test("a response over 3 MB is still refused", async () => {
    const { socket, result } = socketWithRequest(2);
    send(socket, 2, JSON.stringify({ value: "z".repeat(3_000_000) }));
    await assert.rejects(result, /too large/);
});

test("each chunk restarts the idle timeout, so a slow large response is not cut off", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { socket, result } = socketWithRequest(3);
    for (let i = 0; i < 5; i++) {
        socket.receiveContent(JSON.stringify({ id: 3, chunk: i === 0 ? "[" : "1,", done: false }));
        t.mock.timers.tick(9_000);
    }
    socket.receiveContent(JSON.stringify({ id: 3, chunk: "2]", done: true }));
    assert.deepEqual(await result, [1, 1, 1, 1, 2]);
    const stalled = socketWithRequest(4);
    stalled.socket.receiveContent(JSON.stringify({ id: 4, chunk: "[", done: false }));
    t.mock.timers.tick(10_000);
    await assert.rejects(stalled.result, /timed out/);
});
