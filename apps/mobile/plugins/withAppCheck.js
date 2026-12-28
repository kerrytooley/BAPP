const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Registers the react-native-firebase App Check provider factory in the iOS
 * AppDelegate before `FirebaseApp.configure()` (Firebase requires that order).
 *
 * Used instead of the `@react-native-firebase/app-check` plugin, whose v22
 * version appends a second `FirebaseApp.configure()` after the one injected by
 * `@react-native-firebase/app` (which throws at launch) and adds an
 * `import RNFBAppCheck` that doesn't resolve, as the pod is Obj-C only. This
 * mirrors the upstream fix: import through the bridging header and insert the
 * factory registration ahead of the existing configure call.
 */

const SHARED_INSTANCE = 'RNFBAppCheckModule.sharedInstance()';
const BRIDGING_IMPORT = '#import "RNFBAppCheckModule.h"';
const FIREBASE_BLOCK_BEGIN = /^[ \t]*\/\/ @generated begin @react-native-firebase\/app-didFinishLaunchingWithOptions.*$/m;
const FIREBASE_CONFIGURE = /^([ \t]*)FirebaseApp\.configure\(\)/m;
// The @react-native-firebase/app plugin inserts its configure block directly
// above this line, so a line placed here first still ends up ahead of it.
const START_REACT_NATIVE = /^([ \t]*)factory\.startReactNative\(/m;
// SDK 58+ templates start React Native from SceneDelegate, so AppDelegate's
// last line is the super call. @react-native-firebase/app v22 doesn't know this
// anchor and skips FirebaseApp.configure() (v27 anchors here), so add it too.
const SUPER_DID_FINISH = /^([ \t]*)return\s+super\.application\(\s*application\s*,\s*didFinishLaunchingWithOptions:/m;
const CONFIGURE = 'FirebaseApp.configure()';

function modifyAppDelegate(contents) {
    if (contents.includes(SHARED_INSTANCE)) return contents;

    for (const anchor of [FIREBASE_BLOCK_BEGIN, FIREBASE_CONFIGURE, START_REACT_NATIVE]) {
        const match = anchor.exec(contents);
        if (match) {
            const indent = match[1] ?? '';
            return contents.replace(match[0], `${indent}${SHARED_INSTANCE}\n${match[0]}`);
        }
    }

    const match = SUPER_DID_FINISH.exec(contents);
    if (match) {
        const indent = match[1];
        let updated = contents.replace(match[0], `${indent}${SHARED_INSTANCE}\n${indent}${CONFIGURE}\n${match[0]}`);
        if (!/^import FirebaseCore$/m.test(updated)) {
            updated = updated.replace(/^((?:internal )?import Expo)$/m, '$1\nimport FirebaseCore');
        }
        return updated;
    }

    throw new Error(
        '[withAppCheck] Could not find FirebaseApp.configure(), factory.startReactNative( or ' +
        'return super.application( in AppDelegate.swift. The generated AppDelegate shape has ' +
        'likely changed — update this plugin\'s anchors. Refusing to prebuild without App Check registered.',
    );
}

function modifyBridgingHeader(contents) {
    if (contents.includes(BRIDGING_IMPORT)) return contents;
    return `${contents.replace(/\s*$/, '')}\n${BRIDGING_IMPORT}\n`;
}

function withAppCheck(config) {
    return withDangerousMod(config, [
        'ios',
        async (cfg) => {
            const iosRoot = cfg.modRequest.platformProjectRoot;
            const projectName = cfg.modRequest.projectName;

            const appDelegatePath = path.join(iosRoot, projectName, 'AppDelegate.swift');
            if (!fs.existsSync(appDelegatePath)) {
                throw new Error(`[withAppCheck] Expected a Swift AppDelegate at ${appDelegatePath}.`);
            }
            const bridgingHeaderPath = path.join(iosRoot, projectName, `${projectName}-Bridging-Header.h`);
            if (!fs.existsSync(bridgingHeaderPath)) {
                throw new Error(`[withAppCheck] Expected a bridging header at ${bridgingHeaderPath}.`);
            }

            fs.writeFileSync(appDelegatePath, modifyAppDelegate(fs.readFileSync(appDelegatePath, 'utf8')));
            fs.writeFileSync(bridgingHeaderPath, modifyBridgingHeader(fs.readFileSync(bridgingHeaderPath, 'utf8')));

            return cfg;
        },
    ]);
}

module.exports = withAppCheck;
module.exports.modifyAppDelegate = modifyAppDelegate;
module.exports.modifyBridgingHeader = modifyBridgingHeader;
