import { describe, expect, it } from 'vitest';
import {
	rank,
	tally,
	voterWeights,
	VOTER_WEIGHT_MAX,
	VOTER_WEIGHT_MIN,
	type Vote,
	type VoterHistory,
	type VoteValue
} from './scoring.ts';

const votes = (...values: VoteValue[]): Vote[] =>
	values.map((value, i) => ({ userId: i + 1, value }));

function item(name: string, v: Vote[], addedAt = 0, voters?: Set<number>) {
	return { name, addedAt, tally: tally(v, voters) };
}

const names = (xs: { name: string }[]) => xs.map((x) => x.name);

describe('tally', () => {
	it('counts votes and weighs a thumbs-down at 1.5', () => {
		expect(tally(votes(1, 1, 0, -1))).toEqual({
			up: 2,
			meh: 1,
			down: 1,
			score: 0.5,
			upWeighted: 2,
			downWeighted: 1
		});
	});

	it('only counts the given voters', () => {
		expect(tally(votes(1, -1, -1), new Set([1, 3]))).toEqual({
			up: 1,
			meh: 0,
			down: 1,
			score: -0.5,
			upWeighted: 1,
			downWeighted: 1
		});
	});

	it('adds up voter weights for 👍 and 👎', () => {
		const weights = new Map([
			[1, { up: 0.8, down: 1 }],
			[2, { up: 1.2, down: 1.1 }]
		]);
		const t = tally(votes(1, 1, -1), undefined, weights);
		expect(t.upWeighted).toBeCloseTo(2);
		expect(t.downWeighted).toBe(1); // voter 3 has no weight: counts as 1
		expect(t.up).toBe(2);
	});
});

describe('voterWeights', () => {
	const h = (up: number, meh: number, down: number, eligible: number): VoterHistory => ({
		up,
		meh,
		down,
		eligible
	});

	it('weighs a 👍 from a generous voter less than one from a critical or selective one', () => {
		const w = voterWeights(
			new Map([
				[1, h(18, 1, 1, 20)], // 👍 to nearly everything
				[2, h(5, 10, 5, 20)], // critical
				[3, h(3, 0, 0, 20)] // votes rarely
			])
		);
		expect(w.get(1)!.up).toBeLessThan(1);
		expect(w.get(2)!.up).toBeGreaterThan(1);
		expect(w.get(3)!.up).toBeGreaterThan(1);
		// The critical voter gives the most 👎, so theirs counts less than the others'.
		expect(w.get(2)!.down).toBeLessThan(w.get(1)!.down);
	});

	it('keeps every weight within the band; never giving a 👎 earns the top 👎 weight', () => {
		const w = voterWeights(
			new Map([
				[1, h(100, 0, 0, 100)],
				[2, h(1, 0, 50, 100)]
			])
		);
		for (const { up, down } of w.values()) {
			for (const x of [up, down]) {
				expect(x).toBeGreaterThanOrEqual(VOTER_WEIGHT_MIN);
				expect(x).toBeLessThanOrEqual(VOTER_WEIGHT_MAX);
			}
		}
		expect(w.get(1)!.down).toBe(VOTER_WEIGHT_MAX);
	});

	it('gives 1 to members with no votes, and to everyone when nobody gave that vote', () => {
		const w = voterWeights(
			new Map([
				[1, h(0, 0, 0, 10)],
				[2, h(4, 2, 0, 10)],
				[3, h(0, 0, 0, 0)]
			])
		);
		expect(w.get(1)).toEqual({ up: 1, down: 1 });
		expect(w.get(3)).toEqual({ up: 1, down: 1 });
		expect(w.get(2)!.down).toBe(1);
		expect(Number.isFinite(w.get(2)!.up)).toBe(true);
	});
});

