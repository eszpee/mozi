import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import { db, schema } from '#lib/server/db/index.ts';
import { generateToken, hashToken } from '#lib/server/auth/tokens.ts';

/** Long enough to start a big download on a slow line and resume it the next day. */
export const LINK_LIFETIME = 48 * 60 * 60 * 1000;

/** A new personal link to the movie's file; expired links are swept on the way. */
export function createDownloadLink(
	movieId: number,
	userId: number,
	now = Date.now()
): { token: string; expiresAt: Date } {
	db.delete(schema.downloadLinks)
		.where(lt(schema.downloadLinks.expiresAt, new Date(now)))
		.run();
	const token = generateToken();
	const expiresAt = new Date(now + LINK_LIFETIME);
	db.insert(schema.downloadLinks)
		.values({ tokenHash: hashToken(token), movieId, userId, expiresAt })
		.run();
	return { token, expiresAt };
}

export type DownloadLink = { tmdbId: number; movieId: number; userId: number };

/** What a live link points at, or null if it's unknown, expired or its movie was removed. */
export function resolveDownloadLink(token: string, now = Date.now()): DownloadLink | null {
	const row = db
		.select({
			tmdbId: schema.movies.tmdbId,
			movieId: schema.downloadLinks.movieId,
			userId: schema.downloadLinks.userId
		})
		.from(schema.downloadLinks)
		.innerJoin(schema.movies, eq(schema.movies.id, schema.downloadLinks.movieId))
		.where(
			and(
				eq(schema.downloadLinks.tokenHash, hashToken(token)),
				gt(schema.downloadLinks.expiresAt, new Date(now)),
				isNull(schema.movies.deletedAt)
			)
		)
		.get();
	return row ?? null;
}
