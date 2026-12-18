const SCENERY_HSL_LIGHTNESS = [0, 127] as const;
const ACTOR_HSL_LIGHTNESS = [2, 126] as const;

/** Native FTW.z allows the full HSL range when the model has FY0's scenery flag. */
export function hdpsAmbientHsl(hsl: number, ambient: number, scenery: boolean): number {
    const [min, max] = scenery ? SCENERY_HSL_LIGHTNESS : ACTOR_HSL_LIGHTNESS;
    return (hsl & 65408) | Math.max(min, Math.min(max, ((hsl & 127) * ambient) >> 7));
}

/** Decode the browser's shared octahedral actor-normal word, independent of a lighting plugin. */
export const HDPS_STATIC_NORMAL_GLSL = `
vec3 hdpsNativeNormal(uint word) {
    uvec3 components = uvec3(word, word >> 9u, word >> 18u);
    vec3 magnitude = vec3(components & 255u) * (exp2(float(word >> 27u) - 15.0) / 255.0);
    return magnitude * mix(vec3(1.0), vec3(-1.0), notEqual(components & 256u, uvec3(0)));
}
int hdpsAmbientHsl(int hsl, int ambient, bool scenery) {
    int minimum = scenery ? ${SCENERY_HSL_LIGHTNESS[0]} : ${ACTOR_HSL_LIGHTNESS[0]};
    int maximum = scenery ? ${SCENERY_HSL_LIGHTNESS[1]} : ${ACTOR_HSL_LIGHTNESS[1]};
    return (hsl & 65408) | clamp(((hsl & 127) * ambient) >> 7, minimum, maximum);
}`;

export const HDPS_STATIC_NORMAL_WGSL = `
fn hdpsNativeNormal(word: u32) -> vec3<f32> {
    let packed = vec3<u32>(word, word >> 9u, word >> 18u);
    let magnitude = vec3<f32>(packed & vec3<u32>(255u)) * (exp2(f32(word >> 27u) - 15.0) / 255.0);
    return magnitude * select(vec3<f32>(1.0), vec3<f32>(-1.0), (packed & vec3<u32>(256u)) != vec3<u32>(0u));
}
fn hdpsAmbientHsl(hsl: i32, ambient: i32, scenery: bool) -> i32 {
    let minimum = select(${ACTOR_HSL_LIGHTNESS[0]}, ${SCENERY_HSL_LIGHTNESS[0]}, scenery);
    let maximum = select(${ACTOR_HSL_LIGHTNESS[1]}, ${SCENERY_HSL_LIGHTNESS[1]}, scenery);
    return (hsl & 65408) | clamp(((hsl & 127) * ambient) >> 7, minimum, maximum);
}`;

export const HDPS_ACTOR_NORMAL_GLSL = `
vec3 hdpsActorNormal(uint word) {
    vec2 oct = (vec2(float((word >> 16u) & 255u), float(word >> 24u)) - 128.0) / 127.0;
    vec3 n = vec3(oct, 1.0 - abs(oct.x) - abs(oct.y));
    if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(n.xy, vec2(0.0)));
    return normalize(n);
}
vec3 hdpsTransformNativeNormal(vec3 normal, mat3 linear) {
    float magnitudeSquared = dot(normal, normal);
    float matrixDeterminant = determinant(linear);
    if (magnitudeSquared == 0.0 || abs(matrixDeterminant) < 1e-20) return vec3(0.0);
    vec3 transformed = transpose(inverse(linear)) * normal;
    float transformedSquared = dot(transformed, transformed);
    if (transformedSquared < 1e-20 || isnan(transformedSquared) || isinf(transformedSquared)) return vec3(0.0);
    return transformed * sqrt(magnitudeSquared / transformedSquared);
}`;

export const HDPS_TERRAIN_NORMAL_GLSL = `
float hdpsHeight(ivec2 tile, uint plane) {
    ivec2 size = textureSize(u_heightMap, 0).xy;
    return float(texelFetch(u_heightMap, ivec3(clamp(tile + u_sceneBorderSize, ivec2(0), size - 1), int(plane)), 0).r) * 8.0;
}
vec3 hdpsCornerNormal(ivec2 p, uint plane) {
    return normalize(vec3(hdpsHeight(p - ivec2(1, 0), plane) - hdpsHeight(p + ivec2(1, 0), plane),
        -256.0, hdpsHeight(p - ivec2(0, 1), plane) - hdpsHeight(p + ivec2(0, 1), plane)));
}
vec3 hdpsTerrainNormal(vec2 position, uint plane) {
    ivec2 p = ivec2(floor(position));
    vec2 f = fract(position);
    return normalize(mix(mix(hdpsCornerNormal(p, plane), hdpsCornerNormal(p + ivec2(1, 0), plane), f.x),
        mix(hdpsCornerNormal(p + ivec2(0, 1), plane), hdpsCornerNormal(p + ivec2(1, 1), plane), f.x), f.y));
}`;

