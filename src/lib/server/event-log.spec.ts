import { describe, expect, it } from 'vitest';
import { ViewDeduper, VIEW_REPEAT_MS, classifyRequest, type RequestInfo } from './event-log.ts';

const req = (over: Partial<RequestInfo>): RequestInfo => ({
	method: 'GET',
	pathname: '/',
	routeId: '/',
	search: '',
	isDataRequest: false,
	accept: 'text/html',
	status: 200,
	...over
});

describe('classifyRequest', () => {
	it('logs page loads and client-side navigations as views', () => {
		expect(classifyRequest(req({}))).toEqual({ type: 'view', kind: 'view' });
		expect(classifyRequest(req({ accept: '*/*', isDataRequest: true }))).toEqual({
			type: 'view',
			kind: 'view'
		});
	});

	it('names form actions after the action', () => {
		const vote = req({ method: 'POST', routeId: '/movie/[id]', pathname: '/movie/3' });
		expect(classifyRequest({ ...vote, search: '?/vote' })).toEqual({
			type: 'vote',
			kind: 'action'
		});
		expect(classifyRequest({ ...vote, search: '' })).toEqual({ type: 'post', kind: 'action' });
		expect(
			classifyRequest(req({ method: 'POST', pathname: '/auth/logout', routeId: '/auth/logout' }))
		).toEqual({ type: 'logout', kind: 'action' });
	});

	it('skips endpoints, assets, redirects and errors', () => {
		expect(classifyRequest(req({ pathname: '/avatar/x', routeId: '/avatar/[seed]' }))).toBeNull();
		expect(classifyRequest(req({ pathname: '/dl/abc', routeId: '/dl/[token]' }))).toBeNull();
		expect(classifyRequest(req({ routeId: null }))).toBeNull();
		expect(classifyRequest(req({ status: 303 }))).toBeNull();
		expect(classifyRequest(req({ accept: 'image/png' }))).toBeNull();
	});
});

describe('ViewDeduper', () => {
	it('drops a repeat view of the same page, also right after an action there', () => {
		const d = new ViewDeduper();
		expect(d.shouldLog(1, '/movie/3', 'view', 0)).toBe(true);
		expect(d.shouldLog(1, '/movie/3', 'view', 1000)).toBe(false);
		expect(d.shouldLog(1, '/movie/3', 'action', 2000)).toBe(true);
		expect(d.shouldLog(1, '/movie/3', 'view', 2500)).toBe(false);
		expect(d.shouldLog(2, '/movie/3', 'view', 2500)).toBe(true);
		expect(d.shouldLog(1, '/', 'view', 3000)).toBe(true);
		expect(d.shouldLog(1, '/movie/3', 'view', 3500)).toBe(true);
	});

	it('logs the same page again after a while', () => {
		const d = new ViewDeduper();
		d.shouldLog(1, '/', 'view', 0);
		expect(d.shouldLog(1, '/', 'view', VIEW_REPEAT_MS + 1)).toBe(true);
	});
});
