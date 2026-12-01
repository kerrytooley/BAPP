/* eslint-disable @typescript-eslint/no-require-imports */
const { setJvmArgs, JVM_ARGS } = require('../../../plugins/withGradleMemory');

type Property = { type: string; key?: string; value?: string };

describe('withGradleMemory', () => {
    it('replaces the template jvmargs', () => {
        const props: Property[] = [
            { type: 'comment', value: 'Gradle settings' },
            { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx2048m -XX:MaxMetaspaceSize=512m' },
        ];
        const result = setJvmArgs(props);
        expect(result.filter((p: Property) => p.key === 'org.gradle.jvmargs')).toEqual([
            { type: 'property', key: 'org.gradle.jvmargs', value: JVM_ARGS },
        ]);
        expect(result).toHaveLength(2);
    });

    it('adds jvmargs when the template has none', () => {
        const result = setJvmArgs([]);
        expect(result).toEqual([{ type: 'property', key: 'org.gradle.jvmargs', value: JVM_ARGS }]);
    });
});
