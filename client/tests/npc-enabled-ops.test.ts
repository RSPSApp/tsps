import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { NpcUpdateDecoder } from "../game/sync/NpcUpdateDecoder";
import { createNpcSyncState, encodeNpcSync } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";

// The server switches single options of one NPC off (OSRS npc enabled ops). From the server's packet, through
// the client's own handler, to what the menu asks. The menu itself: npc-pickpocket-left-click.test.ts.
test("the options the server switches off are kept for that NPC until it leaves", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    for (const extension of [".jpg", ".png", ".jpeg", ".svg", ".gif", ".webp"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = file; };
    }
    const { OsrsClient } = await import("../game/OsrsClient");
    const host: any = Object.create(OsrsClient.prototype);
    Object.assign(host, { npcModelOverrides: new Map(), npcSlotOverrides: new Map(), npcTypeCustomisations: new Map(),
        npcInstances: { instanceMap: new Map() }, npcEcs: createNpcEcs(() => undefined, () => {}) });
    const state = createNpcSyncState(), decoder = new NpcUpdateDecoder();
    let tick = 0;
    const receive = (npcs: object[]) => {
        const body = encodeNpcSync(++tick, { x: 3200, y: 3200, level: 0 }, npcs as any, state).subarray(3);
        const frame = decoder.decode(body.subarray(11, 11 + body.readUInt16BE(9)),
            { large: body[4] === 1, loopCycle: 0, clientCycle: 100, localTileX: 3200, localTileY: 3200, level: 0 });
        host.npcEcs.removeForNpcInfo(frame, (index: number) => host.despawnNpcBinary(index));
        for (const spawn of frame.spawns) {
            host.npcEcs.setServerMapping(host.npcEcs.createNpc(50, 50, spawn.typeId, 1, 64, 64, 0, 0, 0, 0), spawn.npcId);
        }
        for (const [index, block] of frame.updateBlocks) host.applyNpcBlocksBinary(index, block, 0);
    };
    const npc = (index: number, enabledOps?: number) => ({ index, typeId: 385, x: 3204, y: 3204, level: 0,
        rotation: 0, walkDirection: -1, runDirection: -1, enabledOps });
    const ops = (index: number) => host.npcEcs.getEnabledOps(host.npcEcs.getEcsIdForServer(index));

    receive([npc(7), npc(8, 0b11101)]);
    assert.equal(ops(7), undefined, "nothing sent: the type's own");
    assert.equal(ops(8), 0b11101);
    receive([npc(7, 0), npc(8, 0b11101)]);
    assert.equal(ops(7), 0, "none at all is not the same as nothing sent");
    assert.equal(ops(8), 0b11101, "kept while it is not sent again");
    receive([npc(7, 0x1f), npc(8, 0b11101)]);
    assert.equal(ops(7), 0x1f, "switched back on");
    receive([npc(7, 0x1f)]);
    receive([npc(7, 0x1f), npc(8)]);
    assert.equal(ops(8), undefined, "another NPC under the same index has its own options");
});

test("a touch screen's world menu leaves them out too", () => {
    const result = spawnSync(process.execPath, ["--import", "tsx", "-e", `
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Android", maxTouchPoints: 5 } });
        globalThis.matchMedia = () => ({ matches: true });
        globalThis.window = { location: { search: "" }, matchMedia: globalThis.matchMedia, addEventListener() {} };
        require("node:assert/strict").equal(require("./common/utils/DeviceUtil").hasCoarsePointer, true);
        require("./tests/npc-pickpocket-left-click.test.ts");
    `], { encoding: "utf8", cwd: path.resolve(__dirname, "..") });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /options the server switched off for one NPC/, "its tests ran");
});
