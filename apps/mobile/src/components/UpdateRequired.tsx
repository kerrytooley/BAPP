import React from 'react';
import { Linking, View } from 'react-native';
import { Title } from '@components/Common/Titles';
import { Button } from '@components/Common/Button';
import { screen } from '@theme/screen';

/** Shown instead of the app when this version is no longer supported. Surveys on the server are unaffected. */
export function UpdateRequired({ storeUrl }: { storeUrl: string | null }): React.JSX.Element {
    return (
        <View style={[screen.justifyScreen, { justifyContent: 'center', gap: 32 }]}>
            <Title
                title="Update BAPP"
                subtitle="This version of BAPP is no longer supported. Update to the latest version to carry on: your surveys are kept and will be there when you do."
            />
            {storeUrl && <Button label="Update" variant="light" onPress={() => void Linking.openURL(storeUrl)} />}
        </View>
    );
}
