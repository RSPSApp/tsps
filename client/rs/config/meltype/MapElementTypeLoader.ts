import { getDbRowAppend } from "../../../common/gamemode/GamemodeContentStore";
import { Archive } from "../../cache/Archive";
import { CacheInfo } from "../../cache/CacheInfo";
import { ArchiveTypeLoader, TypeLoader } from "../TypeLoader";
import { MapElementType } from "./MapElementType";

export type MapElementTypeLoader = TypeLoader<MapElementType>;

export class ArchiveMapElementTypeLoader
    extends ArchiveTypeLoader<MapElementType>
    implements MapElementTypeLoader
{
    constructor(cacheInfo: CacheInfo, archive: Archive) {
        super(MapElementType, cacheInfo, archive);
    }

    override load(id: number): MapElementType {
        const templateId = getDbRowAppend(id)?.mapIcon?.templateId;
        if (templateId === undefined) return super.load(id);
        return Object.assign(new MapElementType(id, this.cacheInfo), super.load(templateId), { id });
    }
}
