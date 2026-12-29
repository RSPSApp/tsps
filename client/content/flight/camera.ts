import { onDeck, standingAt } from "../Game";
import { asideOf, BESIDE, flightOf, riderUp, tumbleOf } from "./Flight";

/** The part of the step into or out of the saddle that the camera still has to make after a second. */
const LEFT = 0.03;
let saddle = 0;
let last = 0;

/**
 * Lets the camera follow the rider in the air: it looks a fixed distance above the ground, so that distance grows for this frame. It
 * goes along with a climb, from the tile beside the mount to the saddle or back, so it is already there when the rider stands on that tile.
 */
export function followFlight(host: any, index: number | undefined, view: number, follow: () => void): void {
    const client = host.osrsClient;
    const now = performance.now();
    const left = Math.pow(LEFT, Math.min(0.1, (now - last) / 1000));
    last = now;
    const flight = index === undefined || client.getCameraTargetPosition() ? undefined : flightOf(view);
    const players = client.playerEcs;
    const falls = flight && tumbleOf(host, index!);
    const aside = falls ? falls.aside : flight ? asideOf(players, index!) : 0;
    const at = flight && onDeck(host, view, players.getX(index) + aside, players.getY(index));
    const climbed = 1 - aside / BESIDE;
    const wanted = flight && at && !falls ? riderUp(client, index!) * climbed : 0;
    saddle = wanted + (saddle - wanted) * left;
    if (!at && saddle < 0.01) return follow();
    let raised = saddle;
    if (falls && at) raised = falls.up - standingAt(host, at.x / 128, at.y / 128);
    else if (flight && at) raised += (flight.up - standingAt(host, at.x / 128, at.y / 128)) * climbed;
    const before = client.camFollowHeight;
    client.camFollowHeight = before + Math.round(raised * 128);
    if (at) client.getCameraTargetPosition = () => ({ x: at.x, y: at.y, level: 0 });
    try {
        follow();
    } finally {
        client.camFollowHeight = before;
        delete client.getCameraTargetPosition;
    }
}
