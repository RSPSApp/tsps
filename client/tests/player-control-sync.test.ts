import assert from "node:assert/strict";
import { handleInboundSync } from "../network/serverConnection/handlers/inboundSync";
import { state } from "../network/serverConnection/state";
import { PlayerSyncContext } from "../game/sync/PlayerSyncContext";
import { ClientState } from "../game/ClientState";
import { subscribePlayerSync } from "../network/ServerConnection";

// Reusing a player index must not retain the previous viewer's active-player list.
for (const id of [1, 26, 26, 1]) {
    const old = new PlayerSyncContext();
    old.setLocalIndex(id);
    old.activate(6, { x: 3080, y: 3524, level: 0 });
    old.flags[6] = 1;
    state.playerSyncContext = old;
    state.lastHandshake = { id };
    handleInboundSync({ type: "handshake", payload: { id, name: "controlled" } } as any);
    assert.notEqual(state.playerSyncContext, old);
    assert.equal(state.playerSyncContext!.isActive(6), false);
    assert.equal(state.playerSyncContext!.flags[6], 0);
}
console.log("player control bootstraps reset the viewer's sync state");

// The player's level becomes the main scene's plane, before anyone hears of the sync. A deck's own
// levels don't count.
{
    const heard: number[] = [];
    const unsubscribe = subscribePlayerSync(() => heard.push(ClientState.plane));
    const sync = (tile: { x: number; y: number; level: number }) => {
        const context = (state.playerSyncContext = new PlayerSyncContext());
        state.playerUpdateDecoder = { decode: () => (context.activate(5, tile), { updateBlocks: new Map() }) } as any;
        handleInboundSync({ type: "player_sync", payload: { baseX: 3200, baseY: 3200, localIndex: 5, packet: [0] } } as any);
    };
    ClientState.isWorldEntityTile = (x) => x > 6000;
    sync({ x: 3208, y: 3220, level: 2 });
    sync({ x: 6400, y: 100, level: 1 });
    sync({ x: 3208, y: 3220, level: 0 });
    assert.deepEqual(heard, [2, 2, 0]);
    ClientState.isWorldEntityTile = () => false;
    unsubscribe();
}
console.log("the player's level is the scene's plane");
