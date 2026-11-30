import { Observation } from "@bapp/domain";
import { colours } from "@theme/colours";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { bats } from "../../data/bats";
import { formatTime } from "@utils/dateTimeUtils";
import { PlusButton } from "@components/Common/Icons"
import { fonts, textStyles } from "@theme/fonts";
import { SwipeToDeleteRow } from "./SwipeToDeleteRow";

interface ObservationTileProps {
    observation: Observation,
    onAddSeen: () => void,
    onAddHeard: () => void,
    onEdit: () => void,
    onDelete: () => void
}

export const ObservationTile = ({ observation, onAddSeen, onAddHeard, onEdit, onDelete }: ObservationTileProps) => {
    const species = observation.species?.trim() || "Unknown";

    function getSpeciesAbbreviation(observation: Observation) {
        const species = observation.species?.trim();
        if (!species) return "?";

        const speciesAbr = bats.find((bat) => bat.species === species)?.abr;
        if (speciesAbr) return speciesAbr;

        // Group selections (e.g. "Pipistrelle", "Long-eared") have no per-species
        // abbreviation — derive a short label so the tile is never blank.
        const initials = species.split(/[\s-]+/).filter(Boolean).map((word) => word[0]).join("");
        return initials.length > 1 ? initials.toUpperCase() : species.slice(0, 3);
    }

    return (
        <SwipeToDeleteRow onDelete={() => onDelete()} deleteAccessibilityLabel={`Delete ${species} observation`}>
            <View style={styles.tile}>
                <Text style={styles.titleText}>{getSpeciesAbbreviation(observation)}</Text>

                <View style={styles.buttonGroup}>
                    <Text style={styles.text} testID={`${species} seen count`}>S ({observation.seenCount})</Text>
                    <TouchableOpacity accessibilityLabel={`Add seen count for ${species}`} onPress={() => onAddSeen()}>
                        <PlusButton width={24} />
                    </TouchableOpacity>
                </View>
                <View style={styles.buttonGroup}>
                    <Text style={styles.text} testID={`${species} heard count`}>H ({observation.heardCount})</Text>
                    <TouchableOpacity accessibilityLabel={`Add heard count for ${species}`} onPress={() => onAddHeard()}>
                        <PlusButton width={24} />
                    </TouchableOpacity>
                </View>
                <Text style={styles.text}>{formatTime(observation.firstSeenAt)}</Text>
                <View >
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${species} observation`} onPress={() => onEdit()}>
                        <Text style={[styles.text, { color: colours.placeholderText }]}>Edit</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </SwipeToDeleteRow>
    )
}

const styles = StyleSheet.create({
    tile: {
        width: "100%",
        backgroundColor: colours.cardbackground,
        borderRadius: 16,
        padding: 16,
        paddingHorizontal: 24,
        flexDirection: "row",
        alignItems: "center",
        gap: 18
    },
    titleText: {
        ...textStyles.inputTitleText,
        color: colours.light,
        fontSize: fonts.size.sm,
        flex: 1
    },
    text: {
        ...textStyles.inputText,
        color: colours.light,
        fontSize: fonts.size.sm,
    },
    buttonGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8
    }
})