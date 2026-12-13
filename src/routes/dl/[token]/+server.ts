import { error } from '@sveltejs/kit';
import { resolveDownloadLink } from '#lib/server/downloads.ts';
import { fetchPlexFile, findPlexPart } from '#lib/server/arr.ts';
import { clientIp, logEvent } from '#lib/server/events.ts';

const PASSED_HEADERS = [
	'content-type',
	'content-length',
	'content-range',
	'content-disposition',
	'accept-ranges',
	'last-modified',
	'etag'
];

/** Streams the movie's file from Plex to whoever holds the link; no sign-in needed. */
export async function GET(event) {
	const { params, request } = event;
	const link = resolveDownloadLink(params.token);
	if (!link) error(404, 'Ez a letöltési link lejárt vagy nem létezik.');

	let upstream: Response | null = null;
	try {
		const part = await findPlexPart(link.tmdbId);
		if (part) upstream = await fetchPlexFile(part, request.headers, request.signal);
	} catch (e) {
		console.error('Plex download failed', e);
		error(502, 'A Plex most nem érhető el.');
	}
	if (!upstream) error(404, 'Ez a film most nincs meg a Plexben.');
	if (!upstream.ok) {
		await upstream.body?.cancel();
		if (upstream.status === 416) return new Response(null, { status: 416 });
		console.error('Plex download failed', upstream.status);
		error(502, 'A Plex most nem érhető el.');
	}

	// One entry per download: resumed parts and players' range probes aren't new downloads.
	const range = request.headers.get('range');
	if (request.method === 'GET' && (!range || /^bytes=0-/.test(range))) {
		logEvent({
			userId: link.userId,
			type: 'file',
			route: '/dl/[token]',
			movieId: link.movieId,
			detail: { userAgent: (request.headers.get('user-agent') ?? '').slice(0, 120) },
			ip: clientIp(event)
		});
	}

	const headers = new Headers({
		'cache-control': 'private, no-store',
		// nginx would otherwise spool up to a gigabyte of the file to its temp dir.
		'x-accel-buffering': 'no'
	});
	for (const name of PASSED_HEADERS) {
		const value = upstream.headers.get(name);
		if (value) headers.set(name, value);
	}
	return new Response(upstream.body, { status: upstream.status, headers });
}
