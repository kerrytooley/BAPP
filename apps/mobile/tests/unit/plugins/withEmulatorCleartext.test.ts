/* eslint-disable @typescript-eslint/no-require-imports */
const {
    networkSecurityConfig,
    setManifestConfig,
} = require('../../../plugins/withEmulatorCleartext');

type Manifest = { manifest: { application: { $: Record<string, string> }[] } };

const manifest = (attrs: Record<string, string> = {}): Manifest => ({
    manifest: { application: [{ $: { 'android:name': '.MainApplication', ...attrs } }] },
});

const appAttrs = (m: Manifest) => m.manifest.application[0].$;

describe('withEmulatorCleartext', () => {
    it('only permits cleartext to the listed emulator hosts', () => {
        const xml = networkSecurityConfig(['10.0.2.2', 'localhost']);
        expect(xml).toContain('<domain-config cleartextTrafficPermitted="true">');
        expect(xml).toContain('<domain includeSubdomains="false">10.0.2.2</domain>');
        expect(xml).toContain('<domain includeSubdomains="false">localhost</domain>');
        expect(xml).not.toContain('base-config');
    });

    it('points the manifest at the config for emulator builds', () => {
        const result = setManifestConfig(manifest(), true);
        expect(appAttrs(result)['android:networkSecurityConfig']).toBe('@xml/network_security_config');
    });

    it('removes the config again for other builds', () => {
        const result = setManifestConfig(
            manifest({ 'android:networkSecurityConfig': '@xml/network_security_config' }),
            false,
        );
        expect(appAttrs(result)).not.toHaveProperty('android:networkSecurityConfig');
    });

    it('leaves a network security config it did not add alone', () => {
        const result = setManifestConfig(
            manifest({ 'android:networkSecurityConfig': '@xml/other_config' }),
            false,
        );
        expect(appAttrs(result)['android:networkSecurityConfig']).toBe('@xml/other_config');
    });
});
