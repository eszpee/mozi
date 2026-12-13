import { and, desc, eq, lt, ne, type SQL } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { db, schema } from '#lib/server/db/index.ts';
import { displayTitle } from '#lib/titles.ts';
import { DETAIL_FIELDS, ViewDeduper, classifyRequest } from './event-log.ts';

/** Half a year is plenty to see who's been around. */
const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

type NewEvent = {
	userId: number | null;
	type: string;
	route?: string | null;
	path?: string | null;
	movieId?: number | null;
	detail?: Record<string, string> | null;
	ip?: string | null;
};

const movieExists = (id: number) =>
	!!db.select({ id: schema.movies.id }).from(schema.movies).where(eq(schema.movies.id, id)).get();

/** Records an event. Logging must never break the request, so failures only reach the log. */
export function logEvent(e: NewEvent) {
	try {
		const movieId = e.movieId && movieExists(e.movieId) ? e.movieId : null;
		db.insert(schema.events)
			.values({
				userId: e.userId,
				type: e.type,
				route: e.route ?? null,
				path: e.path ?? null,
				movieId,
				detail: e.detail && Object.keys(e.detail).length ? e.detail : null,
				ip: e.ip ?? null
			})
			.run();
	} catch (err) {
		console.error('Event log write failed', err);
	}
}

export function clientIp(event: Pick<RequestEvent, 'getClientAddress'>): string | null {
	try {
		return event.getClientAddress();
	} catch {
		return null;
	}
}

/** The fields to keep from a posted form; read before the action consumes the body. */
export async function readDetail(request: Request): Promise<Record<string, string>> {
	try {
		const form = await request.formData();
		const detail: Record<string, string> = {};
		for (const name of DETAIL_FIELDS) {
			const value = form.get(name);
			if (typeof value === 'string' && value.length <= 40) detail[name] = value;
		}
		return detail;
	} catch {
		return {};
	}
}

const deduper = new ViewDeduper();

/** Logs a signed-in member's page view or form action, after it has been handled. */
export function logRequest(
	event: RequestEvent,
	response: Response,
	userId: number,
	detail: Record<string, string>
) {
	const { url, request, route, params } = event;
	const kind = classifyRequest({
		method: request.method,
		pathname: url.pathname,
		routeId: route.id,
		search: url.search,
		isDataRequest: event.isDataRequest,
		accept: request.headers.get('accept') ?? '',
		status: response.status
	});
	if (!kind || !deduper.shouldLog(userId, url.pathname, kind.kind)) return;

	let movieId = Number(detail.movieId) || (route.id === '/movie/[id]' ? Number(params.id) : 0);
	if (!movieId && detail.tmdbId) {
		movieId =
			db
				.select({ id: schema.movies.id })
				.from(schema.movies)
				.where(eq(schema.movies.tmdbId, Number(detail.tmdbId)))
				.get()?.id ?? 0;
	}
	logEvent({
		userId,
		type: kind.type,
		route: route.id,
		path: url.pathname,
		movieId: movieId || null,
		detail,
		ip: clientIp(event)
	});
}

export function pruneEvents(now = Date.now()) {
	db.delete(schema.events)
		.where(lt(schema.events.at, new Date(now - RETENTION_MS)))
		.run();
}

export type EventFilter = { userId?: number; hideViews?: boolean; before?: number };
export const EVENTS_PAGE = 200;

/** Newest first, a page at a time, with who did it and on which movie. */
export function listEvents(f: EventFilter = {}) {
	const where: SQL[] = [];
	if (f.userId) where.push(eq(schema.events.userId, f.userId));
	if (f.hideViews) where.push(ne(schema.events.type, 'view'));
	if (f.before) where.push(lt(schema.events.id, f.before));
	return db
		.select({
			id: schema.events.id,
			at: schema.events.at,
			type: schema.events.type,
			route: schema.events.route,
			path: schema.events.path,
			detail: schema.events.detail,
			ip: schema.events.ip,
			userId: schema.events.userId,
			nickname: schema.users.nickname,
			email: schema.users.email,
			avatarSeed: schema.users.avatarSeed,
			movieId: schema.events.movieId,
			movieMeta: schema.movies.meta
		})
		.from(schema.events)
		.leftJoin(schema.users, eq(schema.users.id, schema.events.userId))
		.leftJoin(schema.movies, eq(schema.movies.id, schema.events.movieId))
		.where(and(...where))
		.orderBy(desc(schema.events.id))
		.limit(EVENTS_PAGE)
		.all()
		.map(({ movieMeta, at, ...e }) => ({
			...e,
			at: at.getTime(),
			movieTitle: movieMeta ? displayTitle(movieMeta).main : null
		}));
}
