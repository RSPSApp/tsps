uniform int u_sceneBorderSize;
const int tileSize = 128;

int getTileHeight(int x, int z, uint plane) {
    return texelFetch(u_heightMap, ivec3(u_sceneBorderSize + x, u_sceneBorderSize + z, plane), 0).r * 8;
}

// Height interpolation that matches the terrain mesh surface.
//
// The terrain is triangulated per-tile along one of two diagonals depending
// on tile shape/rotation. Since that data isn't available in the shader we
// compute the height for BOTH possible diagonal splits and take the maximum.
// This guarantees objects sit at or above the rendered terrain surface
// regardless of the actual diagonal — a small upward bias on mismatched
// tiles is far less noticeable than clipping underground.
float getHeightInterp(vec2 pos, uint plane) {
    vec2 tilePos = pos / float(tileSize);
    ivec2 tile = ivec2(floor(tilePos));
    vec2 offset = fract(tilePos);
    float hSW = float(getTileHeight(tile.x, tile.y, plane));
    float hSE = float(getTileHeight(tile.x + 1, tile.y, plane));
    float hNW = float(getTileHeight(tile.x, tile.y + 1, plane));
    float hNE = float(getTileHeight(tile.x + 1, tile.y + 1, plane));

    // SE-NW diagonal (offset.x + offset.y = 1)
    // Keep fractional terrain heights between vertices.
    float h0;
    if (offset.x + offset.y <= 1.0) {
        h0 = hSW + (hSE - hSW) * offset.x + (hNW - hSW) * offset.y;
    } else {
        h0 = hNE + (hNW - hNE) * (1.0 - offset.x) + (hSE - hNE) * (1.0 - offset.y);
    }

    // SW-NE diagonal (offset.x = offset.y)
    float h1;
    if (offset.x <= offset.y) {
        h1 = hSW + (hNW - hSW) * offset.y + (hNE - hNW) * offset.x;
    } else {
        h1 = hSW + (hSE - hSW) * offset.x + (hNE - hSE) * offset.y;
    }

    return max(h0, h1);
}

// A tile's surface entry (TileSurface.ts), stored behind the four height layers: the kind in the
// low byte, TILE_SURFACE_WATER (0x100) on a water floor.
int getTileSurfaceEntry(int x, int z, uint plane) {
    return texelFetch(u_heightMap, ivec3(u_sceneBorderSize + x, u_sceneBorderSize + z, plane + 4u), 0).r;
}

// A tile's surface kind (TileSurface.ts).
int getTileSurface(int x, int z, uint plane) {
    return getTileSurfaceEntry(x, z, plane) & 0xFF;
}

// Whether the floor under a local x/z (units) is water (TileSurface.ts TILE_SURFACE_WATER).
bool isWaterFloor(vec2 xz, uint plane) {
    ivec2 tile = ivec2(floor(xz / 128.0));
    return (getTileSurfaceEntry(tile.x, tile.y, plane) & 0x100) != 0;
}

// The ground of one tile at `offset` (0-1 across it), from its corners (SW, SE, NW, NE), as the
// native getTileHeight: on a plain tile the two triangles it is drawn with (split south-east to
// north-west), otherwise the smooth blend of its four corners.
float actorTileHeight(vec4 h, int surface, vec2 offset) {
    if (surface == 1) {
        return offset.x + offset.y <= 1.0
            ? h.x + (h.y - h.x) * offset.x + (h.z - h.x) * offset.y
            : h.w + (h.z - h.w) * (1.0 - offset.x) + (h.y - h.w) * (1.0 - offset.y);
    }
    return mix(mix(h.x, h.y, offset.x), mix(h.z, h.w, offset.x), offset.y);
}

vec4 getTileCornerHeights(ivec2 tile, uint plane) {
    return vec4(
        float(getTileHeight(tile.x, tile.y, plane)),
        float(getTileHeight(tile.x + 1, tile.y, plane)),
        float(getTileHeight(tile.x, tile.y + 1, plane)),
        float(getTileHeight(tile.x + 1, tile.y + 1, plane)));
}

// The ground under one point, for an actor.
float getActorHeightInterp(vec2 pos, uint plane) {
    vec2 tilePos = pos / float(tileSize);
    ivec2 tile = ivec2(floor(tilePos));
    return actorTileHeight(getTileCornerHeights(tile, plane), getTileSurface(tile.x, tile.y, plane), fract(tilePos));
}

// Where an actor stands, as the native getMinTileHeightInRadius: on the highest ground under
// its footprint. That is its centre, the four points `halfSize` units out on each diagonal, and
// every tile corner inside that square. On a slope it stands on the high side, clear of the
// ground under its centre. `halfSize` 0 is the ground under the centre alone.
float getActorFootprintHeight(vec2 pos, uint plane, float halfSize) {
    if (halfSize < 0.5) {
        return getActorHeightInterp(pos, plane);
    }
    vec2 low = (pos - halfSize) / float(tileSize);
    vec2 high = (pos + halfSize) / float(tileSize);
    ivec2 lowTile = ivec2(floor(low));
    ivec2 highTile = ivec2(floor(high));
    if (lowTile == highTile) {
        // The whole footprint is on one tile: its corners serve all five points.
        vec4 h = getTileCornerHeights(lowTile, plane);
        int surface = getTileSurface(lowTile.x, lowTile.y, plane);
        vec2 a = fract(low);
        vec2 b = fract(high);
        float height = actorTileHeight(h, surface, fract(pos / float(tileSize)));
        height = max(height, actorTileHeight(h, surface, a));
        height = max(height, actorTileHeight(h, surface, vec2(a.x, b.y)));
        height = max(height, actorTileHeight(h, surface, vec2(b.x, a.y)));
        return max(height, actorTileHeight(h, surface, b));
    }
    float height = getActorHeightInterp(pos, plane);
    height = max(height, getActorHeightInterp(pos + vec2(-halfSize, -halfSize), plane));
    height = max(height, getActorHeightInterp(pos + vec2(-halfSize, halfSize), plane));
    height = max(height, getActorHeightInterp(pos + vec2(halfSize, -halfSize), plane));
    height = max(height, getActorHeightInterp(pos + vec2(halfSize, halfSize), plane));
    for (int x = lowTile.x + 1; x <= highTile.x; x++) {
        for (int z = lowTile.y + 1; z <= highTile.y; z++) {
            height = max(height, float(getTileHeight(x, z, plane)));
        }
    }
    return height;
}

