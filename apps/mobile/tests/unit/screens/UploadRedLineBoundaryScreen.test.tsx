jest.mock('@react-navigation/native', () =>
    require('../../helpers/reactNavigationMock'),
);

jest.mock('expo-file-system/legacy', () => ({
    readAsStringAsync: jest.fn(),
    EncodingType: { Base64: 'base64' },
}));

jest.mock('@components/Interactive/DocumentUpload', () => {
    const React = require('react');
    const { Text } = require('react-native');
    return {
        DocumentUpload: ({ onChange, value }: { onChange: (uri: string) => void; value?: string }) =>
            React.createElement(
                Text,
                { onPress: () => onChange('file:///tmp/photo.jpg') },
                value ?? 'pick-document',
            ),
    };
});

import * as FileSystem from 'expo-file-system/legacy';
import { act, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { UploadRedLineBoundaryScreen } from '@screens/Admin/UploadRedLineBoundaryScreen';
import { createMockService, deferred, renderWithService } from '../../helpers/testUtils';
import {
    mockNavigate,
    mockPopTo,
    resetNavigationMock,
    setRouteParams,
} from '../../helpers/reactNavigationMock';

const readAsStringAsync = FileSystem.readAsStringAsync as jest.Mock;

beforeEach(() => {
    resetNavigationMock();
    setRouteParams({ surveyId: 'survey-1' });
    readAsStringAsync.mockReset();
    readAsStringAsync.mockResolvedValue('AAAA');
});

describe('UploadRedLineBoundaryScreen in edit mode', () => {
    beforeEach(() => setRouteParams({ surveyId: 'survey-1', editing: true }));

    it('shows the current boundary and only enables save once a new one is picked', async () => {
        const service = createMockService({
            getBoundaryImage: jest.fn().mockResolvedValue({ status: 'ready', url: 'file:///current.png' }),
        });
        renderWithService(<UploadRedLineBoundaryScreen />, service);

        expect(screen.getByText('Edit Red Line Boundary')).toBeOnTheScreen();
        expect(await screen.findByText('file:///current.png')).toBeOnTheScreen();
        expect(screen.getByLabelText('Save')).toBeDisabled();

        fireEvent.press(screen.getByText('file:///current.png'));
        fireEvent.press(screen.getByText('Save'));

        await waitFor(() => expect(service.setBoundaryImage).toHaveBeenCalled());
        expect(mockPopTo).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'survey-1' });
    });

    it('cancels back to survey status without uploading', async () => {
        const service = createMockService();
        renderWithService(<UploadRedLineBoundaryScreen />, service);
        await waitFor(() => expect(service.getBoundaryImage).toHaveBeenCalled());

        fireEvent.press(screen.getByText('Cancel'));

        await waitFor(() => expect(mockPopTo).toHaveBeenCalledWith('SurveyStatusScreen', { surveyId: 'survey-1' }));
        expect(service.setBoundaryImage).not.toHaveBeenCalled();
    });

    it('logs an error when the current boundary fails to load', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
        renderWithService(
            <UploadRedLineBoundaryScreen />,
            createMockService({ getBoundaryImage: jest.fn().mockRejectedValue(new Error('offline')) }),
        );
        await waitFor(() => expect(errorSpy).toHaveBeenCalledWith('Failed to fetch boundary image', expect.any(Error)));
        errorSpy.mockRestore();
    });
});

