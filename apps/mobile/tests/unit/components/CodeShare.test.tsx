import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';
import { CodeShare } from '@components/Interactive/CodeShare';

describe('CodeShare', () => {
    afterEach(() => jest.restoreAllMocks());

    it('displays the code value', () => {
        render(<CodeShare value="BAT123" codeType="surveyor" />);
        expect(screen.getByText('BAT123')).toBeOnTheScreen();
    });

    it('shares a message containing the code when pressed', async () => {
        const shareSpy = jest
            .spyOn(Share, 'share')
            .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
        render(<CodeShare value="BAT123" codeType="surveyor" />);
        fireEvent.press(screen.getByLabelText('Share survey code'));
        await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
        expect(shareSpy.mock.calls[0][0].message).toContain('BAT123');
    });

    it("shares a surveyor code as a link that joins the survey, and never a placeholder", async () => {
        const shareSpy = jest
            .spyOn(Share, 'share')
            .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
        render(<CodeShare value="k3x9pq" codeType="surveyor" />);
        fireEvent.press(screen.getByLabelText('Share survey code'));
        await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
        const { message } = shareSpy.mock.calls[0][0] as { message: string };
        expect(message).toContain('https://join.bapp-app.com/j#k3x9pq');
        expect(message).not.toContain('example.com');
    });

    it('never shares an admin code as a link', async () => {
        const shareSpy = jest
            .spyOn(Share, 'share')
            .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
        render(<CodeShare value="adm123" codeType="admin" />);
        fireEvent.press(screen.getByLabelText('Share survey code'));
        await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
        expect((shareSpy.mock.calls[0][0] as { message: string }).message).not.toContain('join.bapp-app.com');
    });

    it('shares the admin code with a short intro for an admin code type', async () => {
        const shareSpy = jest
            .spyOn(Share, 'share')
            .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
        render(<CodeShare value="ADMIN1" codeType="admin" />);
        fireEvent.press(screen.getByLabelText('Share survey code'));
        await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
        expect(shareSpy.mock.calls[0][0].message).toBe('Here is your BAPP admin code: ADMIN1');
    });

    it('defaults to the surveyor message when no code type is given', async () => {
        const shareSpy = jest
            .spyOn(Share, 'share')
            .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
        render(<CodeShare value="BAT123" />);
        fireEvent.press(screen.getByLabelText('Share survey code'));
        await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
        expect(shareSpy.mock.calls[0][0].message).toContain('Join my bat survey');
    });

    it('logs an error when sharing fails', async () => {
        const error = new Error('share failed');
        jest.spyOn(Share, 'share').mockRejectedValue(error);
        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        render(<CodeShare value="BAT123" codeType="surveyor" />);
        fireEvent.press(screen.getByLabelText('Share survey code'));
        await waitFor(() =>
            expect(consoleSpy).toHaveBeenCalledWith('Failed to share code', error),
        );
    });

    it('shows a placeholder and does not share until the code is ready', () => {
        const shareSpy = jest.spyOn(Share, 'share');
        render(<CodeShare codeType="admin" />);

        expect(screen.getByLabelText('Generating code')).toBeBusy();
        expect(screen.queryByTestId('survey-code')).not.toBeOnTheScreen();
        const share = screen.getByRole('button', { name: 'Share survey code' });
        expect(share).toBeDisabled();
        fireEvent.press(share);
        expect(shareSpy).not.toHaveBeenCalled();
    });
});
