import { ScreenHeader } from "@components/Common/ScreenHeader";
import { Button, ButtonGroup } from "@components/Common/Button";
import { InputField } from "@components/Common/InputField";
import { Title } from "@components/Common/Titles";
import { screen } from "@theme/screen";
import React, { useEffect, useRef, useState } from "react";
import { ScrollView, ScrollViewInstance, StyleSheet, TouchableOpacity, View } from "react-native";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { AdminStackParamList } from "@navigators/AdminNavigator";
import { useSurveyService } from "@services/surveyServiceContext";
import { useActiveSurvey } from "@services/ActiveSurveyProvider";
import { DatePickerInput } from "@components/DateTime/DatePickerInput";
import { TimePickerInput } from "@components/DateTime/TimePickerInput";
import { isBlank, validatePostcode, validateRequiredText, validateSurveyTiming, retentionDeadline, ValidationError, type Coordinates, type VisitDetails } from "@bapp/domain";
import { recordRecentSurvey, refreshRecentSurvey } from "@services/recentSurveys";
import { formatDeletionDate, hasAcceptedTerms, recordTermsAccepted } from "@services/legal";
import { ConfirmModal } from "@components/Modals/ConfirmModal";
import { TermsAcceptance } from "@components/Interactive/TermsAcceptance";
import { Info as InfoIcon } from "@components/Common/Icons";
import { SitePinPicker } from "@components/Location/SitePinPicker";
import { SurveyTypePicker } from "@components/Interactive/SurveyTypePicker";
import { calculateSurveyTimes, describeOffset, sameTimeOfDay, sunEvent, surveyTypeOf, SurveyType } from "@utils/surveyTimes";
import { formatTime } from "@utils/dateTimeUtils";
import { samePostcode } from "@utils/sitePin";
import { nearestPostcode } from "@services/postcodeLookup";
import { Text } from "react-native";
import { colours } from "@theme/colours";
import { fonts, textStyles } from "@theme/fonts";
import { haptics } from "@services/haptics";
import { useAsyncAction } from "../../hooks/useAsyncAction";

type Nav = NativeStackNavigationProp<AdminStackParamList>;

/** Times the admin picked or saved, which a postcode or date change must not overwrite. */
interface EditedTimes { start?: boolean; sun?: boolean; end?: boolean }

/** What was known when the pin was set, to spot a postcode that no longer matches it. */
interface PinContext {
    postcode: string;
    lookup: "none" | "pending" | "failed" | "found";
    nearest?: string;
}

// Wording required by the licences of the bundled postcode data (data/outcodes.json) and postcodes.io.
const POSTCODE_DATA_CREDIT = "Contains Ordnance Survey data © Crown copyright and database right 2026. "
    + "Contains Royal Mail data © Royal Mail copyright and database right 2026. "
    + "Contains National Statistics data © Crown copyright and database right 2026.";