describe('rank', () => {
	const a = item('a', votes(1, 1, 1, -1), 1); // score 1.5, up 3, down 1
	const b = item('b', votes(1, 1), 2); // score 2, up 2, down 0
	const c = item('c', votes(1, 1, -1, -1), 3); // score -1, up 2, down 2
	const d = item('d', [], 4); // no votes, newest

	it('best bet sorts by weighted score', () => {
		expect(names(rank([a, b, c, d], 'best'))).toEqual(['b', 'a', 'd', 'c']);
	});

	it('best bet counts a 🤷 as a small minus', () => {
		const keen = item('keen', votes(1), 1);
		const lukewarm = item('lukewarm', votes(1, 0, 0), 2);
		expect(names(rank([lukewarm, keen], 'best'))).toEqual(['keen', 'lukewarm']);
	});

	it("best bet lets a critical voter's 👍 outweigh a generous one's", () => {
		const weights = new Map([
			[1, { up: 0.8, down: 1 }],
			[2, { up: 1.2, down: 1 }]
		]);
		const generous = {
			name: 'generous',
			addedAt: 2,
			tally: tally([{ userId: 1, value: 1 }], undefined, weights)
		};
		const critical = {
			name: 'critical',
			addedAt: 1,
			tally: tally([{ userId: 2, value: 1 }], undefined, weights)
		};
		expect(names(rank([generous, critical], 'best'))).toEqual(['critical', 'generous']);
	});

	it('best bet uses the TMDB rating to break near-ties, never to beat a thumbs-up', () => {
		const good = { ...item('good', votes(1), 1), rating: 8.5 };
		const meh = { ...item('meh', votes(1), 2), rating: 5.5 };
		const liked = { ...item('liked', votes(1, 1), 3), rating: 5 };
		const great = { ...item('great', votes(1), 4), rating: 9 };
		expect(names(rank([meh, good, liked, great], 'best'))).toEqual([
			'liked',
			'great',
			'good',
			'meh'
		]);
	});

	it('best bet uses having seen it only as a tiebreaker', () => {
		const fresh = item('fresh', votes(1, 1), 1);
		const seen = { ...item('seen', votes(1, 1), 2), seen: 1 };
		const liked = { ...item('liked', votes(1, 1, 1), 3), seen: 4 };
		// Equal votes: the unseen one wins. Four viewers (0.2) don't cancel a third 👍.
		expect(names(rank([seen, fresh, liked], 'best'))).toEqual(['liked', 'fresh', 'seen']);
	});

	it('most liked sorts by thumbs-up, fewer thumbs-down first on ties', () => {
		expect(names(rank([a, b, c, d], 'liked'))).toEqual(['a', 'b', 'c', 'd']);
	});

	it('least hated sorts by fewest thumbs-down, more thumbs-up first on ties', () => {
		expect(names(rank([a, b, c, d], 'hated'))).toEqual(['b', 'd', 'a', 'c']);
	});

	it('most controversial favors movies with both fans and haters', () => {
		expect(names(rank([a, b, c, d], 'controversial'))).toEqual(['c', 'a', 'b', 'd']);
	});

	it('highest rated sorts by TMDB rating, unrated last', () => {
		const rated = [
			{ ...a, rating: 6.1 },
			{ ...b, rating: null },
			{ ...c, rating: 8.4 },
			{ ...d, rating: 7 }
		];
		expect(names(rank(rated, 'rated'))).toEqual(['c', 'd', 'a', 'b']);
	});

	it('newest release sorts by release date, then year-only, unknown last', () => {
		const dated = [
			{ ...a, released: '2023-05-01' },
			{ ...b, released: null },
			{ ...c, released: '1976' },
			{ ...d, released: '2025-11-20' }
		];
		expect(names(rank(dated, 'released'))).toEqual(['d', 'a', 'c', 'b']);
	});

	it('recently added sorts by date added', () => {
		expect(names(rank([a, b, c, d], 'added'))).toEqual(['d', 'c', 'b', 'a']);
	});

	it('scoping to attendees changes the order', () => {
		const attendees = new Set([1, 2]);
		const x = item('x', votes(-1, -1, 1, 1, 1), 1, attendees); // attendees both say no
		const y = item('y', votes(1, 0), 2, attendees);
		expect(names(rank([x, y], 'best'))).toEqual(['y', 'x']);
	});

	it('does not mutate its input', () => {
		const input = [a, b];
		rank(input, 'added');
		expect(names(input)).toEqual(['a', 'b']);
	});
});
