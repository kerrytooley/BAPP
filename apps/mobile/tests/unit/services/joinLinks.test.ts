import { joinLinkFor, parseJoinLink, JOIN_LINK_HOST } from '@services/joinLinks';

describe('survey join links', () => {
    it('puts the code after the #, so it never reaches the web server', () => {
        expect(JOIN_LINK_HOST).toBe('join.bapp-app.com');
        expect(joinLinkFor('k3x9pq')).toBe('https://join.bapp-app.com/j#k3x9pq');
    });

    it.each([
        ['https://join.bapp-app.com/j#k3x9pq', 'k3x9pq'],
        ['https://join.bapp-app.com/j/#K3X9PQ', 'k3x9pq'],
        ['https://JOIN.bapp-app.com/j#k3x9pq', 'k3x9pq'],
        ['bapp://j#k3x9pq', 'k3x9pq'],
        ['bapp:///j#k3x9pq', 'k3x9pq'],
    ])('reads the code from %s', (url, code) => {
        expect(parseJoinLink(url)).toBe(code);
    });

    it.each([
        'https://join.bapp-app.com/j',
        'https://join.bapp-app.com/j#',
        'https://join.bapp-app.com/j#not-a-code',
        'https://join.bapp-app.com/j#toolong1',
        'https://join.bapp-app.com/other#k3x9pq',
        'https://evil.example.com/j#k3x9pq',
        'https://join.bapp-app.com.evil.example/j#k3x9pq',
        'http://join.bapp-app.com/j#k3x9pq',
        'bapp://other#k3x9pq',
        'exp+bapp://expo-development-client/?url=x',
        'not a url',
        '',
    ])('ignores %s', (url) => {
        expect(parseJoinLink(url)).toBeNull();
    });
});
