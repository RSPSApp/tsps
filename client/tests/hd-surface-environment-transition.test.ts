import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_ENVIRONMENT } from "../game/plugins/hd/HdEnvironment";
import { HdSurfaceEnvironmentTransition } from "../game/plugins/hd/HdSurfaceEnvironmentTransition";

const standing = { x: 3200, z: 3200, useLighting: true, fixedSun: false };
const clear = { ...DEFAULT_ENVIRONMENT, groundFogStart: -128, groundFogEnd: -512, groundFogOpacity: 0 };
const colored = {
    ...clear,
    waterColor: [0.5, 0, 1],
    waterCausticsColor: [0, 1, 1],
    waterCausticsStrength: 3,
    underglowColor: [1, 1, 0],
    underglowStrength: 2,
    groundFogStart: -384,
    groundFogEnd: -1024,
    groundFogOpacity: 1,
};

test("surface values follow the three-second eased transition with linear water tint", () => {
    const transition = new HdSurfaceEnvironmentTransition();
    const update = (time: number, environment = colored) => transition.update(environment, { ...standing, now: time });
    update(0, clear);
    update(100);
    assert.deepEqual([...transition.surface], [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0]);
    assert.deepEqual([...transition.groundFog], [-1, -4, 0]);
    update(850); // 25% of the transition time, 15.625% eased.
    assert.equal(transition.surface[3], 0.15625);
    update(1600);
    const linearRed = ((0.5 + 0.055) / 1.055) ** 2.4;
    assert.deepEqual(transition.surface, Float32Array.of(linearRed / 2, 0, 0.5, 0.5, 0.5, 1, 1, 2, 0.5, 0.5, 0, 1));
    assert.deepEqual([...transition.groundFog], [-2, -6, 0.5]);
    update(3100);
    assert.deepEqual(transition.surface, Float32Array.of(linearRed, 0, 1, 1, 0, 1, 1, 3, 1, 1, 0, 2));
    assert.deepEqual([...transition.groundFog], [-3, -8, 1]);
});

test("an interrupted transition starts from the displayed values", () => {
    const transition = new HdSurfaceEnvironmentTransition();
    transition.update(clear, { ...standing, now: 0 });
    transition.update(colored, { ...standing, now: 100 });
    transition.update(colored, { ...standing, now: 1600 });
    const halfway = transition.surface.slice();
    transition.update(clear, { ...standing, now: 1600 });
    assert.deepEqual(transition.surface, halfway);
    assert.equal(transition.groundFog[2], 0.5);
    transition.update(clear, { ...standing, now: 3100 });
    assert.equal(transition.surface[3], 0.25);
    assert.equal(transition.groundFog[2], 0.25);
    transition.update(clear, { ...standing, now: 4600 });
    assert.equal(transition.surface[3], 0);
    assert.equal(transition.groundFog[2], 0);
});

test("profile snaps follow reload, fixed sun, instant areas and distant moves", () => {
    const transition = new HdSurfaceEnvironmentTransition();
    transition.update(colored, { ...standing, now: 0 });
    assert.equal(transition.surface[3], 1);
    transition.update(colored, { ...standing, now: 1, useLighting: false });
    assert.equal(transition.surface[7], 1);
    assert.equal(transition.surface[11], 0);
    assert.equal(transition.groundFog[2], 1);

    transition.update(clear, { ...standing, now: 2, fixedSun: true });
    assert.equal(transition.groundFog[2], 0);
    transition.update(colored, { ...standing, now: 3, fixedSun: true, instantTransition: true });
    assert.equal(transition.groundFog[2], 1);
    transition.update(clear, { ...standing, now: 4, fixedSun: true });
    assert.equal(transition.groundFog[2], 0);
    transition.update(colored, { ...standing, now: 5, fixedSun: true, x: standing.x + 41 });
    assert.equal(transition.groundFog[2], 1);

    transition.reset();
    transition.update(clear, { ...standing, now: 6 });
    assert.equal(transition.surface[3], 0);
    assert.equal(transition.groundFog[2], 0);
});
