import { normalizeSurveyCode, validateSurveyCode } from "@bapp/domain";

/**
 * Survey links for surveyors: `https://join.bapp-app.com/j#<surveyor code>`.
 * Tapping one opens BAPP (Universal Links / App Links) and joins the survey.
 * The code sits after the `#`, which browsers never send to the server, so it
 * stays out of hosting logs and link-preview fetches. `bapp://j#<code>` is the
 * same link through the app's own scheme (simulators, e2e).
 *
 * Only surveyor codes are shared this way: an admin code in a chat link would
 * hand admin rights to anyone it's forwarded to.
 */
export const JOIN_LINK_HOST = "join.bapp-app.com";
const PATH = /^\/?j\/?$/;

export function joinLinkFor(surveyorCode: string): string {
    return `https://${JOIN_LINK_HOST}/j#${surveyorCode}`;
}

/** The surveyor code in a join link, or null if `url` isn't one. */
export function parseJoinLink(url: string): string | null {
    const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/i.exec(url.trim());
    if (!match) return null;
    const [, scheme, host, path, fragment] = match;
    const lowerScheme = scheme.toLowerCase();
    const isWeb = lowerScheme === "https" && host.toLowerCase() === JOIN_LINK_HOST && PATH.test(path);
    // bapp://j#code (host "j") or bapp:///j#code (empty host, path "/j").
    const isApp = lowerScheme === "bapp" && ((host === "j" && path === "") || (host === "" && PATH.test(path)));
    if (!isWeb && !isApp) return null;
    const code = normalizeSurveyCode(fragment ?? "");
    return code && validateSurveyCode(code) === null ? code : null;
}
