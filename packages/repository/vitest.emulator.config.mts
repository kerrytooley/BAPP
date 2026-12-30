// Repository tests against the Firestore emulator (pnpm test:emulator). The
// @react-native-firebase modules are swapped for shims over the Firebase JS SDK.
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const shim = (name: string) => fileURLToPath(new URL(`./test/emulator/shims/${name}.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@react-native-firebase/firestore': shim('firestore'),
      '@react-native-firebase/auth': shim('auth'),
      '@react-native-firebase/app': shim('app'),
      '@react-native-firebase/storage': shim('storage'),
      'expo-file-system/legacy': shim('expo-file-system'),
      'expo-file-system': shim('expo-file-system'),
    },
  },
  test: {
    include: ['test/emulator/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