// The floor's y (local units, y down) under a local x/z, moved by the ground offset an actor
// takes, so it keeps the actor's ground clearance.
float actorFloorY(vec2 xz, uint plane, float groundOffset) {
    return -getHeightInterp(xz, plane) + groundOffset;
}

// How far (local units) a point lies under the surface of the water it is in: the water floor is
// the surface, as the sea is drawn. 0 above the surface or anywhere off water.
float actorWaterDepth(vec4 localPos, uint plane) {
    if (!isWaterFloor(localPos.xz, plane)) {
        return 0.0;
    }
    return max(localPos.y + getHeightInterp(localPos.xz, plane), 0.0);
}

// OSRS paints an actor after its floor, so a death or emote that sinks part of the model into the
// ground still shows it; a depth-tested floor would hide it. For an actor vertex below the floor
// (`localPos` in local units after its tile height and ground offset), this is the view-space point
// where its line of sight comes up through the floor: the same screen position, at the depth the
// floor has there, so the floor no longer covers it and a wall in front still does. The crossing
// is the first one on the height map along the ray: marched in 8-unit steps (up to 8 tiles) to
// bracket it, then bisected. With no crossing in reach the vertex keeps its own depth.
// `worldToView` is rigid.
// The sunk parts must still hide each other as OSRS paints them, far before near: all of a
// swimming Bull shark lies under the water, and on one plane its mouth tied with the body in
// front of it and showed through (#8881). So a vertex comes up through a plane a little under the
// floor, lower the deeper it lies (sunkFloorShift): along one line of sight the deeper point is
// the farther one, so the order holds. The shift stays inside the actor's ground clearance (the
// floor plane is that far above the terrain), so every sunk part still shows over the terrain.
const float ACTOR_FLOOR_MARCH_STEP = 8.0;
const int ACTOR_FLOOR_MARCH_STEPS = 128;
const int ACTOR_FLOOR_BISECTIONS = 10;
const float ACTOR_SUNK_SPREAD = 0.75;
const float ACTOR_SUNK_SPREAD_DEPTH = 128.0;
// The ground clearance actors stand at (RENDER_CONSTANTS.ACTOR_GROUND_CLEARANCE_MODEL_UNITS).
const float ACTOR_SUNK_CLEARANCE = 10.0;

// How far under the floor (local units, y down) a vertex `depth` under it comes up: rising with
// the depth, never past ACTOR_SUNK_SPREAD of the ground clearance. The offset also carries a boat
// deck's or a raised graphic's height, which is not clearance: sized by it, the plane could fall
// under the vertex itself and hide it (review of #8883), so only up to the 10 units counts.
float sunkFloorShift(float depth, float groundOffset) {
    float clearance = clamp(-groundOffset, 0.0, ACTOR_SUNK_CLEARANCE);
    return clearance * ACTOR_SUNK_SPREAD * depth / (depth + ACTOR_SUNK_SPREAD_DEPTH);
}

vec4 actorFloorViewPos(vec4 viewPos, vec4 localPos, uint plane, float floorOffset, mat4 worldToView, mat4 projection) {
    float sunkDepth = localPos.y - actorFloorY(localPos.xz, plane, floorOffset);
    if (sunkDepth <= 0.0) {
        return viewPos;
    }
    float groundOffset = floorOffset + sunkFloorShift(sunkDepth, floorOffset);
    bool ortho = projection[3][3] > 0.5;
    vec3 towardEye = ortho ? vec3(0.0, 0.0, 1.0) : -viewPos.xyz;
    // Local units moved per unit of t along the ray; in perspective t = 1 is the eye.
    vec3 ray = transpose(mat3(worldToView)) * towardEye * 128.0;
    float stepT = ACTOR_FLOOR_MARCH_STEP / max(length(ray), 0.001);
    float maxT = ortho ? 1.0e6 : 0.999;
    float under = 0.0;
    float over = -1.0;
    for (int i = 1; i <= ACTOR_FLOOR_MARCH_STEPS; i++) {
        float t = min(float(i) * stepT, maxT);
        vec3 p = localPos.xyz + ray * t;
        if (p.y <= actorFloorY(p.xz, plane, groundOffset)) {
            over = t;
            break;
        }
        under = t;
        if (t >= maxT) {
            break;
        }
    }
    if (over < 0.0) {
        return viewPos;
    }
    for (int i = 0; i < ACTOR_FLOOR_BISECTIONS; i++) {
        float mid = 0.5 * (under + over);
        vec3 p = localPos.xyz + ray * mid;
        if (p.y <= actorFloorY(p.xz, plane, groundOffset)) {
            over = mid;
        } else {
            under = mid;
        }
    }
    return vec4(viewPos.xyz + towardEye * over, viewPos.w);
}
