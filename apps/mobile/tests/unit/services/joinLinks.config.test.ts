import * as fs from "fs";
import * as path from "path";
import { JOIN_LINK_HOST, joinLinkFor, parseJoinLink } from "../../../src/services/joinLinks";

// The link only opens the app if app.json, the hosted association files and
// the parser all agree on the host, path and app id.
const repo = path.resolve(__dirname, "../../../../..");
const read = (p: string) => fs.readFileSync(path.join(repo, p), "utf8");
const expo = JSON.parse(read("apps/mobile/app.json")).expo;
const firebase = JSON.parse(read("firebase/firebase.json"));

describe("join link configuration", () => {
    it("registers the bapp scheme used by bapp://j links", () => {
        expect(expo.scheme).toBe("bapp");
        expect(parseJoinLink(`${expo.scheme}://j#abc123`)).toBe("abc123");
    });

    it("associates the iOS app with the join host", () => {
        expect(expo.ios.associatedDomains).toContain(`applinks:${JOIN_LINK_HOST}`);
    });

    it("verifies an Android https intent filter for the join path", () => {
        const filter = expo.android.intentFilters.find((f: { autoVerify?: boolean }) => f.autoVerify);
        expect(filter.data).toEqual([{ scheme: "https", host: JOIN_LINK_HOST, pathPrefix: "/j" }]);
        expect(filter.category).toEqual(expect.arrayContaining(["BROWSABLE", "DEFAULT"]));
        expect(joinLinkFor("abc123").startsWith(`https://${JOIN_LINK_HOST}/j`)).toBe(true);
    });

    it("lists the iOS bundle id and join paths in the apple-app-site-association file", () => {
        const aasa = JSON.parse(read("firebase/hosting/.well-known/apple-app-site-association"));
        const [detail] = aasa.applinks.details;
        expect(detail.appIDs).toEqual([expect.stringMatching(new RegExp(`\\.${expo.ios.bundleIdentifier.replace(/\./g, "\\.")}$`))]);
        const paths = detail.components.map((c: { "/": string }) => c["/"]);
        expect(paths).toEqual(expect.arrayContaining(["/j", "/j/"]));
        expect(new URL(joinLinkFor("abc123")).pathname).toBe("/j");
    });

    it("lists the Android package in assetlinks.json", () => {
        const [link] = JSON.parse(read("firebase/hosting/.well-known/assetlinks.json"));
        expect(link.relation).toContain("delegate_permission/common.handle_all_urls");
        expect(link.target.package_name).toBe(expo.android.package);
    });

    it("trusts only release signing keys, never the template's public debug key", () => {
        const [link] = JSON.parse(read("firebase/hosting/.well-known/assetlinks.json"));
        const fingerprints: string[] = link.target.sha256_cert_fingerprints;
        expect(fingerprints.length).toBeGreaterThan(0);
        for (const fp of fingerprints) expect(fp).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
        // Anyone can sign with the debug keystore that ships in the Expo template,
        // so trusting it would let any app intercept join links and their codes.
        expect(fingerprints).not.toContain(
            "FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C",
        );
    });

    it("names a real Apple team, not a placeholder", () => {
        const aasa = JSON.parse(read("firebase/hosting/.well-known/apple-app-site-association"));
        expect(aasa.applinks.details[0].appIDs[0]).toMatch(/^[A-Z0-9]{10}\./);
    });

    it("serves the association file as JSON and a fallback page for /j", () => {
        const { headers, rewrites, public: dir } = firebase.hosting;
        const aasa = headers.find((h: { source: string }) => h.source === "/.well-known/apple-app-site-association");
        expect(aasa.headers).toContainEqual({ key: "Content-Type", value: "application/json" });
        expect(rewrites).toContainEqual({ source: "/j", destination: "/j/index.html" });
        expect(fs.existsSync(path.join(repo, "firebase", dir, "j/index.html"))).toBe(true);
    });

    it("never sends the code to the server: the fallback page reads it from the fragment", () => {
        const page = read("firebase/hosting/j/index.html");
        expect(page).toContain("location.hash");
        expect(page).not.toMatch(/location\.(search|pathname)/);
        expect(page).toContain('"bapp://j#"');
    });
});