export function CreateSurvey(): React.JSX.Element {
    const service = useSurveyService();
    const navigation = useNavigation<Nav>();
    const params = useRoute<RouteProp<AdminStackParamList, "CreateSurvey">>().params;
    const editParams = params && "editing" in params ? params : undefined;
    const editing = editParams !== undefined;
    /** The survey to add another visit to; it's also the active survey here. */
    const visitOf = params && "visitOf" in params ? params.visitOf : undefined;
    const { context } = useActiveSurvey();

    const [name, setName] = useState('');
    const [postcode, setPostcode] = useState('');
    const [sitePin, setSitePin] = useState<Coordinates | null>(null);
    const [pinContext, setPinContext] = useState<PinContext>({ postcode: '', lookup: "none" });
    const [mapOpen, setMapOpen] = useState(false);
    const [date, setDate] = useState<Date | undefined>(undefined);
    const [startTime, setStartTime] = useState<Date | undefined>(undefined);
    const [endTime, setEndTime] = useState<Date | undefined>(undefined);
    const [sunsetTime, setSunsetTime] = useState<Date | undefined>(undefined);
    const [surveyType, setSurveyType] = useState<SurveyType | undefined>(undefined);
    const [edited, setEdited] = useState<EditedTimes>({});
    const [creditShown, setCreditShown] = useState(false);
    // Asked once per terms version, before the first survey is created.
    const [termsNeeded, setTermsNeeded] = useState(false);
    const [termsAccepted, setTermsAccepted] = useState(false);
    const [termsError, setTermsError] = useState(false);
    useEffect(() => {
        if (editing) return;
        let live = true;
        void hasAcceptedTerms().then((done) => { if (live) setTermsNeeded(!done); });
        return () => { live = false; };
    }, [editing]);
    // Errors stay hidden until the first Continue/Save, then update live.
    const [submitted, setSubmitted] = useState(false);
    const [originalTiming, setOriginalTiming] = useState<{ date?: number; start?: number }>({});
    const timingChanged = !editing
        || date?.getTime() !== originalTiming.date
        || startTime?.getTime() !== originalTiming.start;
    // A function so pressing Continue re-checks "not in the past" against the current time.
    const validate = () => ({
        name: validateRequiredText(name, "Survey name"),
        postcode: validatePostcode(postcode),
        ...validateSurveyTiming({ date, startTime, sunsetTime, endTime }, { checkStart: timingChanged }),
    });
    type Errors = ReturnType<typeof validate>;
    const errors = validate();
    const shown = (key: keyof Errors) => (submitted ? errors[key] : null);

    const scrollRef = useRef<ScrollViewInstance>(null);
    const fieldY = useRef<Record<string, number>>({});
    const createdSurveyId = useRef<string | undefined>(editParams?.surveyId);
    const boundaryCopied = useRef(false);
    const [refusal, setRefusal] = useState<string | null>(null);

    const seeded = useRef(false);
    useEffect(() => {
        const survey = context?.survey;
        if ((!editing && !visitOf) || seeded.current || !survey) return;
        seeded.current = true;
        setName(survey.name ?? '');
        setPostcode(survey.postcode ?? '');
        setSitePin(survey.sitePin);
        setPinContext({ postcode: survey.postcode ?? '', lookup: "none" });
        if (!editing) return;
        setDate(survey.date ?? undefined);
        setStartTime(survey.startTime ?? undefined);
        setEndTime(survey.endTime ?? undefined);
        setSunsetTime(survey.sunsetTime ?? undefined);
        setSurveyType(surveyTypeOf(survey.sunsetTime));
        setEdited({ start: !!survey.startTime, sun: !!survey.sunsetTime, end: !!survey.endTime });
        setOriginalTiming({ date: survey.date?.getTime(), start: survey.startTime?.getTime() });
    }, [editing, visitOf, context]);

    const calculated = surveyType ? calculateSurveyTimes(surveyType, postcode, date, sitePin) : null;

    // Unedited times are cleared when they can't be calculated, so they never belong to an earlier place or date.
    const fillTimes = (type: SurveyType | undefined, forPostcode: string, forDate: Date | undefined, keep: EditedTimes, forPin = sitePin) => {
        if (!type) return;
        const times = calculateSurveyTimes(type, forPostcode, forDate, forPin);
        if (!keep.start) setStartTime(times?.start);
        if (!keep.sun) setSunsetTime(times?.sun);
        if (!keep.end) setEndTime(times?.end);
    };

    const changePostcode = (value: string) => {
        setPostcode(value);
        fillTimes(surveyType, value, date, edited);
    };

    // The postcode lookup can finish after more typing, or after the pin has moved again.
    const latestPostcode = useRef(postcode);
    latestPostcode.current = postcode;
    const pinLookup = useRef(0);

    const changePin = (pin: Coordinates | null) => {
        setSitePin(pin);
        fillTimes(surveyType, postcode, date, edited, pin);
        const lookup = ++pinLookup.current;
        setPinContext({ postcode, lookup: pin ? "pending" : "none" });
        if (!pin) return;
        void nearestPostcode(pin).then((nearest) => {
            if (lookup !== pinLookup.current) return;
            setPinContext({ postcode, lookup: nearest ? "found" : "failed", nearest: nearest ?? undefined });
            if (nearest && isBlank(latestPostcode.current)) setPostcode(nearest);
        });
    };

    const changeDate = (value: Date) => {
        setDate(value);
        fillTimes(surveyType, postcode, value, edited);
    };

    const changeSurveyType = (type: SurveyType) => {
        if (type === surveyType) return;
        setSurveyType(type);
        // Dusk times make no sense for a dawn survey (or the reverse), so switching replaces edits too.
        const replaceAll = !!surveyType && !!calculateSurveyTimes(type, postcode, date, sitePin);
        const keep = replaceAll ? {} : edited;
        setEdited(keep);
        fillTimes(type, postcode, date, keep);
    };

    const applyCalculatedTimes = () => {
        setEdited({});
        fillTimes(surveyType, postcode, date, {});
    };

    const editTime = (key: keyof EditedTimes, setTime: (time: Date) => void) => (time: Date) => {
        setEdited((current) => ({ ...current, [key]: true }));
        setTime(time);
    };

    const timesHint = () => {
        if (!surveyType || calculated || (startTime && sunsetTime && endTime)) return null;
        const needsPostcode = !sitePin && (isBlank(postcode) || !!validatePostcode(postcode));
        if (needsPostcode && !date) return "Add the full postcode and the date to fill in the times.";
        if (needsPostcode) return "Add the full postcode to fill in the times.";
        if (!date) return "Add the date to fill in the times.";
        return sitePin
            ? "Times can't be calculated for this site. Enter them yourself."
            : "Times can't be calculated for this postcode. Mark the site on a map, or enter them yourself.";
    };

    const { nearest } = pinContext;
    const offeredPostcode = nearest && !samePostcode(postcode, nearest) ? nearest : null;
    const pinNote = () => {
        if (pinContext.lookup === "pending") return "Finding the nearest postcode…";
        if (offeredPostcode) return `The nearest postcode to the pin is ${offeredPostcode}.`;
        if (nearest) return null;
        if (isBlank(postcode)) return pinContext.lookup === "failed" ? "Couldn't find the pin's postcode. You can enter it yourself." : null;
        const changed = !isBlank(pinContext.postcode) && !samePostcode(postcode, pinContext.postcode);
        return changed ? "The postcode has changed. Check the pin is still on the site." : null;
    };
    const pinMessage = sitePin ? pinNote() : null;

    const sunIsCalculated = !!calculated && !!sunsetTime && sameTimeOfDay(calculated.sun, sunsetTime);
    const sunLabel = surveyType ? (surveyType === "dusk" ? "Sunset Time" : "Sunrise Time") : "Sunrise/Sunset Time";
    const offsetText = (time: Date | undefined) => (surveyType ? describeOffset(surveyType, time, sunsetTime) : null);

    const toggleCredit = () => setCreditShown((shown) => !shown);

    const returnToStatus = () => {
        if (editParams) navigation.popTo('SurveyStatusScreen', { surveyId: editParams.surveyId });
    };

    // An opening picker grows the content after a short delay; until then there
    // may be nothing to scroll, so retry when the content size changes.
    const pendingScroll = useRef<string | null>(null);
    const scrollToFieldNow = (key: string) => {
        const y = fieldY.current[key];
        if (y == null) return;
        scrollRef.current?.scrollTo({ y: Math.max(y - 16, 0), animated: true });
    };
    const scrollToField = (key: string) => {
        pendingScroll.current = key;
        setTimeout(() => scrollToFieldNow(key), 100);
        setTimeout(() => {
            if (pendingScroll.current === key) pendingScroll.current = null;
        }, 1000);
    };

    const scrollToFirstError = (current: Errors) => {
        if (current.name || current.postcode) {
            scrollRef.current?.scrollTo({ y: 0, animated: true });
            return;
        }
        scrollToField(current.start ? (startTime ? "start" : "date") : current.sunset ? "sunset" : "end");
    };

    const createVisit = async (sourceId: string, details: VisitDetails) => {
        const added = await service.addVisit(sourceId, details);
        createdSurveyId.current = added.survey.id;
        boundaryCopied.current = added.boundaryCopied;
        if (termsAccepted) void recordTermsAccepted();
        // An older survey only now has the project ID that lists the two visits together.
        void service.getSurvey(sourceId).then(refreshRecentSurvey)
            .catch((e) => console.error("Failed to refresh the earlier visit", e));
        return added.survey;
    };

    const createOrUpdate = async (details: VisitDetails) => {
        const surveyId = createdSurveyId.current ?? (await service.createSurvey()).id;
        if (termsAccepted) void recordTermsAccepted();
        createdSurveyId.current = surveyId;
        return service.updateSurvey(surveyId, details);
    };

    const persist = useAsyncAction(async () => {
        try {
            const details = {
                name: name.trim(),
                postcode: postcode.trim() || null,
                sitePin,
                date: date ?? null,
                startTime: startTime ?? null,
                endTime: endTime ?? null,
                sunsetTime: sunsetTime ?? null,
            };
            const updated = visitOf && !createdSurveyId.current
                ? await createVisit(visitOf, details)
                : await createOrUpdate(details);
            console.log('Survey details updated');
            void recordRecentSurvey(updated, "admin");
            if (editing) returnToStatus();
            else navigation.navigate('SaveAdminCodeScreen', {
                surveyId: createdSurveyId.current ?? updated.id,
                ...(visitOf && { visit: { boundaryCopied: boundaryCopied.current } }),
            });
        } catch (e) {
            haptics.error();
            if (visitOf) setRefusal(e instanceof ValidationError ? `${e.message}.` : "Something went wrong. Please try again.");
            console.error('createSurvey failed:', e);
        }
    }, { loadingMessage: editing ? "Saving survey…" : visitOf ? "Adding visit…" : "Creating survey…" });

    const saveSurvey = async () => {
        if (persist.pending) return;
        const current = validate();
        if (Object.values(current).some(Boolean)) {
            haptics.error();
            setSubmitted(true);
            scrollToFirstError(current);
            return;
        }
        // Checked here too, not only from the effect, so a quick tap can't skip it.
        const needsTerms = !editing && !termsAccepted && !(await hasAcceptedTerms());
        if (needsTerms) {
            haptics.error();
            setTermsNeeded(true);
            setTermsError(true);
            // The terms sit below the fields, often behind the button: bring them up.
            scrollToField("terms");
            return;
        }
        void persist.run();
    };

    return (
        <View style={styles.screen}>
            <View style={{ width: "100%" }}>
                <ScreenHeader navigation={navigation} />
            </View>
            <ScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={screen.content} keyboardShouldPersistTaps="handled" onContentSizeChange={() => { if (pendingScroll.current) scrollToFieldNow(pendingScroll.current); }}>
                <Title title={editing ? "Edit Survey Details" : visitOf ? "Add Another Visit" : "Create Survey"} subtitle={visitOf ? "Check the site details, then add the date and times for this visit" : undefined} />
                {visitOf && context && <VisitDeletion expiresAt={context.survey.expiresAt} date={date} />}
                <InputField testID="survey-name-input" showEditIcon fieldLabel="Survey Name" placeholderText="Input survey name" value={name} onChangeText={setName} error={shown("name")} />
                <InputField testID="survey-postcode-input" showEditIcon fieldLabel="Survey Postcode" placeholderText="Input survey postcode" value={postcode} onChangeText={changePostcode} autoCapitalize="characters" error={shown("postcode")} />
                {sitePin ? (
                    <View style={styles.site}>
                        <View style={styles.siteRow}>
                            <Text style={styles.siteMarked}>Site marked</Text>
                            <TouchableOpacity testID="change-site-pin" accessibilityRole="button" accessibilityLabel="Change site pin" hitSlop={8} onPress={() => setMapOpen(true)}>
                                <Text style={[styles.note, styles.link]}>Change</Text>
                            </TouchableOpacity>
                            <TouchableOpacity testID="remove-site-pin" accessibilityRole="button" accessibilityLabel="Remove site pin" hitSlop={8} onPress={() => changePin(null)}>
                                <Text style={[styles.note, styles.link]}>Remove</Text>
                            </TouchableOpacity>
                            {nearest && <CreditToggle shown={creditShown} onToggle={toggleCredit} />}
                        </View>
                        {pinMessage && <Text testID="site-pin-note" accessibilityLiveRegion="polite" style={styles.note}>{pinMessage}</Text>}
                        {offeredPostcode && (
                            <TouchableOpacity testID="use-pin-postcode" accessibilityRole="button" hitSlop={8} onPress={() => changePostcode(offeredPostcode)}>
                                <Text style={[styles.note, styles.link]}>Use {offeredPostcode}</Text>
                            </TouchableOpacity>
                        )}
                        {nearest && creditShown && <Text style={styles.credit}>{POSTCODE_DATA_CREDIT}</Text>}
                    </View>
                ) : (
                    <Button testID="mark-site" size="medium" action="location" label="Mark the exact site on a map" style={styles.markSite} onPress={() => setMapOpen(true)} />
                )}
                <SitePinPicker
                    visible={mapOpen}
                    pin={sitePin}
                    postcode={postcode}
                    onSave={(pin) => { setMapOpen(false); changePin(pin); }}
                    onCancel={() => setMapOpen(false)}
                />
                <View style={{ width: "100%" }} onLayout={(e) => { fieldY.current.date = e.nativeEvent.layout.y; }}>
                    <DatePickerInput testID="survey-date-input" fieldLabel="Survey Date" value={date} onChange={changeDate} onOpen={() => scrollToField("date")} minimumDate={editing ? undefined : new Date()} error={startTime ? null : shown("start")} />
                </View>
                <SurveyTypePicker value={surveyType} onChange={changeSurveyType} hint={timesHint()} />
                <View style={{ width: "100%" }} onLayout={(e) => { fieldY.current.start = e.nativeEvent.layout.y; }}>
                    <TimePickerInput testID="survey-start-time-input" fieldLabel="Start Time" info={offsetText(startTime)} value={startTime} onChange={editTime("start", setStartTime)} onOpen={() => scrollToField("start")} error={startTime ? shown("start") : null} />
                </View>
                <View style={{ width: "100%" }} onLayout={(e) => { fieldY.current.sunset = e.nativeEvent.layout.y; }}>
                    <TimePickerInput testID="survey-sunset-time-input" fieldLabel={sunLabel} value={sunsetTime} onChange={editTime("sun", setSunsetTime)} onOpen={() => scrollToField("sunset")} error={shown("sunset")} />
                    {surveyType && calculated && (
                        <View style={styles.calculation}>
                            {sunIsCalculated ? (
                                <Text style={styles.note}>{sitePin ? "Calculated for the marked site." : "Approximate: calculated for the postcode area. Mark the site for closer times."}</Text>
                            ) : (
                                <>
                                    <Text style={styles.note}>Calculated {sunEvent(surveyType)} is {formatTime(calculated.sun)}.</Text>
                                    <TouchableOpacity testID="use-calculated-times" accessibilityRole="button" hitSlop={8} onPress={applyCalculatedTimes}>
                                        <Text style={[styles.note, styles.link]}>Use calculated times</Text>
                                    </TouchableOpacity>
                                </>
                            )}
                            {!sitePin && <CreditToggle shown={creditShown} onToggle={toggleCredit} />}
                        </View>
                    )}
                    {calculated && !sitePin && creditShown && <Text style={styles.credit}>{POSTCODE_DATA_CREDIT}</Text>}
                </View>
                <View style={{ width: "100%" }} onLayout={(e) => { fieldY.current.end = e.nativeEvent.layout.y; }}>
                    <TimePickerInput testID="survey-end-time-input" fieldLabel="End Time" info={offsetText(endTime)} value={endTime} onChange={editTime("end", setEndTime)} onOpen={() => scrollToField("end")} error={shown("end")} />
                </View>

                {!editing && termsNeeded && (
                    <View style={{ width: "100%", gap: 8 }} onLayout={(e) => { fieldY.current.terms = e.nativeEvent.layout.y; }}>
                        <TermsAcceptance accepted={termsAccepted} onChange={(v) => { setTermsAccepted(v); setTermsError(false); }} />
                        {termsError && <Text style={{ ...textStyles.inputText, color: colours.red, width: "100%" }}>Agree to the terms to create a survey</Text>}
                    </View>
                )}
            </ScrollView>
            {editing
                ? <ButtonGroup
                    variant="mixed"
                    labels={["Save", "Cancel"]}
                    loading={[persist.pending, false]}
                    disabled={[false, persist.pending]}
                    onPress={[saveSurvey, returnToStatus]}
                />
                : <Button
                    variant="light"
                    label="Continue"
                    loading={persist.pending}
                    onPress={saveSurvey}
                />
            }
            <ConfirmModal
                visible={refusal !== null}
                title="Couldn't add the visit"
                message={refusal ?? undefined}
                confirmLabel="OK"
                onConfirm={() => setRefusal(null)}
            />
        </View>
    );
}

