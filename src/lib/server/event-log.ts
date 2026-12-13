/** Decides which requests go into the admin's event log, and as what. No database here. */

export type RequestInfo = {
	method: string;
	pathname: string;
	/** The SvelteKit route id, null when no route matched. */
	routeId: string | null;
	search: string;
	isDataRequest: boolean;
	accept: string;
	status: number;
};

export type Classified = { type: string; kind: 'view' | 'action' };

// Endpoints, not pages: images, search-as-you-type, health checks, sign-in plumbing.
// Downloads (/dl/) and sign-ins are logged where they happen, with more detail.
const SKIPPED = ['/avatar/', '/api/', '/healthz', '/dl/', '/auth/google', '/dev/', '/robots.txt'];

/** Form fields worth keeping: ids and choices, never free text such as comments. */
export const DETAIL_FIELDS = ['movieId', 'value', 'userId', 'attending', 'commentId', 'tmdbId'];

export function classifyRequest(r: RequestInfo): Classified | null {
	if (!r.routeId || SKIPPED.some((p) => r.pathname.startsWith(p))) return null;
	if (r.method === 'POST') {
		if (r.pathname === '/auth/logout') return { type: 'logout', kind: 'action' };
		// Form actions are posted to `?/name`; the default action has no name.
		const action = /^\?\/([\w-]+)/.exec(r.search)?.[1];
		return { type: action ?? 'post', kind: 'action' };
	}
	if (r.method !== 'GET' || r.status !== 200) return null;
	if (r.isDataRequest || r.accept.includes('text/html')) return { type: 'view', kind: 'view' };
	return null;
}

/** Ten minutes: a reload, or the refresh after a vote, isn't a new visit. */
export const VIEW_REPEAT_MS = 10 * 60 * 1000;

/**
 * Drops a view of the page the member was just on: SvelteKit reloads a page's data
 * after every form action, and people reload. Any logged event counts as "being there".
 */
export class ViewDeduper {
	#last = new Map<number, { path: string; at: number }>();

	shouldLog(userId: number, path: string, kind: 'view' | 'action', now = Date.now()): boolean {
		const last = this.#last.get(userId);
		this.#last.set(userId, { path, at: now });
		if (kind === 'action') return true;
		return !(last && last.path === path && now - last.at < VIEW_REPEAT_MS);
	}
}
