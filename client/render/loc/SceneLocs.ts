import { applyLocRenderYaw } from "./LocRenderYaw";
import { isWeatherCanopyTree } from "../../game/plugins/realweather/WeatherCanopy";
import { LocModelType } from "../../rs/config/loctype/LocModelType";
import { LocType } from "../../rs/config/loctype/LocType";
import { LocTypeLoader } from "../../rs/config/loctype/LocTypeLoader";
import { VarManager } from "../../rs/config/vartype/VarManager";
import { Model } from "../../rs/model/Model";
import { Loc } from "../../rs/scene/Loc";
import { Scene } from "../../rs/scene/Scene";
import { SceneLoc } from "../../rs/scene/SceneLoc";
import { SceneTile } from "../../rs/scene/SceneTile";
import { embeddedWallDecorationShift, wallDecorationNudge } from "../../rs/scene/WallDecorationOffset";
import { getIdFromTag } from "../../rs/scene/entity/EntityTag";
import { LocEntity } from "../../rs/scene/entity/LocEntity";
import { INVALID_HSL_COLOR } from "../../rs/util/ColorUtil";
import { hasHdGroundObjectColor } from "../../game/plugins/hd/HdGroundObjectColors";
import type { HdLocFaceProfileResolver } from "../../game/plugins/hd/HdFaceOverrides";
import { getBridgeAdjustedPlane, getBridgeLinkedBelow, isVisibleFromBelow } from "../../game/scene/BridgeTiles";
import { clampPlane } from "../../game/utils/PlaneUtil";
import { InteractType } from "../../render/InteractType";
import { ContourGroundType, SceneModel } from "../buffer/SceneBuffer";
import { canFitFloorDecoration, fitFloorDecoration } from "./FloorDecorationFit";
import { SceneLocEntity } from "./SceneLocEntity";

export type SceneLocs = {
    locs: SceneModel[];
    locEntities: SceneLocEntity[];
    /** Low nibble: roof surface planes. High nibble: upper loc attachment planes. */
    roofLocPlanes?: Uint8Array;
};

const FIRST_ROOF_TYPE = LocModelType.ROOF_SLOPED;
const LAST_ROOF_TYPE = LocModelType.ROOF_SLOPED_OVERHANG_HARD_OUTER_CORNER;

export function isRoofLocModelType(modelType: number): boolean {
    return modelType >= FIRST_ROOF_TYPE && modelType <= LAST_ROOF_TYPE;
}

function getLocPlaneCullLevel(
    basePlaneCullLevel: number,
    renderLevel: number,
    originalLevel: number,
    modelType: number,
    visibleFromBelow: boolean,
): number {
    // A roof that shows from below stays: hiding it opened the swamp huts at 3529,3311 onto black.
    if (visibleFromBelow || !isRoofLocModelType(modelType)) {
        return basePlaneCullLevel;
    }

    const clampedOriginal = clampPlane(originalLevel);
    const clampedRender = clampPlane(renderLevel);

    // Roofs demoted to ground/first floor cull one plane higher so they still
    // hide when the player is below them.
    const baseTarget = clampedRender <= 1 ? Math.min(3, clampedRender + 1) : clampedRender;

    const desiredPlane = Math.max(baseTarget, clampedOriginal);
    return Math.max(basePlaneCullLevel, desiredPlane);
}

const DOOR_NAME_KEYWORDS = ["door", "gate", "trapdoor", "portcullis", "grill"];
const DOOR_ACTION_KEYWORDS = ["open", "close", "unlock", "lock"];

/**
 * Whether a loc is drawn in a square's door geometry, which a door-only reload rebuilds on its
 * own. Locs whose type loops an animation are drawn with the animated locs instead, as OSRS
 * animates every loc with a sequence: the house portal (its Lock option), Light doors and
 * Hot vent doors stood still in the door geometry.
 */
