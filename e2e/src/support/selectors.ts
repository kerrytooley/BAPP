import { $, driver } from '@wdio/globals';

/**
 * Selects an element by its cross-platform accessibility id.
 *
 * In the app every interactive element sets the same value on both `testID`
 * (iOS accessibilityIdentifier / Android resource-id) and `accessibilityLabel`
 * (Android content-desc), so the Appium `~` accessibility-id selector resolves
 * it identically on iOS and Android.
 */
export const byId = (id: string) => $(`~${id}`);

/**
 * Selects an element by its React Native `testID` alone, for elements whose
 * `accessibilityLabel` carries a dynamic value (e.g. the shared survey code) or
 * is absent (e.g. the confirmation-screen titles). `testID` maps to the iOS
 * accessibilityIdentifier (matched by `~`) and to the Android `resource-id`
 * (matched by a resource-id XPath), so this resolves the same element on both
 * platforms regardless of the accessibility label.
 */
export const byTestId = (testId: string) =>
    driver.isIOS ? $(`~${testId}`) : $(`//*[@resource-id="${testId}"]`);

/** Selects a static text element (e.g. a heading or error message) by its exact text. */
export const byText = (text: string) =>
    driver.isIOS
        ? $(`-ios predicate string:type == "XCUIElementTypeStaticText" AND label == "${text}"`)
        : $(`//android.widget.TextView[@text="${text}"]`);

/**
 * Selects the text displayed immediately after a label within the same row,
 * e.g. the status ("Complete", "Missing", "20:00") next to a status-screen row
 * label.
 */
export const textAfter = (label: string) =>
    driver.isIOS
        ? $(`//XCUIElementTypeStaticText[@label="${label}"]/following-sibling::XCUIElementTypeStaticText[1]`)
        : $(`//android.widget.TextView[@text="${label}"]/following-sibling::android.widget.TextView[1]`);

/**
 * Selects any element whose accessibility label starts with the given text.
 * Useful for containers (e.g. modals) that merge their children into one label.
 */
export const byLabelPrefix = (text: string) =>
    driver.isIOS
        ? $(`-ios predicate string:label BEGINSWITH "${text}"`)
        : $(`//*[starts-with(@content-desc, "${text}") or starts-with(@text, "${text}")]`);
