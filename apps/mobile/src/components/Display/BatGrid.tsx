import { StyleSheet, useWindowDimensions, View } from "react-native";
import { gridColumns } from "@utils/layout";
import { BatItem, Bat } from "./BatItem";
import { Button } from "../Common/Button";

export interface BatGridProps {
    bats: Array<Bat>,
    onPress: (species: string) => void;
    isLoading: boolean;
}
const groups = ["Pipistrelle", "Myotis", "Long-eared", "Nyctalus", "Horseshoe", "Other"]

export const BatGrid = ({ bats, onPress, isLoading }: BatGridProps) => {
    const columns = gridColumns(useWindowDimensions().width);
    // Gap between cells as a % of row width: 4% keeps the phone's 2 × 48% layout.
    const gapPercent = columns === 2 ? 4 : 2;
    const cellWidth = `${(100 - gapPercent * (columns - 1)) / columns}%` as const;

    return (
        <View>
            {
                groups.map((group) => (

                    <View key={group} >
                        <Button disabled={isLoading} label={group} onPress={() => onPress(group)} action="right arrow" />
                        <View key={group} style={styles.grid}>
                            {bats
                                .filter((bat) => bat.group === group)
                                .map((bat, index) => (
                                    <View
                                        key={bat.id}
                                        style={{ width: cellWidth, marginLeft: index % columns === 0 ? 0 : `${gapPercent}%` }}
                                    >
                                        <BatItem
                                            bat={bat}
                                            onPress={() => onPress(bat.species)}
                                            disabled={isLoading}
                                        />
                                    </View>
                                ))}
                        </View>

                    </View>
                ))}
            <Button disabled={isLoading} label="Unknown" variant="dark" action="right arrow" onPress={() => onPress("Unknown")} />
        </View>
    )
}

const styles = StyleSheet.create({
    grid: {
        paddingVertical: 16,
        rowGap: 16,
        flexDirection: "row",
        flexWrap: "wrap",
    },
})