export function isDoorLocType(locType: LocType): boolean {
    if (locType.seqId !== -1) return false;
    // Quick string-based heuristics that cover doors, gates, trapdoors, portcullis, etc.
    const name = locType.name?.toLowerCase?.() ?? "";
    let hasDoorName = false;
    for (const keyword of DOOR_NAME_KEYWORDS) {
        if (name.includes(keyword)) {
            hasDoorName = true;
            break;
        }
    }

    let hasDoorAction = false;
    if (Array.isArray(locType.actions)) {
        for (const action of locType.actions) {
            if (!action) continue;
            const lower = action.toLowerCase();
            for (const keyword of DOOR_ACTION_KEYWORDS) {
                if (lower === keyword) {
                    hasDoorAction = true;
                    break;
                }
            }
            if (hasDoorAction) break;
        }
    }

    return hasDoorName || hasDoorAction;
}

/**
 * Whether a loc, by its map or packet id, is drawn in the door geometry. A multiloc draws as the
 * variant its varp or varbit picks (addLocEntities), so that variant decides: the Al Kharid toll
 * gate's leaves are nameless 44598/44599 resolving to the "Gate" 44050/44052, so judging the raw
 * id put the gate in a loc-only reload that left the closed leaves drawn under the open ones
 * (issue #1706).
 */
export function isDoorLoc(
    locType: LocType,
    varManager: VarManager | undefined,
    loader: LocTypeLoader,
): boolean {
    if (locType.transforms && varManager) {
        const shown = locType.transform(varManager, loader);
        return shown !== undefined && isDoorLocType(shown);
    }
    return isDoorLocType(locType);
}

export function isLowDetail(
    scene: Scene,
    level: number,
    tileX: number,
    tileY: number,
    locType: LocType,
    locModelType: LocModelType,
): boolean {
    const tile = scene.tiles[level][tileX][tileY];
    const tileModel = tile?.tileModel;
    // no tile model, or tile model has invis faces
    const hasTileModel =
        tileModel && !tileModel.hasInvalidFaceColor;

    if (
        locModelType === LocModelType.FLOOR_DECORATION &&
        locType.isInteractive === 0 &&
        locType.clipType !== 1 &&
        !locType.obstructsGround &&
        hasTileModel
    ) {
        return true;
    }

    const isWallDecoration =
        locModelType >= LocModelType.WALL_DECORATION_INSIDE &&
        locModelType <= LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE;
    if (
        (locModelType === LocModelType.NORMAL ||
            locModelType === LocModelType.NORMAL_DIAGIONAL ||
            isWallDecoration) &&
        locType.isInteractive === 1
    ) {
        return scene.isInside(level, tileX, tileY);
    }

    return false;
}

export function createSceneModel(
    locTypeLoader: LocTypeLoader,
    scene: Scene,
    model: Model,
    sceneLoc: SceneLoc,
    offsetX: number,
    offsetY: number,
    level: number,
    tileX: number,
    tileY: number,
    priority: number,
    planeCullLevel?: number,
    faceProfileAt?: HdLocFaceProfileResolver,
    roofTile?: [number, number],
    weatherGround = false,
): SceneModel {
    const id = getIdFromTag(sceneLoc.tag);
    const type: LocModelType = sceneLoc.flags & 0x3f;
    const locType = locTypeLoader.load(id);

    const sceneX = sceneLoc.x + offsetX + (sceneLoc.renderOffset?.[0] ?? 0);
    const sceneZ = sceneLoc.y + offsetY + (sceneLoc.renderOffset?.[1] ?? 0);
    const sceneHeight = sceneLoc.height;

    const contourGroundType = model.contourVerticesY
        ? ContourGroundType.VERTEX
        : ContourGroundType.CENTER_TILE;

    return {
        model: applyLocRenderYaw(model, sceneLoc.renderOffset?.[2]),
        sourceLoc: sceneLoc,
        hdFaceProfile: faceProfileAt?.(id, tileX, tileY, level),
        hdGroundTile: faceProfileAt && hasHdGroundObjectColor(id) ? [tileX, tileY] : undefined,
        weatherCanopy: weatherGround && type === LocModelType.NORMAL && isWeatherCanopyTree(locType),
        doubleSided: isRoofLocModelType(type),
        groundConforming: locType.contourGroundType > 0,
        sceneHeight,
        lowDetail: isLowDetail(scene, level, tileX, tileY, locType, type),
        forceMerge: locType.contourGroundType > 1,

        sceneX,
        sceneZ,
        heightOffset: 0,
        level,
        planeCullLevel,
        roofTile,
        contourGround: contourGroundType,
        priority,
        interactType: InteractType.LOC,
        interactId: id,
    };
}

