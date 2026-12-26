import { fetchContent } from "../../network/serverConnection/contentApi";

type WorldAddins = { clientHash?: string; addins?: { name: string; client: "none" | "optional" | "required" }[] };

/** The addins this client was built with (client/craco.config.js); empty for the standard client. */
const BUILT_WITH = process.env.REACT_APP_ADDINS_CLIENT ?? "";

/**
 * What to tell the player when this client wasn't built with the world's addins (addins/README.md), or undefined. The player can always
 * play on: an addin that only works with its own client says so with "client": "required".
 */
export function addinNotice(world: WorldAddins, builtWith = BUILT_WITH): string | undefined {
    if (!world?.clientHash || world.clientHash === builtWith) return undefined;
    const required = (world.addins ?? []).filter((addin) => addin.client === "required").map((addin) => addin.name);
    if (!required.length) return undefined;
    return `This world uses addins that this client doesn't have or has in another version: ${required.join(", ")}. Use this world's own client to see everything.`;
}

/** Asks the world at login. Worlds without /api/addins have none. */
export async function checkWorldAddins(show: (message: string) => void): Promise<void> {
    try {
        const notice = addinNotice(await fetchContent("/api/addins"));
        if (notice) show(notice);
    } catch { /* An older world. */ }
}
