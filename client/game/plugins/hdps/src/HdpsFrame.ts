import { mat4 } from "gl-matrix";
import type { WebGLOsrsRenderer } from "../../../../render/WebGLOsrsRenderer";
import type { WebGPURenderer } from "../../../../render/webgpu/WebGPURenderer";
import { hdpsEnvironmentAt, hdpsEnvironmentRegion, hdpsNativeFog, hdpsPreviewSun, hdpsRgb, hdpsTitleSun, HDPS_NATIVE_BRIGHTNESS } from "./HdpsEnvironment";
import type { HdpsOptions } from "./HdpsConfig";
import type { HdpsLoginScreen } from "./HdpsLoginScreen";

/** HdpsUniforms: mat4, eight vec4s, and the scene feature flags. */
export const HDPS_UNIFORM_FLOATS = 52;
const HDOS_LOGIN_FOG_DISTANCE_TILES = 3 * 8;
const HDOS_LOGIN_SCENE_RADIUS_TILES = 6 * 8;

export function writeHdpsFrame(renderer: WebGLOsrsRenderer | WebGPURenderer, options: HdpsOptions,
    distance: number, output = new Float32Array(HDPS_UNIFORM_FLOATS)): Float32Array {
    const inverse = output.subarray(0, 16);
    mat4.invert(inverse, renderer.osrsClient.camera.viewMatrix);
    output.set([inverse[12], inverse[13], inverse[14], 0], 16);
    const [x, z] = renderer.playerPosUni;
    const client = renderer.osrsClient;
    const presentation = client.loginState?.presentation as HdpsLoginScreen | undefined;
    const liveLogin = presentation?.liveScene === true && !client.scenePreviewEnabled && !client.isLoggedIn();
    const titleTrack = liveLogin ? presentation.titleSceneTrack : undefined;
    const environment = hdpsEnvironmentAt(client.loadedCache, hdpsEnvironmentRegion(renderer, x, z));
    const light = hdpsRgb(environment.lightColor);
    const fog = hdpsRgb(environment.fogColor);
    let sun = environment.sun;
    if (titleTrack) sun = hdpsTitleSun(client.loadedCache, titleTrack);
    else if (client.scenePreviewEnabled && !client.isLoggedIn()) sun = hdpsPreviewSun(client.loadedCache, x, z);
    const length = Math.hypot(...sun);
    output.set([...sun.map(component => component / length), 0], 20);
    for (let channel = 0; channel < 3; channel++) {
        output[24 + channel] = options.lighting ? light[channel] * environment.ambient * HDPS_NATIVE_BRIGHTNESS * options.ambient : 1;
        output[28 + channel] = options.lighting ? light[channel] * environment.diffuse * options.diffuse : 0;
        output[32 + channel] = options.lighting ? light[channel] * environment.negativeDiffuse * options.reverseDiffuse : 0;
        output[36 + channel] = fog[channel];
    }
    output[39] = 1;
    output[27] = options.lighting ? 1 : 0;
    // Native cR.e defaults to three chunks; the title scene can extend to its six-chunk radius.
    const titleDistance = client.editorRenderDistance === undefined ? HDOS_LOGIN_FOG_DISTANCE_TILES : HDOS_LOGIN_SCENE_RADIUS_TILES;
    const nativeFog = hdpsNativeFog(environment, liveLogin ? Math.min(distance, titleDistance) : distance);
    output.set([options.reverseDiffuse, options.fogDensity * nativeFog.density, nativeFog.gradient, options.fog ? 1 : 0], 40);
    // The boundary fade still conceals unloaded scenery when haze is disabled.
    output.set([nativeFog.start, nativeFog.end, 0, 0], 44);
    // Explicit scenery overrides are rendered by the host once. Native title fog stays authored.
    const sceneryFog = !liveLogin && client.editorRenderDistance === undefined
        ? client.clientPlugins?.scenerySettings?.()?.fog : undefined;
    if (sceneryFog) {
        output[41] = output[43] = 0;
        output[44] = 0;
        output[45] = -1;
    }
    output[48] = 1;
    output[49] = options.water === false ? 0 : 1;
    return output;
}

/** CPU oracle for the two additive HDOS fog terms; useful at zero and extreme settings. */
export function hdpsFog(distance: number, start: number, end: number, density: number, enabled: boolean, gradient = 1): number {
    if (end < 0) return 0;
    const t = Math.max(0, Math.min(1, (distance - start) / Math.max(end - start, 0.01)));
    const boundary = t * t * (3 - 2 * t);
    const haze = enabled ? 1 - Math.exp(-Math.pow(Math.max(distance * density, 0), gradient)) : 0;
    return Math.max(0, Math.min(1, boundary + haze));
}