export function createSceneLocEntity(
    locTypeLoader: LocTypeLoader,
    entity: LocEntity,
    sceneLoc: SceneLoc,
    offsetX: number,
    offsetY: number,
    level: number,
    priority: number,
    planeCullLevel?: number,
    roofTile?: [number, number],
): SceneLocEntity {
    const id = getIdFromTag(sceneLoc.tag);
    const locType = locTypeLoader.load(id);

    const contourGroundType =
        locType.contourGroundType > 0 ? ContourGroundType.VERTEX : ContourGroundType.CENTER_TILE;

    const sceneX = sceneLoc.x + offsetX + (sceneLoc.renderOffset?.[0] ?? 0);
    const sceneZ = sceneLoc.y + offsetY + (sceneLoc.renderOffset?.[1] ?? 0);

    return {
        entity,
        sceneLoc,
        doubleSided: isRoofLocModelType(entity.type),
        lowDetail: false,

        sceneX,
        sceneZ,
        heightOffset: 0,
        level,
        planeCullLevel,
        roofTile,
        contourGround: contourGroundType,
        priority,
        interactType: InteractType.LOC,
        interactId: id,
    };
}

/**
 * The parts of a bridge-demoted tile that its replica does not hold, which were added after the
 * bridge was linked (LOC_ADD_CHANGE). Replica locs are copies, so they match by tag; walls and
 * decorations are the same objects.
 */
function addedSinceBridgeLink(tile: SceneTile, replica: SceneTile): SceneTile | undefined {
    const locs = tile.locs.filter((loc) => !replica.locs.some((mapLoc) => mapLoc.tag === loc.tag));
    const floorDecoration =
        tile.floorDecoration !== replica.floorDecoration ? tile.floorDecoration : undefined;
    const wall = tile.wall !== replica.wall ? tile.wall : undefined;
    const wallDecoration =
        tile.wallDecoration !== replica.wallDecoration ? tile.wallDecoration : undefined;
    if (!locs.length && !floorDecoration && !wall && !wallDecoration) return undefined;

    const added = new SceneTile(tile.level, tile.x, tile.y);
    added.originalLevel = tile.originalLevel;
    added.minLevel = tile.minLevel;
    added.locs = locs;
    added.floorDecoration = floorDecoration;
    added.wall = wall;
    added.wallDecoration = wallDecoration;
    return added;
}

