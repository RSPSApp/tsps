// Non-water lighting adapted from elvarg-web-client/draw/hdShaders.ts (117HD).
// See public/images/water/LICENSE-117HD.txt.
in vec3 v_hdPosition;
in vec3 v_hdNormal;
flat in highp uint v_hdSurfaceMaterial;
flat in float v_hdTerrain;
flat in int v_hdWorldEntity;
uniform bool u_hdEnabled;
uniform bool u_hdShadowPass;
uniform bool u_hdFastShadows;
uniform bool u_hdVanillaColorBanding;
uniform bool u_hdFlatShading;
uniform vec3 u_hdLightDirection;
uniform vec3 u_hdAmbient;
uniform vec3 u_hdDirectional;
uniform float u_hdSceneCausticsLayer;
uniform highp int u_hdShadingMode;
uniform vec3 u_hdFogColor;
uniform vec3 u_hdFog; // start, fully obscured distance in tiles, RLHD haze density
uniform vec4 u_hdFogBounds;
uniform vec3 u_hdGroundFog;
uniform vec4 u_hdGrading; // saturation, contrast, brightness, rim
uniform float u_hdSpecular;
uniform vec4 u_hdMaterialFeatures;
uniform mat4 u_hdShadowMatrix;
uniform sampler2D u_hdShadowMap;
uniform highp sampler2D u_hdMaterials;
uniform highp sampler2DArray u_hdTextures;
uniform highp sampler2DArray u_hdDetailTextures;
uniform float u_hdShadowStrength;
uniform vec4 u_hdShadowFeatures; // filter, transparency, terrain casters, roof casters
uniform int u_hdLightCount;
uniform vec4 u_hdLightPositions[16];
uniform vec4 u_hdLightColors[16];
uniform vec4 u_hdPlayerLight; // XYZ, radius in tiles
uniform vec4 u_hdPlayerLightParams; // strength, fade start as a fraction of radius
uniform highp sampler2D u_hdLightGrid;
uniform vec4 u_hdLightGridInfo; // world-tile origin x/z, indices per tile
uniform vec4 u_hdMist; // mist level (tiles, y down), strength, wind x, wind z (HdMist.ts)

#include "./hd-parallax.glsl";
#include "../../../render/shaders/includes/fog-height.glsl";

vec3 hdSaturation(vec3 color, float amount) {
    return mix(vec3(dot(color, vec3(0.299, 0.587, 0.114))), color, amount);
}

// RLHD scene_frag.glsl quantizes HSV value before lighting. The RGB ratio leaves hue and saturation unchanged.
vec3 hdVanillaBanding(vec3 color) {
    float value = max(color.r, max(color.g, color.b));
    return value > 0.0 ? color * (floor(value * 127.0) / 127.0 / value) : color;
}

vec3 hdCameraPosition() {
    return -transpose(mat3(u_viewMatrix)) * u_viewMatrix[3].xyz;
}

float hdAtmosphericFog(vec3 delta) {
    float distanceFog = clamp((length(delta.xz) - u_hdFog.y * 0.85) / (u_hdFog.y * 0.15), 0.0, 1.0);
    float hazeEnd = min(u_hdFog.y, 90.0);
    float hazeStart = 0.3 * (1.0 - clamp(u_hdFog.z / 1000.0, 0.0, 1.0)) * hazeEnd;
    float progress = max(length(delta * vec3(1.0, 0.5, 1.0)) - hazeStart, 0.0) / max(hazeEnd - hazeStart, 0.0078125);
    return max(distanceFog, 1.0 - exp(-progress * u_hdFog.z / 100.0));
}

float hdSceneEdgeFog(vec2 position, vec2 minEdge, vec2 maxEdge) {
    vec2 edgeDistance = min(position - minEdge, maxEdge - position);
    float nearest = min(edgeDistance.x, edgeDistance.y);
    float rounding = 1.5 * max(0.0, (nearest + 0.01758) / max(0.01758, max(edgeDistance.x, edgeDistance.y) + 0.01758));
    return 1.0 - clamp((nearest - rounding) / 5.0, 0.0, 1.0);
}

