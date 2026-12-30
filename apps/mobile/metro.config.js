const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Exclude .rnstorybook from bundling unless explicitly running Storybook
const STORYBOOK_ENABLED = process.env.EXPO_PUBLIC_STORYBOOK === 'true';
const storybookStubPath = path.resolve(projectRoot, 'stubs/storybook-stub.js');

// Jest 30 hoists pretty-format@30 to the root, and with hierarchical lookup disabled
// Expo's dev HMR client would get it instead of its own nested ^29 copy and crash on launch.
const expoDir = path.dirname(require.resolve('expo/package.json'));
const expoPrettyFormat = require.resolve('pretty-format', { paths: [expoDir] });

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (!STORYBOOK_ENABLED && moduleName.includes('rnstorybook')) {
    return { filePath: storybookStubPath, type: 'sourceFile' };
  }
  if (moduleName === 'pretty-format' && context.originModulePath.startsWith(expoDir + path.sep)) {
    return { filePath: expoPrettyFormat, type: 'sourceFile' };
  }
  return context.resolveRequest(context, moduleName, platform);
};

// Watch all files within the monorepo so Metro picks up workspace package changes
config.watchFolders = [workspaceRoot];

// Resolve packages from both the app's and the workspace root's node_modules
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// Disable hierarchical lookup so Metro uses nodeModulesPaths instead of
// walking up directories — required for pnpm's non-hoisted node_modules
config.resolver.disableHierarchicalLookup = true;

// Enable package.json exports field resolution (needed for @storybook/react subpaths)
config.resolver.unstable_enablePackageExports = true;

// Enable SVG rendering
config.transformer.babelTransformerPath = require.resolve('react-native-svg-transformer');
config.resolver.assetExts = config.resolver.assetExts.filter(ext => ext !== 'svg');
config.resolver.sourceExts = [...config.resolver.sourceExts, 'svg'];

module.exports = config;
