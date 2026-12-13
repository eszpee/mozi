import { describe, expect, it } from 'vitest';
import { computeAvailability, plexPartFor, tmdbIdsFromPlexGuids } from './availability.ts';

describe('computeAvailability', () => {
	const radarr = [
		{ id: 1, tmdbId: 100, hasFile: true, monitored: false, isAvailable: true },
		{ id: 2, tmdbId: 200, hasFile: false, monitored: true, isAvailable: true },
		{ id: 3, tmdbId: 300, hasFile: false, monitored: true, isAvailable: true },
		{ id: 4, tmdbId: 400, hasFile: false, monitored: false, isAvailable: true },
		{ id: 5, tmdbId: 600, hasFile: false, monitored: true, isAvailable: true }
	];
	const status = (m: ReturnType<typeof computeAvailability>) => Object.fromEntries(m);

	it('ranks plex over downloading over requested', () => {
		const result = computeAvailability([500, 300], radarr, [{ movieId: 2 }, {}]);
		expect(status(result)).toEqual({
			100: 'plex',
			200: 'downloading',
			300: 'plex',
			500: 'plex',
			600: 'requested'
		});
	});

	it('ignores unmonitored movies without a file', () => {
		expect(computeAvailability([], radarr, []).has(400)).toBe(false);
	});

	it('waits for a movie Radarr does not count as released yet', () => {
		const result = computeAvailability(
			[],
			[
				{ id: 8, tmdbId: 800, hasFile: false, monitored: true, isAvailable: false },
				{ id: 9, tmdbId: 900, hasFile: false, monitored: true, isAvailable: false }
			],
			[{ movieId: 9 }]
		);
		expect(Object.fromEntries(result)).toEqual({ 800: 'waiting', 900: 'downloading' });
	});
});

describe('tmdbIdsFromPlexGuids', () => {
	it('picks the tmdb guid', () => {
		expect(
			tmdbIdsFromPlexGuids([{ id: 'imdb://tt0050083' }, { id: 'tmdb://389' }, { id: 'tvdb://572' }])
		).toEqual([389]);
	});

	it('handles items without guids', () => {
		expect(tmdbIdsFromPlexGuids(undefined)).toEqual([]);
	});
});

describe('plexPartFor', () => {
	const items = [
		{
			Guid: [{ id: 'imdb://tt0050083' }, { id: 'tmdb://389' }],
			Media: [
				{ Part: [{ key: '/library/parts/1/1/file.mkv', size: 4e9, file: '/movies/A/a 720p.mkv' }] },
				{ Part: [{ key: '/library/parts/2/1/file.mkv', size: 9e9, file: '/movies/A/a 1080p.mkv' }] }
			]
		},
		{ Guid: [{ id: 'tmdb://500' }], Media: [{ Part: [{ key: '/library/parts/3/1/file.mp4' }] }] },
		{ Guid: [{ id: 'tmdb://600' }] }
	];

	it('picks the largest file of the movie', () => {
		expect(plexPartFor(items, 389)).toEqual({
			key: '/library/parts/2/1/file.mkv',
			size: 9e9,
			file: 'a 1080p.mkv'
		});
	});

	it('copes with missing sizes and names', () => {
		expect(plexPartFor(items, 500)).toEqual({
			key: '/library/parts/3/1/file.mp4',
			size: 0,
			file: ''
		});
	});

	it('is null when Plex has no file for it', () => {
		expect(plexPartFor(items, 600)).toBeNull();
		expect(plexPartFor(items, 1)).toBeNull();
	});
});
