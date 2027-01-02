import { useEffect } from "react";

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockPush = jest.fn();
export const mockPopTo = jest.fn();
export const mockReplace = jest.fn();
export const mockAddListener = jest.fn(
    (_event: string, _callback: () => void): (() => void) => jest.fn(),
);

const routeState: { params: Record<string, unknown> } = { params: {} };

export const useNavigation = () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    push: mockPush,
    popTo: mockPopTo,
    replace: mockReplace,
    addListener: mockAddListener,
});

export const useRoute = () => ({ params: routeState.params });

export const useFocusEffect = (effect: () => void | (() => void)) => {
    useEffect(effect, [effect]);
};

export const setRouteParams = (params: Record<string, unknown>) => {
    routeState.params = params;
};

export const resetNavigationMock = () => {
    mockNavigate.mockReset();
    mockGoBack.mockReset();
    mockPush.mockReset();
    mockPopTo.mockReset();
    mockReplace.mockReset();
    mockAddListener.mockReset();
    mockAddListener.mockImplementation(() => jest.fn());
    routeState.params = {};
};
