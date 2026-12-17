import assert from "node:assert/strict";
import { mat4, vec3 } from "gl-matrix";

const { WorldEntityAnimator } = require("../render/WorldEntityAnimator");
const { WorldEntity } = require("../game/worldview/WorldEntity");
const { updateWorldEntityMotion } = require("../render/render/worldEntityMotion");

// A boat's idle animation (the raft's is sequence 13424) pitches the hull a little and moves
// it up and down by a few model units. OSRS applies it about the hull centre before the
// heading (Scene.drawInternal). Applied after the view matrix it turns the hull about the
// camera, and the boat rises and sinks by an amount that grows with the camera's distance.
const FINE = 128;
const ENTITY = 3000;
const POSITION = { x: 3075, z: 2987 };
const CENTRE = 1204; // regionX * 8 + sizeX * 64 / 128

function place(orientation: number): any {
    const entity = new WorldEntity(ENTITY);
    entity.setPosition({ x: POSITION.x * FINE, y: 0, z: POSITION.z * FINE, orientation });
    const host: any = {
        worldEntityAnimator: new WorldEntityAnimator(undefined, undefined, undefined),
        worldEntityOverlays: new Map([
            [ENTITY, { configId: -1, regionX: 150, regionY: 150, sizeX: 8, sizeZ: 8 }],
        ]),
        osrsClient: {
            worldViewManager: { getWorldEntity: (id: number) => (id === ENTITY ? entity : undefined) },
        },
    };
    updateWorldEntityMotion(host);
    return host.worldEntityAnimator;
}

/** Where a deck point ends up in the world, through the shader's view-space transform. */
function drawn(animator: any, view: mat4, deck: [number, number, number]): vec3 {
    animator.compose(view as Float32Array);
    const inverse = mat4.invert(mat4.create(), view)!;
    const point = vec3.transformMat4(vec3.create(), deck, view);
    vec3.transformMat4(point, point, animator.getTransform(ENTITY));
    return vec3.transformMat4(point, point, inverse);
}

function camera(yaw: number, distance: number): mat4 {
    const cameraMatrix = mat4.create();
    mat4.translate(cameraMatrix, cameraMatrix, [POSITION.x, 0, POSITION.z]);
    mat4.rotateY(cameraMatrix, cameraMatrix, yaw);
    mat4.rotateZ(cameraMatrix, cameraMatrix, Math.PI);
    mat4.rotateX(cameraMatrix, cameraMatrix, 0.75);
    mat4.translate(cameraMatrix, cameraMatrix, [0, 0, distance]);
    return mat4.invert(mat4.create(), cameraMatrix)!;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

for (const direction of [-1, 1]) {
    // The extremes of the raft's idle loop: about 1.2 degrees of pitch, 5.12 model units.
    const pitch = (direction * Math.PI) / 150;
    const lift = (direction * 5.12) / FINE;
    const root = mat4.fromXRotation(mat4.create(), pitch);
    root[13] = lift;

    for (const orientation of [0, 512, 1300]) {
        const animator = place(orientation);
        animator.entities.set(ENTITY, { rootTransform: root });
        let bow: vec3 | undefined;
        for (const yaw of [0, Math.PI / 2, 2.4]) {
            for (const distance of [5, 25, 48]) {
                const view = camera(yaw, distance);
                const centre = drawn(animator, view, [CENTRE, 0, CENTRE]);
                assert.ok(
                    near(centre[0], POSITION.x) && near(centre[2], POSITION.z) && near(centre[1], lift),
                    `the hull centre only moves by the animation's lift (camera ${distance} away, got ${centre[1]})`,
                );
                // 1.5 tiles along the deck from the centre: it pitches about the centre, and
                // lands in the same place whatever the camera does.
                const point = drawn(animator, view, [CENTRE, 0, CENTRE + 1.5]);
                bow ??= point;
                assert.ok(vec3.distance(point, bow) < 1e-3, "the camera doesn't move the hull");
                assert.ok(Math.abs(point[1] - lift) > 0.01, "the bow pitches about the centre");
                assert.ok(Math.abs(point[1] - lift) < 0.05, "by the animation's angle only");
            }
        }
    }
}

// Without an idle animation the deck is only placed.
{
    const animator = place(512);
    const centre = drawn(animator, camera(1, 25), [CENTRE, 0, CENTRE]);
    assert.ok(near(centre[0], POSITION.x) && near(centre[1], 0) && near(centre[2], POSITION.z));
}

console.log("world entity idle pivot check passed");