export function getSceneLocs(
    locTypeLoader: LocTypeLoader,
    scene: Scene,
    borderSize: number,
    maxLevel: number,
    coreSize: number = Scene.MAP_SQUARE_SIZE,
    worldTileOffset: number = borderSize,
    faceProfileAt?: HdLocFaceProfileResolver,
    roofCutawayGeometry = false,
    weatherGround = false,
    structuralScene?: Scene,
): SceneLocs {
    const locs: SceneModel[] = [];
    const locEntities: SceneLocEntity[] = [];

    const startX = borderSize;
    const startY = borderSize;
    const endX = borderSize + coreSize;
    const endY = borderSize + coreSize;

    const sceneOffset = worldTileOffset * -128;
    const roofLocPlanes = roofCutawayGeometry ? new Uint8Array(coreSize * coreSize) : undefined;
    const markGeometry = (loc: SceneLoc, anchor: [number, number] | undefined, plane: number) => {
        if (!roofLocPlanes || !anchor || plane <= 0) return;
        const isRoof = isRoofLocModelType(loc.flags & 0x3f);
        const bits = 1 << (plane + (isRoof ? 0 : 4));
        const [x, y] = anchor;
        const maxX = loc instanceof Loc ? x + loc.endX - loc.startX : x;
        const maxY = loc instanceof Loc ? y + loc.endY - loc.startY : y;
        for (let ty = Math.max(y, 0); ty <= Math.min(maxY, coreSize - 1); ty++) {
            for (let tx = Math.max(x, 0); tx <= Math.min(maxX, coreSize - 1); tx++) {
                roofLocPlanes[ty * coreSize + tx] |= bits;
            }
        }
    };

    const addTileLocs = (tile: SceneTile, tileLevel: number, tileX: number, tileY: number) => {
        const originalLevel = tile.originalLevel ?? tileLevel;
        const isReplicaTile = tile.skipRender === true;
        const roofVisible = maxLevel >= originalLevel;

        if (isReplicaTile) {
            // Only render replica tiles for higher-plane roofs when those planes are visible
            if (originalLevel <= 1 || !roofVisible) {
                return;
            }
        } else {
            const demoted = originalLevel > tileLevel;
            const replica = scene.getBridgeReplicaTile(originalLevel, tileX, tileY);
            if (demoted && originalLevel >= 2 && roofVisible && replica) {
                // The replica draws the map's own contents; only later additions are drawn here.
                const added = addedSinceBridgeLink(tile, replica);
                if (!added) return;
                tile = added;
            }
        }

        // For bridge-demoted tiles, use originalLevel for visibility checks
        const checkLevel = isReplicaTile ? originalLevel : tileLevel;
        const isAccessible = scene.isPlayerLevel(checkLevel, tileX, tileY, maxLevel);
        const startLocs = tile.locs.filter((loc) => loc.startX === tileX && loc.startY === tileY);
        const isBlocked = (scene.tileRenderFlags[tileLevel][tileX][tileY] & 0x10) !== 0;
        const hasForcedRenderAttachment =
            startLocs.some((loc) => {
                const locType = loc.flags & 0x3f;
                return isRoofLocModelType(locType) || loc.level > tileLevel;
            }) ||
            (isBlocked && startLocs.length > 0) ||
            !!tile.wall ||
            !!tile.wallDecoration ||
            !!tile.floorDecoration;

        // Ensure walls/decoration anchored to blocked planes still render even when the plane
        // is not strictly accessible (matches OSRS bridge parapet behavior).
        if (!isAccessible && !hasForcedRenderAttachment) {
            return;
        }

        const defaultPlaneCullLevel = getBridgeAdjustedPlane(scene, tile, tileX, tileY);

        const emitTileContents = (
            sourceTile: SceneTile,
            sourceLevel: number,
            planeCullLevel: number,
            startLocsOverride?: Loc[],
        ) => {
            const roofTile: [number, number] | undefined = roofCutawayGeometry
                ? [tileX - worldTileOffset, tileY - worldTileOffset] : undefined;
            const firstModel = locs.length;
            const firstEntity = locEntities.length;
            // Use originalLevel for rendering bridge-demoted tiles
            const renderLevel = sourceTile.originalLevel ?? sourceLevel;
            const startLocList =
                startLocsOverride ??
                sourceTile.locs.filter((loc) => loc.startX === tileX && loc.startY === tileY);

            // A floor decoration on an upper plane with no floor under it is map debris: the tile is
            // not part of any storey, so nothing stands on it. Falador's park carries one on plane 2
            // over the mole hill, which showed as a dark strip floating in the air (#2004).
            const floorlessUpperPlane =
                renderLevel > 0 &&
                !scene.tileUnderlays[renderLevel][tileX][tileY] &&
                !scene.tileOverlays[renderLevel][tileX][tileY];

            if (sourceTile.floorDecoration && !floorlessUpperPlane) {
                if (sourceTile.floorDecoration.entity instanceof Model) {
                    const { entity, tag, x, y, height } = sourceTile.floorDecoration;
                    const faceProfile = faceProfileAt?.(getIdFromTag(tag), tileX, tileY, renderLevel);
                    locs.push(
                        createSceneModel(
                            locTypeLoader,
                            scene,
                            canFitFloorDecoration(faceProfile)
                                ? fitFloorDecoration(entity, x, y, height, sourceTile.tileModel) : entity,
                            sourceTile.floorDecoration,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            tileX,
                            tileY,
                            3,
                            planeCullLevel,
                            faceProfileAt,
                            roofTile,
                        ),
                    );
                } else if (sourceTile.floorDecoration.entity instanceof LocEntity) {
                    locEntities.push({
                        ...createSceneLocEntity(
                            locTypeLoader,
                            sourceTile.floorDecoration.entity,
                            sourceTile.floorDecoration,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            3,
                            planeCullLevel,
                            roofTile,
                        ),
                        decoratedFloor: sourceTile.tileModel,
                    });
                }
            }

            if (sourceTile.wall) {
                if (sourceTile.wall.entity0 instanceof Model) {
                    locs.push(
                        createSceneModel(
                            locTypeLoader,
                            scene,
                            sourceTile.wall.entity0,
                            sourceTile.wall,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            tileX,
                            tileY,
                            1,
                            planeCullLevel,
                            faceProfileAt,
                            roofTile,
                        ),
                    );
                } else if (sourceTile.wall.entity0 instanceof LocEntity) {
                    locEntities.push(
                        createSceneLocEntity(
                            locTypeLoader,
                            sourceTile.wall.entity0,
                            sourceTile.wall,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            1,
                            planeCullLevel,
                            roofTile,
                        ),
                    );
                }

                if (sourceTile.wall.entity1 instanceof Model) {
                    locs.push(
                        createSceneModel(
                            locTypeLoader,
                            scene,
                            sourceTile.wall.entity1,
                            sourceTile.wall,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            tileX,
                            tileY,
                            1,
                            planeCullLevel,
                            faceProfileAt,
                            roofTile,
                        ),
                    );
                } else if (sourceTile.wall.entity1 instanceof LocEntity) {
                    locEntities.push(
                        createSceneLocEntity(
                            locTypeLoader,
                            sourceTile.wall.entity1,
                            sourceTile.wall,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            1,
                            planeCullLevel,
                            roofTile,
                        ),
                    );
                }
            }

            if (sourceTile.wallDecoration) {
                const decorationType = sourceTile.wallDecoration.flags & 0x3f;
                const decorationRotation = (sourceTile.wallDecoration.flags >> 6) & 3;

                let embeddedShift = { x: 0, y: 0 };

                // Shape-9 diagonal host walls live in tile.locs.
                const isDiagonalWall = (loc: Loc) =>
                    loc.startX === tileX && loc.startY === tileY && (loc.flags & 0x3f) === LocModelType.WALL_DIAGONAL;
                const diagonalWall = startLocList.find(isDiagonalWall) ??
                    structuralScene?.tiles[renderLevel][tileX][tileY]?.locs.find(isDiagonalWall);
                if (diagonalWall) {
                    const wallRotation = (diagonalWall.flags >> 6) & 3;
                    let wallDisplacement = LocType.DEFAULT_DECOR_DISPLACEMENT;
                    try {
                        wallDisplacement = locTypeLoader.load(
                            getIdFromTag(diagonalWall.tag),
                        ).decorDisplacement;
                    } catch {}

                    embeddedShift = embeddedWallDecorationShift(
                        decorationType,
                        decorationRotation,
                        LocModelType.WALL_DIAGONAL,
                        wallRotation,
                        wallDisplacement,
                    );
                }

                const nudge = wallDecorationNudge(decorationType, decorationRotation);
                const offsetX =
                    sourceTile.wallDecoration.offsetX + embeddedShift.x + nudge.x;
                const offsetY =
                    sourceTile.wallDecoration.offsetY + embeddedShift.y + nudge.y;
                if (sourceTile.wallDecoration.entity0 instanceof Model) {
                    locs.push(
                        createSceneModel(
                            locTypeLoader,
                            scene,
                            sourceTile.wallDecoration.entity0,
                            sourceTile.wallDecoration,
                            offsetX + sceneOffset,
                            offsetY + sceneOffset,
                            renderLevel,
                            tileX,
                            tileY,
                            10,
                            planeCullLevel,
                            faceProfileAt,
                            roofTile,
                        ),
                    );
                } else if (sourceTile.wallDecoration.entity0 instanceof LocEntity) {
                    locEntities.push(
                        createSceneLocEntity(
                            locTypeLoader,
                            sourceTile.wallDecoration.entity0,
                            sourceTile.wallDecoration,
                            offsetX + sceneOffset,
                            offsetY + sceneOffset,
                            renderLevel,
                            10,
                            planeCullLevel,
                            roofTile,
                        ),
                    );
                }

                if (sourceTile.wallDecoration.entity1 instanceof Model) {
                    locs.push(
                        createSceneModel(
                            locTypeLoader,
                            scene,
                            sourceTile.wallDecoration.entity1,
                            sourceTile.wallDecoration,
                            embeddedShift.x + nudge.x + sceneOffset,
                            embeddedShift.y + nudge.y + sceneOffset,
                            renderLevel,
                            tileX,
                            tileY,
                            10,
                            planeCullLevel,
                            faceProfileAt,
                            roofTile,
                        ),
                    );
                } else if (sourceTile.wallDecoration.entity1 instanceof LocEntity) {
                    locEntities.push(
                        createSceneLocEntity(
                            locTypeLoader,
                            sourceTile.wallDecoration.entity1,
                            sourceTile.wallDecoration,
                            embeddedShift.x + nudge.x + sceneOffset,
                            embeddedShift.y + nudge.y + sceneOffset,
                            renderLevel,
                            10,
                            planeCullLevel,
                            roofTile,
                        ),
                    );
                }
            }

            // Wall and decoration models already passed the native visibility checks.
            if (roofLocPlanes && roofTile && planeCullLevel > 0 &&
                (locs.length > firstModel || locEntities.length > firstEntity)) {
                roofLocPlanes[roofTile[1] * coreSize + roofTile[0]] |= 1 << (planeCullLevel + 4);
            }

            const originalLevel = sourceTile.originalLevel ?? renderLevel;
            const visibleFromBelow = isVisibleFromBelow(scene, sourceTile, tileX, tileY);

            for (const loc of startLocList) {
                const locModelType = loc.flags & 0x3f;
                const locPlaneCullLevel = getLocPlaneCullLevel(
                    planeCullLevel,
                    renderLevel,
                    originalLevel,
                    locModelType,
                    visibleFromBelow,
                );
                if (roofTile && (loc.entity instanceof Model || loc.entity instanceof LocEntity)) {
                    markGeometry(loc, roofTile, locPlaneCullLevel);
                }
                if (loc.entity instanceof Model) {
                    locs.push(
                        createSceneModel(
                            locTypeLoader,
                            scene,
                            loc.entity,
                            loc,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            tileX,
                            tileY,
                            1,
                            locPlaneCullLevel,
                            faceProfileAt,
                            roofTile,
                            weatherGround,
                        ),
                    );
                } else if (loc.entity instanceof LocEntity) {
                    locEntities.push(
                        createSceneLocEntity(
                            locTypeLoader,
                            loc.entity,
                            loc,
                            sceneOffset,
                            sceneOffset,
                            renderLevel,
                            1,
                            locPlaneCullLevel,
                            roofTile,
                        ),
                    );
                } else {
                    const tname = (loc.entity as any)?.constructor?.name ?? typeof loc.entity;
                    console.error(
                        `[SceneLocs] Unknown loc.entity type at ${tileX},${tileY}, level ${renderLevel}: ${tname}`,
                        loc.entity,
                    );
                }
            }
        };

        emitTileContents(tile, tileLevel, defaultPlaneCullLevel, startLocs);

        const linkedTile = getBridgeLinkedBelow(tile);
        if (linkedTile) {
            const linkedLevel = linkedTile.level | 0;
            const linkedStartLocs = linkedTile.locs.filter(
                (loc) => loc.startX === tileX && loc.startY === tileY,
            );
            const linkedBlocked = (scene.tileRenderFlags[linkedLevel][tileX][tileY] & 0x10) !== 0;
            const linkedHasRoofLikeLoc =
                linkedStartLocs.some((loc) => isRoofLocModelType(loc.flags & 0x3f)) ||
                (linkedBlocked && linkedStartLocs.length > 0);
            const linkedAccessible = scene.isPlayerLevel(linkedLevel, tileX, tileY, maxLevel);

            if (linkedAccessible || linkedHasRoofLikeLoc) {
                emitTileContents(
                    linkedTile,
                    linkedLevel,
                    getBridgeAdjustedPlane(scene, linkedTile, tileX, tileY),
                    linkedStartLocs,
                );
            }
        }
    };

    for (let level = 0; level < scene.levels; level++) {
        for (let tileX = startX; tileX < endX; tileX++) {
            for (let tileY = startY; tileY < endY; tileY++) {
                const tile = scene.tiles[level][tileX][tileY];
                const replicaTile = scene.getBridgeReplicaTile(level, tileX, tileY);
                if (!tile && !replicaTile) {
                    continue;
                }

                if (tile) {
                    addTileLocs(tile, level, tileX, tileY);
                }
                if (replicaTile) {
                    addTileLocs(replicaTile, replicaTile.level ?? level, tileX, tileY);
                }
            }
        }
    }

    return {
        locs: locs,
        locEntities: locEntities,
        roofLocPlanes,
    };
}
