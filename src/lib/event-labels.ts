import { voteEmoji } from '#lib/ui.ts';
import type { VoteValue } from '#lib/scoring.ts';

/** Names for the pages a view can land on, by SvelteKit route id. */
const PAGES: Record<string, string> = {
	'/': 'Filmek',
	'/movie/[id]': 'film',
	'/watched': 'Láttuk már',
	'/comments': 'Beszélgetések',
	'/votes': 'Szavazatok',
	'/add': 'Ajánlás',
	'/night': 'Következő este',
	'/welcome': 'Bemutatkozás',
	'/admin': 'Admin',
	'/admin/events': 'Eseménynapló'
};

export type LoggedEvent = {
	type: string;
	route: string | null;
	path: string | null;
	detail: Record<string, string> | null;
};

/**
 * What happened, in Hungarian, without the movie (shown next to it as a link).
 * `memberName` resolves the member an admin or attendance action was about.
 */
export function describeEvent(e: LoggedEvent, memberName: (id: number) => string): string {
	const d = e.detail ?? {};
	const other = () => (d.userId ? memberName(Number(d.userId)) : '?');
	switch (e.type) {
		case 'login':
			return 'bejelentkezett';
		case 'join':
			return 'csatlakozott a meghívóval';
		case 'logout':
			return 'kijelentkezett';
		case 'view':
			return e.route === '/movie/[id]'
				? 'megnyitotta'
				: `megnyitotta: ${(e.route && PAGES[e.route]) ?? e.path ?? '?'}`;
		case 'vote':
			return `szavazott: ${d.value ? voteEmoji(Number(d.value) as VoteValue) : '?'}`;
		case 'unvote':
			return 'visszavonta a szavazatát';
		case 'seen':
			return 'bejelölte: „Már láttam”';
		case 'unseen':
			return 'levette: „Már láttam”';
		case 'attend':
			return `${d.attending === 'true' ? 'jön' : 'nem jön'} a következő estére: ${other()}`;
		case 'recommend':
			return 'ajánlotta';
		case 'comment':
			return 'hozzászólt';
		case 'editComment':
			return 'szerkesztette a hozzászólását';
		case 'deleteComment':
			return 'törölt egy hozzászólást';
		case 'watched':
			return 'megnézettnek jelölte';
		case 'undo':
			return 'visszavonta a megnézettet';
		case 'download':
			return 'letöltési linket kért';
		case 'file':
			return 'elindította a letöltést';
		case 'request':
			return 'letöltést kért a Seerrben';
		case 'remove':
			return e.route === '/admin' ? `eltávolította a tagot: ${other()}` : 'törölte a filmet';
		case 'rotate':
			return 'lecserélte a meghívólinket';
		case 'sync':
			return 'Plex-szinkront indított';
		case 'save':
			return e.route === '/night' ? 'módosította a következő estét' : 'beállította a nevét';
		default:
			return `${e.type} (${e.path ?? e.route ?? '?'})`;
	}
}