export const HDPS_NORMALS_WGSL = `
fn hdpsActorNormal(word: u32) -> vec3<f32> {
    let oct = (vec2<f32>(f32((word >> 16u) & 255u), f32(word >> 24u)) - 128.0) / 127.0;
    var n = vec3<f32>(oct, 1.0 - abs(oct.x) - abs(oct.y));
    if (n.z < 0.0) { n = vec3<f32>((1.0 - abs(n.yx)) * select(vec2<f32>(-1.0), vec2<f32>(1.0), n.xy >= vec2<f32>(0.0)), n.z); }
    return normalize(n);
}
fn hdpsActorWorldNormal(normal: vec3<f32>, rotation: u32) -> vec3<f32> {
    let rotated = glslRowMul(vec4<f32>(normal, 0.0), rotationY(f32(rotation) * RS_TO_RADIANS)).xyz;
    let matrix = hd.u_hdInverseView * actorU.u_worldEntityTransform * scene.u_viewMatrix;
    return mat3x3<f32>(matrix[0].xyz, matrix[1].xyz, matrix[2].xyz) * rotated;
}
fn hdpsTransformNativeNormal(normal: vec3<f32>, linear: mat3x3<f32>) -> vec3<f32> {
    let magnitudeSquared = dot(normal, normal);
    let cofactors = mat3x3<f32>(cross(linear[1], linear[2]), cross(linear[2], linear[0]), cross(linear[0], linear[1]));
    let determinant = dot(linear[0], cofactors[0]);
    if (magnitudeSquared == 0.0 || abs(determinant) < 1e-20) { return vec3<f32>(0.0); }
    let transformed = (cofactors * normal) / determinant;
    let transformedSquared = dot(transformed, transformed);
    if (transformedSquared < 1e-20 || transformedSquared > 3.4e38) { return vec3<f32>(0.0); }
    return transformed * sqrt(magnitudeSquared / transformedSquared);
}
fn hdpsNativeActorWorldNormal(normal: vec3<f32>, rotation: u32, pose: mat3x3<f32>) -> vec3<f32> {
    let world = hd.u_hdInverseView * actorU.u_worldEntityTransform * scene.u_viewMatrix;
    let turn = transpose(rotationY(f32(rotation) * RS_TO_RADIANS));
    let linear = mat3x3<f32>(world[0].xyz, world[1].xyz, world[2].xyz) * mat3x3<f32>(turn[0].xyz, turn[1].xyz, turn[2].xyz) * pose;
    return hdpsTransformNativeNormal(normal, linear);
}`;

export const HDPS_TERRAIN_NORMAL_WGSL = `
fn hdpsHeight(tile: vec2<i32>, plane: u32) -> f32 {
    let size = vec2<i32>(textureDimensions(u_mapHeightMap, 0));
    let p = clamp(tile + vec2<i32>(mapU.u_sceneBorderSize), vec2<i32>(0), size - vec2<i32>(1));
    return f32(textureLoad(u_mapHeightMap, p, i32(plane), 0).r) * 8.0;
}
fn hdpsCornerNormal(p: vec2<i32>, plane: u32) -> vec3<f32> {
    return normalize(vec3<f32>(hdpsHeight(p - vec2<i32>(1, 0), plane) - hdpsHeight(p + vec2<i32>(1, 0), plane),
        -256.0, hdpsHeight(p - vec2<i32>(0, 1), plane) - hdpsHeight(p + vec2<i32>(0, 1), plane)));
}
fn hdpsTerrainNormal(position: vec2<f32>, plane: u32) -> vec3<f32> {
    let p = vec2<i32>(floor(position));
    let f = fract(position);
    return normalize(mix(mix(hdpsCornerNormal(p, plane), hdpsCornerNormal(p + vec2<i32>(1, 0), plane), f.x),
        mix(hdpsCornerNormal(p + vec2<i32>(0, 1), plane), hdpsCornerNormal(p + vec2<i32>(1, 1), plane), f.x), f.y));
}`;
