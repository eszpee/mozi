import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { getMovie, markWatched, removeMovie } from '#lib/server/movies.ts';
import {
	COMMENT_MAX,
	addComment,
	deleteComment,
	editComment,
	listComments,
	markThreadRead
} from '#lib/server/comments.ts';
import { attendeeIds, openNight } from '#lib/server/nights.ts';
import { activeMembers, toMember } from '#lib/server/users.ts';
import { parseForm, seen, vote } from '#lib/server/actions.ts';
import { requestInSeerr, seerrConfigured } from '#lib/server/seerr.ts';
import { findPlexPart, plexConfigured } from '#lib/server/arr.ts';
import { createDownloadLink } from '#lib/server/downloads.ts';

const movieId = (params: { id: string }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) error(404, 'Nincs ilyen oldal');
	return id;
};

export function load({ params, locals }) {
	const me = locals.user!;
	const movie = getMovie(movieId(params), me.id);
	if (!movie) error(404, 'Nincs ilyen film');

	const night = openNight();
	const attending = attendeeIds(night.id);
	return {
		movie,
		// Opening the movie reads its thread, however the member got here.
		comments: listComments(movie.id, me.id, markThreadRead(movie.id, me.id)),
		attendees: activeMembers()
			.filter((m) => attending.has(m.id))
			.map(toMember),
		canRequest: locals.admin && seerrConfigured() && movie.availability === null,
		canDownload: plexConfigured() && movie.availability === 'plex',
		admin: locals.admin
	};
}

const Body = z.string().trim().min(1, 'Előbb írj valamit').max(COMMENT_MAX, 'Túl hosszú');

export const actions = {
	vote,
	seen,
	watched: ({ params }) => {
		markWatched(movieId(params));
	},
	comment: async ({ params, request, locals }) => {
		const form = await request.formData();
		const parsed = Body.safeParse(form.get('body'));
		if (!parsed.success) return fail(400, { commentError: parsed.error.issues[0].message });
		const id = movieId(params);
		if (!getMovie(id, locals.user!.id)) error(404, 'Nincs ilyen film');
		addComment(id, locals.user!.id, parsed.data);
	},
	editComment: async ({ request, locals }) => {
		const { commentId, body } = await parseForm(
			request,
			z.object({ commentId: z.coerce.number().int().positive(), body: Body })
		);
		editComment(commentId, locals.user!.id, body);
	},
	deleteComment: async ({ request, locals }) => {
		const { commentId } = await parseForm(
			request,
			z.object({ commentId: z.coerce.number().int().positive() })
		);
		deleteComment(commentId, locals.user!.id, locals.admin);
	},
	request: async ({ params, locals }) => {
		if (!locals.admin) error(403, 'Csak adminoknak');
		const movie = getMovie(movieId(params), locals.user!.id);
		if (!movie) error(404, 'Nincs ilyen film');
		try {
			await requestInSeerr(movie.tmdbId);
		} catch (e) {
			console.error('Seerr request failed', e);
			return fail(502, { requestError: 'A Seerr nem fogadta el a kérést.' });
		}
	},
	download: async ({ params, locals, url }) => {
		const movie = getMovie(movieId(params), locals.user!.id);
		if (!movie) error(404, 'Nincs ilyen film');
		let part;
		try {
			part = await findPlexPart(movie.tmdbId);
		} catch (e) {
			console.error('Plex lookup failed', e);
			return fail(502, { downloadError: 'A Plex most nem érhető el.' });
		}
		if (!part) return fail(404, { downloadError: 'Ez a film most nincs meg a Plexben.' });
		const { token } = createDownloadLink(movie.id, locals.user!.id);
		return {
			download: {
				url: `${url.origin}/dl/${token}`,
				file: part.file,
				size: part.size
			}
		};
	},
	remove: ({ params, locals }) => {
		if (!locals.admin) error(403, 'Csak adminoknak');
		removeMovie(movieId(params));
		redirect(303, '/');
	}
};
