import { describe, expect, it } from 'vitest';
import { describeEvent } from './event-labels.ts';

const names = (id: number) => (id === 2 ? 'Bea' : '?');
const ev = (type: string, extra: Partial<Parameters<typeof describeEvent>[0]> = {}) =>
	describeEvent({ type, route: null, path: null, detail: null, ...extra }, names);

describe('describeEvent', () => {
	it('names votes, views and the member an action was about', () => {
		expect(ev('vote', { detail: { value: '-1' } })).toBe('szavazott: 👎');
		expect(ev('view', { route: '/watched' })).toBe('megnyitotta: Láttuk már');
		expect(ev('view', { route: '/movie/[id]' })).toBe('megnyitotta');
		expect(ev('attend', { detail: { userId: '2', attending: 'false' } })).toBe(
			'nem jön a következő estére: Bea'
		);
		expect(ev('remove', { route: '/admin', detail: { userId: '2' } })).toBe(
			'eltávolította a tagot: Bea'
		);
		expect(ev('remove', { route: '/movie/[id]' })).toBe('törölte a filmet');
		expect(ev('unvote')).toBe('visszavonta a szavazatát');
	});

	it('falls back to the raw type and path', () => {
		expect(ev('frobnicate', { path: '/x' })).toBe('frobnicate (/x)');
	});
});
