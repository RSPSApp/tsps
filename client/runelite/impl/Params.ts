import type { ParamHolder } from "@runelite/api/ParamHolder";
import type { OsrsClient } from "../../game/OsrsClient";
import type { ParamsMap } from "../../rs/config/Type";

/** RuneLite's ParamHolder over a cache definition's params: what it has, else the param's own default. */
export function paramHolder(client: OsrsClient, get: (paramId: number) => number | string | undefined): ParamHolder {
    const param = (id: number) => client.loaderFactory?.getParamTypeLoader?.()?.load(id);
    return {
        getIntValue: (paramId) => {
            const value = get(paramId | 0);
            return typeof value === "number" ? value : param(paramId | 0)?.defaultInt ?? -1;
        },
        getStringValue: (paramId) => {
            const value = get(paramId | 0);
            return typeof value === "string" ? value : param(paramId | 0)?.defaultString ?? "";
        },
    };
}

export const typeParams = (client: OsrsClient, type: { params?: ParamsMap }): ParamHolder => paramHolder(client, (id) => type.params?.get(id));