describe('UploadRedLineBoundaryScreen', () => {
    it('shows the boundary uploading and locks Skip until it has saved', async () => {
        const upload = deferred();
        const service = createMockService({ setBoundaryImage: jest.fn().mockReturnValue(upload.promise) });
        renderWithService(<UploadRedLineBoundaryScreen />, service);

        fireEvent.press(screen.getByText('pick-document'));
        fireEvent.press(screen.getByText('Continue'));

        expect(await screen.findByRole('progressbar', { name: 'Uploading boundary…' })).toBeOnTheScreen();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeBusy();
        expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();

        await act(async () => upload.resolve());
        expect(mockNavigate).toHaveBeenCalledWith('AddSurveyorScreen', { surveyId: 'survey-1' });
    });

    it('skips the upload and advances to add surveyors', async () => {
        renderWithService(<UploadRedLineBoundaryScreen />, createMockService());
        fireEvent.press(screen.getByText('Skip'));
        await waitFor(() =>
            expect(mockNavigate).toHaveBeenCalledWith('AddSurveyorScreen', {
                surveyId: 'survey-1',
            }),
        );
    });

    it('uploads the selected boundary image and advances', async () => {
        const service = createMockService();
        renderWithService(<UploadRedLineBoundaryScreen />, service);
        fireEvent.press(screen.getByText('pick-document'));
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() =>
            expect(service.setBoundaryImage).toHaveBeenCalledWith(
                'survey-1',
                'photo.jpg',
                expect.any(Uint8Array),
            ),
        );
        expect(readAsStringAsync).toHaveBeenCalledWith('file:///tmp/photo.jpg', {
            encoding: 'base64',
        });
        expect(mockNavigate).toHaveBeenCalledWith('AddSurveyorScreen', {
            surveyId: 'survey-1',
        });
    });

    it('ignores a second continue press while the first upload is in flight', async () => {
        let resolveUpload: () => void = () => { };
        const setBoundaryImage = jest.fn().mockImplementation(
            () => new Promise<void>((resolve) => {
                resolveUpload = resolve;
            }),
        );
        const service = createMockService({ setBoundaryImage });
        renderWithService(<UploadRedLineBoundaryScreen />, service);
        fireEvent.press(screen.getByText('pick-document'));
        fireEvent.press(screen.getByText('Continue'));
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(setBoundaryImage).toHaveBeenCalledTimes(1));
        resolveUpload();
        await waitFor(() =>
            expect(mockNavigate).toHaveBeenCalledWith('AddSurveyorScreen', {
                surveyId: 'survey-1',
            }),
        );
    });

    it('tells the user and stays put when the upload fails', async () => {
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => { });
        const service = createMockService({
            setBoundaryImage: jest.fn().mockRejectedValue(new Error('upload failed')),
        });
        renderWithService(<UploadRedLineBoundaryScreen />, service);
        fireEvent.press(screen.getByText('pick-document'));
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() =>
            expect(logSpy).toHaveBeenCalledWith(
                'Error uploading red line boundary: ',
                expect.any(Error),
            ),
        );
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(await screen.findByText('Upload failed')).toBeOnTheScreen();
        fireEvent.press(screen.getByText('OK'));
        await waitFor(() => expect(screen.queryByText('Upload failed')).not.toBeOnTheScreen());
    });
});

describe('UploadRedLineBoundaryScreen for another visit', () => {
    const copied = () => createMockService({
        getBoundaryImage: jest.fn().mockResolvedValue({ status: 'ready', url: 'file:///copied.png' }),
    });

    it('keeps the copied boundary without uploading it again', async () => {
        const visit = { boundaryCopied: true };
        setRouteParams({ surveyId: 'survey-1', visit });
        const service = copied();
        renderWithService(<UploadRedLineBoundaryScreen />, service);
        expect(await screen.findByText('file:///copied.png')).toBeOnTheScreen();

        fireEvent.press(screen.getByText('Continue'));

        expect(mockNavigate).toHaveBeenCalledWith('AddSurveyorScreen', { surveyId: 'survey-1', visit });
        expect(service.setBoundaryImage).not.toHaveBeenCalled();
    });

    it('uploads a replacement, and asks for the positions to be checked', async () => {
        setRouteParams({ surveyId: 'survey-1', visit: { boundaryCopied: true } });
        const service = copied();
        renderWithService(<UploadRedLineBoundaryScreen />, service);
        fireEvent.press(await screen.findByText('file:///copied.png'));
        expect(screen.getByText(/Check them against this image/)).toBeOnTheScreen();
        fireEvent.press(screen.getByText('Continue'));
        await waitFor(() => expect(service.setBoundaryImage).toHaveBeenCalled());
    });

    it('asks for the boundary when there was none to copy', () => {
        setRouteParams({ surveyId: 'survey-1', visit: { boundaryCopied: false } });
        renderWithService(<UploadRedLineBoundaryScreen />, createMockService());
        expect(screen.getByText(/There was no boundary to copy/)).toBeOnTheScreen();
        expect(screen.getByLabelText('Continue')).toBeDisabled();
    });
});
