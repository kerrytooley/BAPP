import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { TermsAcceptance } from '@components/Interactive/TermsAcceptance';
import { PRIVACY_URL, TERMS_URL } from '@services/legal';

describe('TermsAcceptance', () => {
    it('toggles, and reports its state for accessibility', () => {
        const onChange = jest.fn();
        const { rerender } = render(<TermsAcceptance accepted={false} onChange={onChange} />);
        const box = screen.getByLabelText('I agree to the terms');
        expect(box).not.toBeChecked();
        fireEvent.press(box);
        expect(onChange).toHaveBeenCalledWith(true);
        rerender(<TermsAcceptance accepted onChange={onChange} />);
        expect(screen.getByLabelText('I agree to the terms')).toBeChecked();
    });

    it('links to the terms and the privacy notice', () => {
        const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
        render(<TermsAcceptance accepted={false} onChange={jest.fn()} />);
        fireEvent.press(screen.getByText('terms'));
        fireEvent.press(screen.getByText('privacy notice'));
        expect(open).toHaveBeenCalledWith(TERMS_URL);
        expect(open).toHaveBeenCalledWith(PRIVACY_URL);
    });
});
