const useFirebaseEmulators =
  process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS === 'true';

module.exports = ({ config }) => ({
  ...config,
  plugins: (config.plugins ?? []).map((plugin) =>
    plugin === 'expo-build-properties'
      ? [
          'expo-build-properties',
          {
            android: {
              usesCleartextTraffic: useFirebaseEmulators,
            },
          },
        ]
      : plugin,
  ),
});
