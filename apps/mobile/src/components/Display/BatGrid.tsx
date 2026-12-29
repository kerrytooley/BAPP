import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { gridColumns } from "@utils/layout";
import { textStyles } from "@theme/fonts";
import { BatItem, Bat } from "./BatItem";
import { Button } from "../Common/Button";

export interface BatGridProps {
    bats: Array<Bat>,
    onPress: (species: string) => void;
    isLoading: boolean;
    /** Species already recorded, most recent first; shown above the groups when not empty. */
    recent?: Array<string>;
}
const groups = ["Pipistrelle", "Myotis", "Long-eared", "Nyctalus", "Horseshoe", "Other"]
const UNKNOWN = "Unknown";
const RECENT_LIMIT = 6;

// Consecutive bats share a grid; a group or "Unknown" pick is a full-width button.
type RecentRun = { kind: "bats", bats: Bat[] } | { kind: "button", label: string };

export const BatGrid = ({ bats, onPress, isLoading, recent = [] }: BatGridProps) => {
    const columns = gridColumns(useWindowDimensions().width);
    // Gap between cells as a % of row width: 4% keeps the phone's 2 × 48% layout.
    const gapPercent = columns === 2 ? 4 : 2;
    const cellWidth = `${(100 - gapPercent * (columns - 1)) / columns}%` as const;

    const renderGrid = (gridBats: Bat[], key: string, testIDPrefix = "") => (
        <View key={key} style={styles.grid}>
            {gridBats.map((bat, index) => (
                <View
                    key={bat.id}
                    style={{ width: cellWidth, marginLeft: index % columns === 0 ? 0 : `${gapPercent}%` }}
                >
                    <BatItem
                        bat={bat}
                        onPress={() => onPress(bat.species)}
                        disabled={isLoading}
                        testID={`${testIDPrefix}${bat.species}`}
                    />
                </View>
            ))}
        </View>
    );

    const recentRuns = recent
        .filter((species) => species === UNKNOWN || groups.includes(species) || bats.some((bat) => bat.species === species))
        .slice(0, RECENT_LIMIT)
        .reduce<RecentRun[]>((runs, species) => {
            const bat = bats.find((b) => b.species === species);
            const last = runs[runs.length - 1];
            if (!bat) runs.push({ kind: "button", label: species });
            else if (last?.kind === "bats") last.bats.push(bat);
            else runs.push({ kind: "bats", bats: [bat] });
            return runs;
        }, []);

    return (
        <View>
            {recentRuns.length > 0 && (
                <View testID="recently-used" style={styles.recent}>
                    <Text style={textStyles.inputTitleText} accessibilityRole="header">Recently used</Text>
                    {recentRuns.map((run, index) => run.kind === "bats"
                        ? renderGrid(run.bats, `recent-${index}`, "Recently used ")
                        : (
                            <View key={`recent-${index}`} style={styles.recentButton}>
                                <Button
                                    disabled={isLoading}
                                    label={run.label}
                                    action="right arrow"
                                    testID={`Recently used ${run.label}`}
                                    onPress={() => onPress(run.label)}
                                />
                            </View>
                        ))}
                </View>
            )}
            {
                groups.map((group) => (

                    <View key={group} >
                        <Button disabled={isLoading} label={group} onPress={() => onPress(group)} action="right arrow" />
                        {renderGrid(bats.filter((bat) => bat.group === group), group)}
                    </View>
                ))}
            <Button disabled={isLoading} label={UNKNOWN} variant="dark" action="right arrow" onPress={() => onPress(UNKNOWN)} />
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
    recent: {
        marginBottom: 16,
    },
    recentButton: {
        paddingVertical: 8,
    },
})
