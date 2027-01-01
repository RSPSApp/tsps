import { openClientUrl } from "../../../common/openUrl";

/** RuneLite's LinkBrowser. There is no `open()`: a page can't show a folder. */
export const LinkBrowser = {
    /** Opens a web page in a new tab. Call it from a click, or the browser may block it. */
    browse(url: string): void {
        if (!openClientUrl(url)) throw new Error(`Unsupported link ${url}`);
    },
};
