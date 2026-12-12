/** Native vI.r cube generation, including the integer truncation before halving. */
export function hdpsSpecularTexel(face: number, x: number, y: number, argument: number): number {
    const power = [0, 96, 36, 12][argument];
    if (!power || face < 0 || face > 5 || x < 0 || x > 63 || y < 0 || y > 63) return 0;
    const u = x / 32 - 1, v = y / 32 - 1;
    const z = [-u, u, v, -v, 1, -1][face] / Math.sqrt(u * u + v * v + 1);
    return z <= 0 ? 0 : Math.floor(Math.floor(Math.pow(z, power) * 255) / 2);
}

/** Bilinear sampling of native 64px lobes, without allocating three cube textures. */
export const HDPS_SPECULAR_GLSL = `
float hdpsSpecularTexel(int face, ivec2 pixel, float power) {
    vec2 uv = vec2(clamp(pixel, ivec2(0), ivec2(63))) / 32.0 - 1.0;
    float z = face == 0 ? -uv.x : face == 1 ? uv.x : face == 2 ? uv.y : face == 3 ? -uv.y : face == 4 ? 1.0 : -1.0;
    z *= inversesqrt(dot(uv, uv) + 1.0);
    return floor(floor(pow(max(z, 0.0), power) * 255.0) / 2.0) / 255.0;
}
float hdpsSpecular(vec3 normal, int argument) {
    if (argument < 1 || argument > 3) return 0.0;
    // vI.D: inverse-transpose the camera transform, then rotate its Y/Z rows +22.5 degrees.
    vec3 viewNormal = mat3(u_viewMatrix) * normal;
    const float c = 0.9238795325;
    const float s = 0.3826834324;
    vec3 direction = vec3(viewNormal.x, c * viewNormal.y - s * viewNormal.z, s * viewNormal.y + c * viewNormal.z);
    vec3 magnitude = abs(direction);
    if (max(magnitude.x, max(magnitude.y, magnitude.z)) < 1e-8) return 0.0;
    int face;
    vec2 uv;
    if (magnitude.x >= magnitude.y && magnitude.x >= magnitude.z) {
        face = direction.x >= 0.0 ? 0 : 1;
        uv = vec2(direction.x >= 0.0 ? -direction.z : direction.z, -direction.y) / magnitude.x;
    } else if (magnitude.y >= magnitude.z) {
        face = direction.y >= 0.0 ? 2 : 3;
        uv = vec2(direction.x, direction.y >= 0.0 ? direction.z : -direction.z) / magnitude.y;
    } else {
        face = direction.z >= 0.0 ? 4 : 5;
        uv = vec2(direction.z >= 0.0 ? direction.x : -direction.x, -direction.y) / magnitude.z;
    }
    vec2 pixel = (uv + 1.0) * 32.0 - 0.5;
    ivec2 lo = ivec2(floor(pixel));
    vec2 weight = fract(pixel);
    float power = argument == 1 ? 96.0 : argument == 2 ? 36.0 : 12.0;
    return mix(mix(hdpsSpecularTexel(face, lo, power), hdpsSpecularTexel(face, lo + ivec2(1, 0), power), weight.x),
        mix(hdpsSpecularTexel(face, lo + ivec2(0, 1), power), hdpsSpecularTexel(face, lo + ivec2(1), power), weight.x), weight.y);
}
`;

export const HDPS_SPECULAR_WGSL = `
fn hdpsSpecularTexel(face: i32, pixel: vec2<i32>, power: f32) -> f32 {
    let uv = vec2<f32>(clamp(pixel, vec2<i32>(0), vec2<i32>(63))) / 32.0 - 1.0;
    var z = -1.0;
    switch face {
        case 0: { z = -uv.x; } case 1: { z = uv.x; }
        case 2: { z = uv.y; } case 3: { z = -uv.y; } case 4: { z = 1.0; } default: {}
    }
    z *= inverseSqrt(dot(uv, uv) + 1.0);
    return floor(floor(pow(max(z, 0.0), power) * 255.0) / 2.0) / 255.0;
}
fn hdpsSpecular(normal: vec3<f32>, argument: i32) -> f32 {
    if (argument < 1 || argument > 3) { return 0.0; }
    let viewNormal = mat3x3<f32>(scene.u_viewMatrix[0].xyz, scene.u_viewMatrix[1].xyz, scene.u_viewMatrix[2].xyz) * normal;
    let c = 0.9238795325;
    let s = 0.3826834324;
    let direction = vec3<f32>(viewNormal.x, c * viewNormal.y - s * viewNormal.z, s * viewNormal.y + c * viewNormal.z);
    let magnitude = abs(direction);
    if (max(magnitude.x, max(magnitude.y, magnitude.z)) < 1e-8) { return 0.0; }
    var face: i32;
    var uv: vec2<f32>;
    if (magnitude.x >= magnitude.y && magnitude.x >= magnitude.z) {
        face = select(1, 0, direction.x >= 0.0);
        uv = vec2<f32>(select(direction.z, -direction.z, direction.x >= 0.0), -direction.y) / magnitude.x;
    } else if (magnitude.y >= magnitude.z) {
        face = select(3, 2, direction.y >= 0.0);
        uv = vec2<f32>(direction.x, select(-direction.z, direction.z, direction.y >= 0.0)) / magnitude.y;
    } else {
        face = select(5, 4, direction.z >= 0.0);
        uv = vec2<f32>(select(-direction.x, direction.x, direction.z >= 0.0), -direction.y) / magnitude.z;
    }
    let pixel = (uv + 1.0) * 32.0 - 0.5;
    let lo = vec2<i32>(floor(pixel));
    let weight = fract(pixel);
    let power = select(select(12.0, 36.0, argument == 2), 96.0, argument == 1);
    return mix(mix(hdpsSpecularTexel(face, lo, power), hdpsSpecularTexel(face, lo + vec2<i32>(1, 0), power), weight.x),
        mix(hdpsSpecularTexel(face, lo + vec2<i32>(0, 1), power), hdpsSpecularTexel(face, lo + vec2<i32>(1), power), weight.x), weight.y);
}
`;
