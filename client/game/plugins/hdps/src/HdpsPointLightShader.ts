import { POINT_LIGHT_DATA_WIDTH, POINT_LIGHT_EDGE_MASKS, POINT_LIGHT_TILE_SIZE } from "./HdpsPointLights";
import { POINT_LIGHT_DATA_BINDING, POINT_LIGHT_TILE_BINDING } from "./HdpsPointLightResources";

const edgeMasks = POINT_LIGHT_EDGE_MASKS.map(mask => mask + "u").join(", ");
// Stabilize the tile lookup at exact scenery edges using the positive side.
// Light attenuation still uses the unshifted fragment position.
const sceneryTileEpsilon = "0.00390625";

export const HDPS_POINT_LIGHT_GLSL = `
uniform highp usampler2D u_hdpsPointLightTiles;
uniform highp sampler2D u_hdpsPointLightData;
uniform vec2 u_hdpsPointLightOrigin;
uniform bool u_hdpsPointLightsEnabled;
const uint hdpsPointLightEdgeMasks[6] = uint[6](${edgeMasks});

vec3 hdpsPointLight(vec3 position, vec3 normal, int plane, bool terrain) {
    if (!u_hdpsPointLightsEnabled || plane < 0 || plane > 3) return vec3(0.0);
    vec2 lookupPosition = position.xz;
#ifdef WORLD_GEOMETRY
    if (!terrain) lookupPosition += vec2(${sceneryTileEpsilon});
#endif
    ivec2 tile = ivec2(floor(lookupPosition) - u_hdpsPointLightOrigin);
    if (any(lessThan(tile, ivec2(0))) || any(greaterThanEqual(tile, ivec2(${POINT_LIGHT_TILE_SIZE})))) return vec3(0.0);
    uvec4 ids = texelFetch(u_hdpsPointLightTiles, ivec2(tile.x, tile.y + plane * ${POINT_LIGHT_TILE_SIZE}), 0);
    if (ids.x == 0u) return vec3(0.0);
    vec2 fraction = fract(position.xz);
    uint edge = uint(step(fraction.y, fraction.x) * 2.0 + step(fraction.y, 1.0 - fraction.x));
    vec3 unitNormal = normal * inversesqrt(max(dot(normal, normal), 1e-8));
    vec3 brightness = vec3(0.0);
    for (int slot = 0; slot < 4; ++slot) {
        uint lightId = ids[slot];
        if (lightId == 0u) break;
        if (terrain && (hdpsPointLightEdgeMasks[(lightId & 7u) - 1u] & (1u << edge)) == 0u) continue;
        int index = int(lightId >> 3u) * 2;
        ivec2 texel = ivec2(index % ${POINT_LIGHT_DATA_WIDTH}, index / ${POINT_LIGHT_DATA_WIDTH});
        vec4 source = texelFetch(u_hdpsPointLightData, texel, 0);
        vec3 color = texelFetch(u_hdpsPointLightData, texel + ivec2(1, 0), 0).rgb;
        vec3 delta = source.xyz - position;
        float distanceSquared = max(dot(delta, delta), 1e-8);
        vec3 direction = delta * inversesqrt(distanceSquared);
        if (terrain) {
            float attenuation = max(1.0 - distanceSquared / source.w, 0.0);
            float facing = max(dot(normal, direction), 0.0);
            brightness += min(color * min(attenuation * facing * 2.0, 1.0), vec3(1.0));
        } else {
            float facing = max(dot(unitNormal, direction), 0.0);
            vec3 contribution = color * (source.w / distanceSquared) * facing;
            brightness += contribution / max(1.0, length(contribution) / sqrt(3.0));
        }
    }
    return brightness;
}
`;

export const HDPS_POINT_LIGHT_WGSL = `
@group(1) @binding(${POINT_LIGHT_TILE_BINDING}) var u_hdpsPointLightTiles: texture_2d<u32>;
@group(1) @binding(${POINT_LIGHT_DATA_BINDING}) var u_hdpsPointLightData: texture_2d<f32>;
const hdpsPointLightEdgeMasks: array<u32, 6> = array<u32, 6>(${edgeMasks});

fn hdpsPointLight(position: vec3<f32>, normal: vec3<f32>, plane: i32, terrain: bool, world: bool) -> vec3<f32> {
    if (hd.u_hdpsPointLightsEnabled < 0.5 || plane < 0 || plane > 3) { return vec3<f32>(0.0); }
    let lookupPosition = position.xz + vec2<f32>(select(0.0, ${sceneryTileEpsilon}, world && !terrain));
    let tile = vec2<i32>(floor(lookupPosition) - hd.range.zw);
    if (any(tile < vec2<i32>(0)) || any(tile >= vec2<i32>(${POINT_LIGHT_TILE_SIZE}))) { return vec3<f32>(0.0); }
    let ids = textureLoad(u_hdpsPointLightTiles, vec2<i32>(tile.x, tile.y + plane * ${POINT_LIGHT_TILE_SIZE}), 0);
    if (ids.x == 0u) { return vec3<f32>(0.0); }
    let fraction = fract(position.xz);
    let edge = u32(step(fraction.y, fraction.x) * 2.0 + step(fraction.y, 1.0 - fraction.x));
    let unitNormal = normal * inverseSqrt(max(dot(normal, normal), 1e-8));
    var brightness = vec3<f32>(0.0);
    for (var slot = 0u; slot < 4u; slot++) {
        let packed = ids[slot];
        if (packed == 0u) { break; }
        if (terrain && (hdpsPointLightEdgeMasks[(packed & 7u) - 1u] & (1u << edge)) == 0u) { continue; }
        let index = i32(packed >> 3u) * 2;
        let texel = vec2<i32>(index % ${POINT_LIGHT_DATA_WIDTH}, index / ${POINT_LIGHT_DATA_WIDTH});
        let source = textureLoad(u_hdpsPointLightData, texel, 0);
        let color = textureLoad(u_hdpsPointLightData, texel + vec2<i32>(1, 0), 0).rgb;
        let delta = source.xyz - position;
        let distanceSquared = max(dot(delta, delta), 1e-8);
        let direction = delta * inverseSqrt(distanceSquared);
        if (terrain) {
            let attenuation = max(1.0 - distanceSquared / source.w, 0.0);
            let facing = max(dot(normal, direction), 0.0);
            brightness += min(color * min(attenuation * facing * 2.0, 1.0), vec3<f32>(1.0));
        } else {
            let facing = max(dot(unitNormal, direction), 0.0);
            let contribution = color * (source.w / distanceSquared) * facing;
            brightness += contribution / max(1.0, length(contribution) / sqrt(3.0));
        }
    }
    return brightness;
}
`;
