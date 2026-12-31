// Adds what can't be committed to app.json, which holds everything else.
module.exports = ({ config }) => {
    const mapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
    if (!mapsKey && process.env.EAS_BUILD_PLATFORM === 'android') {
        console.warn('GOOGLE_MAPS_ANDROID_API_KEY is not set: maps will be blank in this Android build.');
    }
    return {
        ...config,
        android: {
            ...config.android,
            config: {
                ...config.android?.config,
                // Google's SDK crashes the app when there's no key at all, but only shows a blank map for a wrong one.
                googleMaps: { apiKey: mapsKey || 'not-configured' },
            },
        },
    };
};
