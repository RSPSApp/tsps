import type { OsrsClient } from "../../../game/OsrsClient";
import { playerFootprint } from "../../../game/scene/ActorFootprint";
import { playerHeightOffset } from "../../../game/scene/ActorHeight";
import { sampleActorStandingHeightForWorldTile } from "../../../game/scene/BridgeHeightSampler";
import { RS_TO_RADIANS } from "../../../rs/MathConstants";
import { PlayerPoseGeometry } from "../../webgpu/actors/actorPlayers";
import type { WebGLOsrsRendererHost } from "../hostInterface";

/** Poses models only, for either renderer: nothing is uploaded. */
const posers = new WeakMap<OsrsClient, PlayerPoseGeometry>();

/** A player's model as it stands in the scene now, for its outline. */
export function buildPlayerModelHighlightTriangles(host: WebGLOsrsRendererHost, pid: number): ReadonlyArray<readonly [number, number, number]> | undefined {
    const client = host.osrsClient;
    const { playerEcs } = client;
    if (playerEcs.getIsHidden(pid)) return undefined;
    let poser = posers.get(client);
    if (!poser) posers.set(client, poser = new PlayerPoseGeometry(client, new Map(), new Set(), () => {}));
    const model = poser.model(pid);
    if (!model) return undefined;
    const sceneX = playerEcs.getX(pid);
    const sceneZ = playerEcs.getY(pid);
    let baseY = sampleActorStandingHeightForWorldTile(host.mapManager, sceneX / 128, sceneZ / 128, playerEcs.getLevel(pid), playerFootprint(playerEcs, pid)).height
        - playerHeightOffset(playerEcs, client.seqTypeLoader, pid) / 128;
    if (playerEcs.getWorldViewId(pid) >= 0) baseY += host.getWorldEntityDeckHeight(0, 0) / 128;
    const angle = playerEcs.getRotation(pid) * RS_TO_RADIANS;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return host.buildModelTrianglePoints(model, (i) => ({
        x: (sceneX + model.verticesX[i] * cos + model.verticesZ[i] * sin) / 128,
        y: baseY + model.verticesY[i] / 128,
        z: (sceneZ - model.verticesX[i] * sin + model.verticesZ[i] * cos) / 128,
    }));
}
