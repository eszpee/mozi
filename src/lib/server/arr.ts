import { sql } from 'drizzle-orm';
import { PLEX_TOKEN, PLEX_URL, RADARR_API_KEY, RADARR_URL } from '$app/env/private';
import { db, schema } from '#lib/server/db/index.ts';
import {
	computeAvailability,
	type AvailabilityStatus,
	plexPartFor,
	type PlexMovieItem,
	type PlexPart,
	tmdbIdsFromPlexGuids,
	type RadarrMovie,
	type RadarrQueueItem
} from './availability.ts';

const TIMEOUT = 15_000;

export const radarrConfigured = () => !!(RADARR_URL && RADARR_API_KEY);
export const plexConfigured = () => !!(PLEX_URL && PLEX_TOKEN);

async function radarr<T>(path: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(`${RADARR_URL}/api/v3${path}`, {
		...init,
		headers: { 'x-api-key': RADARR_API_KEY, 'content-type': 'application/json', ...init.headers },
		signal: AbortSignal.timeout(TIMEOUT)
	});
	if (!res.ok) throw new Error(`Radarr ${path}: ${res.status} ${await res.text()}`);
	return res.json() as Promise<T>;
}

async function plex<T>(path: string): Promise<T> {
	const url = new URL(path, PLEX_URL);
	url.searchParams.set('X-Plex-Token', PLEX_TOKEN);
	const res = await fetch(url, {
		headers: { accept: 'application/json' },
		signal: AbortSignal.timeout(TIMEOUT)
	});
	if (!res.ok) throw new Error(`Plex ${path}: ${res.status}`);
	return res.json() as Promise<T>;
}

async function plexMovies(): Promise<PlexMovieItem[]> {
	type Sections = { MediaContainer: { Directory?: { key: string; type: string }[] } };
	type Items = { MediaContainer: { Metadata?: PlexMovieItem[] } };
	const sections = await plex<Sections>('/library/sections');
	const movieSections = (sections.MediaContainer.Directory ?? []).filter((d) => d.type === 'movie');
	const items: PlexMovieItem[] = [];
	for (const section of movieSections) {
		const res = await plex<Items>(`/library/sections/${section.key}/all?includeGuids=1`);
		items.push(...(res.MediaContainer.Metadata ?? []));
	}
	return items;
}

async function plexMovieTmdbIds(): Promise<number[]> {
	return (await plexMovies()).flatMap((item) => tmdbIdsFromPlexGuids(item.Guid));
}

/** The movie's file in Plex, or null when Plex isn't set up or doesn't have it. */
export async function findPlexPart(tmdbId: number): Promise<PlexPart | null> {
	if (!plexConfigured()) return null;
	return plexPartFor(await plexMovies(), tmdbId);
}

/**
 * Starts streaming a Plex file, forwarding the client's range headers so downloads
 * can resume. Only the wait for Plex's response is timed: the body may take hours.
 */
export async function fetchPlexFile(
	part: PlexPart,
	headers: Headers,
	signal: AbortSignal
): Promise<Response> {
	const url = new URL(part.key, PLEX_URL);
	url.searchParams.set('download', '1');
	url.searchParams.set('X-Plex-Token', PLEX_TOKEN);
	const forwarded = new Headers();
	for (const name of ['range', 'if-range']) {
		const value = headers.get(name);
		if (value) forwarded.set(name, value);
	}
	const timeout = AbortSignal.timeout(TIMEOUT);
	const controller = new AbortController();
	const abort = () => controller.abort();
	signal.addEventListener('abort', abort, { once: true });
	timeout.addEventListener('abort', abort, { once: true });
	try {
		return await fetch(url, { headers: forwarded, signal: controller.signal });
	} finally {
		timeout.removeEventListener('abort', abort);
	}
}

export type SyncResult = { at: number; count: number; error: string | null };
let lastSync: SyncResult | null = null;
export const getLastSync = () => lastSync;

/** Rebuilds the availability table from Plex and Radarr. Either source may be missing. */
export async function syncAvailability(): Promise<SyncResult> {
	try {
		const [plexIds, movies, queue] = await Promise.all([
			plexConfigured() ? plexMovieTmdbIds() : Promise.resolve([]),
			radarrConfigured() ? radarr<RadarrMovie[]>('/movie') : Promise.resolve([]),
			radarrConfigured()
				? radarr<{ records: RadarrQueueItem[] }>('/queue?pageSize=500').then((q) => q.records)
				: Promise.resolve([])
		]);
		const status = computeAvailability(plexIds, movies, queue);
		const syncedAt = new Date();
		db.transaction((tx) => {
			tx.delete(schema.availability).run();
			for (const [tmdbId, s] of status) {
				tx.insert(schema.availability).values({ tmdbId, status: s, syncedAt }).run();
			}
		});
		lastSync = { at: syncedAt.getTime(), count: status.size, error: null };
	} catch (e) {
		console.error('Availability sync failed', e);
		lastSync = { at: Date.now(), count: lastSync?.count ?? 0, error: String(e) };
	}
	return lastSync;
}

export function availabilityMap(): Map<number, AvailabilityStatus> {
	const rows = db.select().from(schema.availability).all();
	return new Map(rows.map((r) => [r.tmdbId, r.status]));
}

/** Shows a just-requested movie as "Keressük" until the next sync sees it in Radarr. */
export function markRequested(tmdbId: number) {
	db.insert(schema.availability)
		.values({ tmdbId, status: 'requested' })
		.onConflictDoNothing()
		.run();
}

export function availabilityCount(): number {
	return db.get<{ n: number }>(sql`select count(*) as n from availability`)?.n ?? 0;
}