const DELETION_WARNING_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A visit is deleted with the earlier one, which can be sooner than the admin expects. */
const VisitDeletion = ({ expiresAt, date }: { expiresAt: Date | null; date: Date | undefined }) => {
    const deletion = expiresAt ?? retentionDeadline(new Date());
    const daysLeft = Math.floor((deletion.getTime() - Date.now()) / DAY_MS);
    const endOfVisitDay = date && new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    const warning = endOfVisitDay && endOfVisitDay > deletion
        ? "The visit date is on or after the deletion date. Begin a new survey instead to keep it for longer."
        : daysLeft < DELETION_WARNING_DAYS
            ? `That's ${daysLeft < 1 ? "less than a day" : daysLeft === 1 ? "1 day" : `${daysLeft} days`} away. Begin a new survey instead to keep it for longer.`
            : null;
    return (
        <View style={styles.deletion}>
            <Text style={styles.note}>This visit will be deleted on {formatDeletionDate(deletion)}, with the earlier visit.</Text>
            {warning && <Text testID="visit-deletion-warning" accessibilityLiveRegion="polite" style={styles.warning}>{warning}</Text>}
        </View>
    );
};

const CreditToggle = ({ shown, onToggle }: { shown: boolean; onToggle: () => void }) => (
    <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Postcode data credits"
        accessibilityState={{ expanded: shown }}
        hitSlop={12}
        onPress={onToggle}
    >
        <InfoIcon width={16} color={colours.inputTitle} />
    </TouchableOpacity>
);

const styles = StyleSheet.create({
    screen: {
        ...screen.justifyScreen,
    },
    scroll: {
        width: "100%",
        marginBottom: 24,
    },
    deletion: {
        width: "100%",
        gap: 6,
    },
    warning: {
        ...textStyles.inputText,
        fontSize: fonts.size.sm,
        color: colours.light,
    },
    calculation: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 8,
        paddingTop: 6,
    },
    markSite: {
        marginTop: 8,
    },
    site: {
        width: "100%",
        gap: 6,
        paddingTop: 4,
    },
    siteRow: {
        flexDirection: "row",
        alignItems: "center",
        columnGap: 16,
    },
    siteMarked: {
        ...textStyles.inputText,
        color: colours.light,
    },
    link: {
        color: colours.light,
        textDecorationLine: "underline",
    },
    note: {
        ...textStyles.inputText,
        fontSize: fonts.size.sm,
        color: colours.inputTitle,
    },
    credit: {
        ...textStyles.inputText,
        fontSize: 12,
        color: colours.inputTitle,
        paddingTop: 6,
    },
});