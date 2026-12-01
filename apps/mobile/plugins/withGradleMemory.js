const { withGradleProperties } = require('expo/config-plugins');

/**
 * Raises the Gradle daemon's memory limits. Expo SDK 58 turns R8 on for
 * release builds, and with the template's 512 MB metaspace R8 runs out of
 * metaspace and the build hangs.
 */

const JVM_ARGS = '-Xmx4096m -XX:MaxMetaspaceSize=1024m';

function setJvmArgs(properties) {
    const existing = properties.find((p) => p.type === 'property' && p.key === 'org.gradle.jvmargs');
    if (existing) {
        existing.value = JVM_ARGS;
    } else {
        properties.push({ type: 'property', key: 'org.gradle.jvmargs', value: JVM_ARGS });
    }
    return properties;
}

function withGradleMemory(config) {
    return withGradleProperties(config, (cfg) => {
        cfg.modResults = setJvmArgs(cfg.modResults);
        return cfg;
    });
}

module.exports = withGradleMemory;
module.exports.setJvmArgs = setJvmArgs;
module.exports.JVM_ARGS = JVM_ARGS;