// A finite cap moves HD haze to the same player-centred ring as distance fog.
// Unlimited HD retains upstream's camera-relative atmosphere and scene edges.
float hdFogAmount(vec3 position) {
    if (u_hdFog.z <= 0.0 || u_hdFog.y <= 0.0) return 0.0;
    if (u_fogHeight > 0.0) {
        vec2 offset = position.xz - u_playerPos;
        // Extended map loading can end sooner than the ring's draw distance.
        float edgeFog = hdSceneEdgeFog(position.xz, u_hdFogBounds.xy, u_hdFogBounds.zw);
        float ringFog = hdAtmosphericFog(vec3(offset.x, 0.0, offset.y));
        return max(edgeFog, ringFog) * sceneFogHeight(position.y);
    }
    vec3 camera = hdCameraPosition();
    vec3 delta = position - camera;
    vec2 minEdge = max(u_hdFogBounds.xy, camera.xz - u_hdFog.y);
    vec2 maxEdge = min(u_hdFogBounds.zw, camera.xz + u_hdFog.y - 1.0);
    return max(hdSceneEdgeFog(position.xz, minEdge, maxEdge), hdAtmosphericFog(delta));
}

float hdMistHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float hdMistNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hdMistHash(i), hdMistHash(i + vec2(1.0, 0.0)), f.x),
        mix(hdMistHash(i + vec2(0.0, 1.0)), hdMistHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Low-lying mist: pools below the surrounding land's average height (u_hdMist.x, y grows
// downwards) and thickens with how far the view travels through it, so the ground nearby stays
// readable while a valley fills; drifts in banks with the wind. Mirrors hdMistWgsl.
float hdMistAmount(vec3 position) {
    if (u_hdMist.y <= 0.0) return 0.0;
    float low = smoothstep(u_hdMist.x - 1.0, u_hdMist.x + 2.0, position.y);
    float depth = 1.0 - exp(-length(position.xz - u_cameraPos) * 0.07);
    vec2 drift = position.xz * 0.07 + u_hdMist.zw * u_currentTime;
    float banks = hdMistNoise(drift) * 0.65 + hdMistNoise(drift * 2.3 + 17.0) * 0.35;
    // Clear around the player: none within 4 tiles, full by 14 (mirrored in hd-lighting.wgsl.ts).
    float clear = smoothstep(4.0, 14.0, length(position.xz - u_playerPos));
    return clamp(low * depth * clear * mix(0.4, 1.0, banks) * u_hdMist.y, 0.0, 1.0) * sceneFogHeight(position.y);
}

bool hdCastsShadow(float alpha) {
    if (u_hdFastShadows || u_hdShadowFeatures.y < 0.5) return alpha >= 0.5;
    float noise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    return alpha > noise;
}

float hdShadow(vec3 position, vec3 normal) {
    if (u_hdShadowStrength <= 0.0) return 1.0;
    ivec2 size = textureSize(u_hdShadowMap, 0);
    // Bias in the shadow map's own units (see hd-lighting.wgsl.ts): a texel's width in tiles
    // and depth per tile, from the ortho's x and z scales.
    mat4 m = u_hdShadowMatrix;
    float texelWorld = 2.0 / (float(size.x) * length(vec3(m[0].x, m[1].x, m[2].x)));
    float depthPerTile = 0.5 * length(vec3(m[0].z, m[1].z, m[2].z));
    float ndl = clamp(dot(normal, u_hdLightDirection), 0.0, 1.0);
    float sinAngle = sqrt(1.0 - ndl * ndl);
    vec4 projected = m * vec4(position + normal * (texelWorld * 1.5 * sinAngle), 1.0);
    vec3 p = projected.xyz / projected.w * 0.5 + 0.5;
    if (any(lessThan(p, vec3(0.0))) || any(greaterThan(p, vec3(1.0)))) return 1.0;
    float slope = min(sinAngle / max(ndl, 0.001), 4.0);
    float bias = (0.03 + texelWorld * 2.0 * slope) * depthPerTile;
    float shadow = hdFilteredShadow(p.xy * vec2(size), size, p.z - bias, int(u_hdShadowFeatures.x), gl_FragCoord.xy);
    float edge = min(min(p.x, 1.0 - p.x), min(p.y, 1.0 - p.y));
    return 1.0 - shadow * u_hdShadowStrength * smoothstep(0.0, 0.05, edge);
}

vec3 hdMappedNormal(vec3 normal, vec3 detail, vec3 dx, vec3 dy, vec2 ux, vec2 uy) {
    float determinant = ux.x * uy.y - ux.y * uy.x;
    if (abs(determinant) < 1e-8) return normal;
    vec3 tangent = (dx * uy.y - dy * ux.y) / determinant;
    vec3 bitangent = (dy * ux.x - dx * uy.x) / determinant;
    tangent -= normal * dot(normal, tangent);
    bitangent -= normal * dot(normal, bitangent);
    if (min(dot(tangent, tangent), dot(bitangent, bitangent)) < 1e-10) return normal;
    return normalize(normalize(tangent) * detail.x + normalize(bitangent) * detail.y + normal * detail.z);
}

// RLHD projects two drifting copies of its caustics map on world X/Z.
vec3 hdSceneDirectionalLight(vec3 position, vec2 dx, vec2 dy, float lightDotNormal) {
    vec4 caustics = u_hdSurfaceEnvironment[1];
    if (u_hdSceneCausticsLayer <= 0.0 || caustics.w <= 0.0 || lightDotNormal <= 0.0) return u_hdDirectional;
    vec2 uv = -position.xz / 12.8;
    vec2 drift = fract(u_currentTime / 231.0) * vec2(1.0, -2.0);
    vec2 flow1 = uv + fract(u_currentTime / 19.0) * vec2(1.0, -1.0) + drift;
    vec2 flow2 = uv * 1.25 + fract(u_currentTime / 37.0) * vec2(-1.0, 1.0) + drift;
    float pattern = min(
        textureGrad(u_hdTextures, vec3(flow1, u_hdSceneCausticsLayer), -dx / 12.8, -dy / 12.8).r,
        textureGrad(u_hdTextures, vec3(flow2, u_hdSceneCausticsLayer), -dx * (1.25 / 12.8), -dy * (1.25 / 12.8)).r
    );
    float strength = dot(u_hdDirectional, vec3(0.2126, 0.7152, 0.0722));
    return u_hdDirectional + caustics.rgb * (2.0 * pattern * caustics.w * lightDotNormal * pow(max(strength, 0.0), 1.5));
}

vec3 hdShade(vec3 surface, vec3 position, vec4 material, vec4 metadata, vec2 uv, float lightningStrength,
    vec3 groundNormal) {
    if ((int(metadata.y) & 4) != 0) return pow(pow(max(surface, vec3(0.0)), vec3(2.2)) * 6.0, vec3(1.0 / 2.2));
    if ((int(metadata.y) & 1) != 0) return surface;
    // Architecture/effects use face normals; actors and terrain interpolate
    // their own vertex normals to avoid visible triangle seams.
    vec3 dx = dFdx(position), dy = dFdy(position);
    // Derivatives stay outside the distance branch, including quads that cross
    // the detail boundary. Explicit gradients keep normal-map mip selection stable.
    vec2 ux = dFdx(uv), uy = dFdy(uv);
    vec3 faceNormal = cross(dx, dy);
    faceNormal *= inversesqrt(max(dot(faceNormal, faceNormal), 1e-12));
    vec3 camera = -(u_viewMatrix[3].xyz * mat3(u_viewMatrix));
    vec3 viewDir = normalize(camera - position);
    if (dot(faceNormal, viewDir) < 0.0) faceNormal = -faceNormal;
    vec3 normal = faceNormal;
    if (!u_hdFlatShading && dot(v_hdNormal, v_hdNormal) > 1e-8) {
        normal = normalize(v_hdNormal);
        // A smooth normal may point past the camera at a visible silhouette.
        // Flipping there makes lighting jump; orient using triangle facing.
        if (!gl_FrontFacing) normal = -normal;
    }
    vec2 offset = abs(position.xz - u_playerPos);
    float detail = 1.0 - smoothstep(24.0, 48.0, max(offset.x, offset.y));
    float shadow = detail > 0.0 ? mix(1.0, hdShadow(position, faceNormal), detail) : 1.0;
    if (u_hdMaterialFeatures.z > 0.5 && detail > 0.0) {
        if (groundNormal.z > 0.0) {
            normal = normalize(mix(normal, hdMappedNormal(normal, groundNormal, dx, dy, dx.xz, dy.xz), detail));
        } else if (metadata.x != 0.0 && metadata.z > 0.0) {
            // 117 HD maps encode signed tangent X/Y, with an unsigned normal Z.
            vec3 sampledNormal = textureGrad(u_hdTextures, vec3(uv, metadata.z), ux, uy).xyz;
            sampledNormal.xy = sampledNormal.xy * 2.0 - 1.0;
            normal = normalize(mix(normal, hdMappedNormal(normal, sampledNormal, dx, dy, ux, uy), detail));
        }
    }
    vec3 base = pow(max(surface, vec3(0.0)), vec3(2.2));
    int shadingMode = u_hdShadingMode & 3;
    float diffuse = shadingMode == 1 || shadingMode == 2 ? 0.7 : max(dot(normal, u_hdLightDirection), 0.0);
    vec3 directional = hdSceneDirectionalLight(position, dx.xz, dy.xz, diffuse);
    vec4 underglow = u_hdSurfaceEnvironment[2];
    vec3 ambient = u_hdAmbient + vec3(0.25 * max(-normal.y, 0.0) * lightningStrength)
        + underglow.rgb * (underglow.w * max(normal.y, 0.0));
    if (detail <= 0.0) {
        vec3 color = base * (ambient + directional * diffuse);
        color = hdSaturation(color, u_hdGrading.x);
        color = (color - 0.5) * u_hdGrading.y + 0.5;
        return pow(max(color * u_hdGrading.z, vec3(0.0)), vec3(1.0 / 2.2));
    }
    vec3 pointLight = vec3(0.0);
    bool tiled = u_hdLightGridInfo.z > 0.0;
    ivec2 tile = ivec2(floor(position.xz) - u_hdLightGridInfo.xy);
    int lightRow = 0;
    int lightCount = u_hdLightCount;
    if (tiled) {
        ivec2 gridSize = textureSize(u_hdLightGrid, 0);
        lightRow = gridSize.y - 1;
        bool tileVisible = !any(lessThan(tile, ivec2(0))) && !any(greaterThanEqual(tile, ivec2(gridSize.x / 3, lightRow)));
        lightCount = tileVisible ? int(u_hdLightGridInfo.z) : 0;
    }
    vec4 indices = vec4(0.0);
    for (int i = 0; i < 16; i++) {
        if (i >= lightCount) break;
        vec4 lightPos, lightColor;
        if (tiled) {
            if ((i & 3) == 0) indices = texelFetch(u_hdLightGrid, ivec2(tile.x * 3 + i / 4, tile.y), 0);
            int index = int(indices[i & 3]) - 1;
            if (index < 0) break;
            lightPos = texelFetch(u_hdLightGrid, ivec2(index * 2, lightRow), 0);
            lightColor = texelFetch(u_hdLightGrid, ivec2(index * 2 + 1, lightRow), 0);
        } else {
            lightPos = u_hdLightPositions[i];
            lightColor = u_hdLightColors[i];
        }
        vec3 delta = lightPos.xyz - position;
        float radius = lightPos.w;
        float distanceSquared = dot(delta, delta);
        // Most fragments lie outside each local light's radius.
        if (distanceSquared >= radius * radius) continue;
        float distance = max(sqrt(distanceSquared), 0.001);
        float attenuation = max(1.0 - distance / radius, 0.0);
        pointLight += lightColor.rgb * lightColor.w * attenuation * attenuation * max(dot(normal, delta / distance), 0.0);
    }
    if (u_hdPlayerLightParams.x > 0.0) {
        vec3 delta = u_hdPlayerLight.xyz - position;
        float distanceSquared = dot(delta, delta);
        float radius = u_hdPlayerLight.w;
        if (distanceSquared < radius * radius) {
            float distance = max(sqrt(distanceSquared), 0.001);
            float fade = 1.0 - smoothstep(radius * u_hdPlayerLightParams.y, radius, distance);
            // A small diffuse fill keeps vertical faces legible close to the light.
            float facing = 0.35 + 0.65 * max(dot(normal, delta / distance), 0.0);
            pointLight += vec3(u_hdPlayerLightParams.x * fade * facing);
        }
    }
    pointLight *= 1.1 * detail;
    float baseLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
    float additiveFloor = mix(0.035, 0.085, smoothstep(0.10, 0.45, baseLuma));
    vec3 color = base * (ambient + directional * diffuse * shadow + pointLight) + pointLight * additiveFloor;
    // Upstream gloss is a Phong exponent. A half-vector here spreads the
    // highlight across roofs and terrain, making dry materials look wet.
    if (material.x > 0.0 && diffuse > 0.0) {
        vec3 reflected = reflect(-u_hdLightDirection, normal);
        float specular = pow(max(dot(viewDir, reflected), 0.0), max(material.y, 1.0));
        color += directional * specular * material.x * u_hdSpecular * shadow * detail;
    }
    color += vec3(pow(1.0 - max(dot(normal, viewDir), 0.0), 2.0) * u_hdGrading.w);
    color = hdSaturation(color, u_hdGrading.x);
    color = (color - 0.5) * u_hdGrading.y + 0.5;
    return pow(max(color * u_hdGrading.z, vec3(0.0)), vec3(1.0 / 2.2));
}
