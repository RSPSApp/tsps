import assert from "node:assert/strict";

import { ClientPacketId } from "../common/packets/ClientPacketId";
import { ClientState } from "../game/ClientState";
import { ClientPacket, getPacketWriter } from "../network/packet";
import { state } from "../network/serverConnection/state";
import { CLICK_X, CLICK_Y, clickScene } from "./clickScene";

// Where the scene has no tile, such as the black void around the Varrock West Bank basement,
// "Walk here" has nowhere to walk, so nothing is sent (#778). A left click used to fall back to
// tile (0,0) and send INTERACT_STOP with it, and Walk here from the menu sent INTERACT_STOP
// alone, so a click on the void stopped the player's movement and combat.

const TILE = { tileX: 3190, tileY: 9834, plane: 0 };
const NO_DESTINATION = -1;

/** Choose "Walk here" in the open menu as the Choose Option overlay does: through its own onClick. */
function chooseWalkHere(menu: any): void {
    assert.equal(menu?.open, true, "the right click opens the menu");
    const options = menu.entries.map((entry: any) => entry.option);
    assert.deepEqual(options, ["Walk here", "Cancel"], "an empty tile or the void offers Walk here and Cancel");
    menu.entries[0].onClick(CLICK_X, CLICK_Y, { source: "menu", closeMenu() {} });
}

// Every packet goes out through one recording socket: game packets through the writer's batch,
// client messages such as INTERACT_STOP through the connection's own send.
const sent: Uint8Array[] = [];
const socket: any = { readyState: WebSocket.OPEN, send: (bytes: Uint8Array) => sent.push(Uint8Array.from(bytes)) };
const writer = getPacketWriter();

/** Runs `act` and returns the opcode each send began with, after flushing queued game packets. */
function opcodesSentBy(act: () => void): number[] {
    sent.length = 0;
    ClientState.destinationWorldX = NO_DESTINATION;
    ClientState.destinationWorldY = NO_DESTINATION;
    act();
    writer.flush();
    return sent.map((bytes) => bytes[0]);
}

const previous = {
    baseX: ClientState.baseX, baseY: ClientState.baseY,
    destinationWorldX: ClientState.destinationWorldX, destinationWorldY: ClientState.destinationWorldY,
};
const previousSocket = state.socket;
Object.assign(ClientState, { baseX: 3152, baseY: 9792 });
state.socket = socket;
writer.setSocket(socket);
try {
    const walk = [ClientPacketId.INTERACT_STOP, ClientPacket.MOVE_GAMECLICK];

    // A tile under the click: the walk and its INTERACT_STOP, so the recorder sees both kinds.
    assert.deepEqual(opcodesSentBy(() => clickScene("left", TILE)), walk, "a left click on a tile walks there");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [TILE.tileX, TILE.tileY]);
    assert.deepEqual(opcodesSentBy(() => chooseWalkHere(clickScene("right", TILE).menu)), walk,
        "Walk here from the menu walks to the tile");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [TILE.tileX, TILE.tileY]);

    // No tile under the click: nothing at all.
    assert.deepEqual(opcodesSentBy(() => clickScene("left", undefined)), [],
        "a left click on the void sends no walk and no INTERACT_STOP");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [NO_DESTINATION, NO_DESTINATION],
        "and sets no destination flag");
    assert.deepEqual(opcodesSentBy(() => chooseWalkHere(clickScene("right", undefined).menu)), [],
        "Walk here on the void from the menu sends no walk and no INTERACT_STOP");
    assert.deepEqual([ClientState.destinationWorldX, ClientState.destinationWorldY], [NO_DESTINATION, NO_DESTINATION]);
} finally {
    writer.clearBuffer();
    writer.setSocket(null);
    state.socket = previousSocket;
    Object.assign(ClientState, previous);
}

console.log("void click walk: ok");
