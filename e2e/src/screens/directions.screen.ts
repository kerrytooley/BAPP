import { byId, byText } from '../support/selectors';

/** The button and note shared by the survey confirmation and survey status screens. */
export const directions = {
    button: () => byId('Directions'),
    postcodeOnly: () => byText('Goes to the postcode, not the exact site.'),
};
