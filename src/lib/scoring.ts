export type VoteValue = 1 | 0 | -1;
export type Vote = { userId: number; value: VoteValue };

export const SORTS = {
	best: 'Legjobb tipp',
	liked: 'Legnépszerűbb',
	hated: 'Legkevésbé utált',
	controversial: 'Legmegosztóbb',
	rated: 'Legjobb értékelés',
	released: 'Legújabb',
	added: 'Legutóbb ajánlott'
} as const;
export type SortKey = keyof typeof SORTS;

export const isSortKey = (s: string | null): s is SortKey => !!s && s in SORTS;

/**
 * `up` / `meh` / `down` are head counts. `upWeighted` / `downWeighted` add up each voter's
 * generosity weight instead (see `voterWeights`); with no weights they equal the counts.
 */
export type Tally = {
	up: number;
	meh: number;
	down: number;
	score: number;
	upWeighted: number;
	downWeighted: number;
};

/** A 👎 weighs more than a 👍: one strong veto should sink a movie faster than one fan lifts it. */
export const DOWN_WEIGHT = 1.5;

/**
 * "Best bet" weights. Votes dominate: a 🤷 is a small minus (lukewarm is not a reason to
 * pick it), and the TMDB rating only breaks near-ties: even a 4-point rating gap (0.8) is
 * worth less than one 👍.
 */
export const MEH_WEIGHT = -0.5;
export const RATING_WEIGHT = 0.2;
export const RATING_PIVOT = 6.5;
/** Per person who has already seen it: practically a tiebreaker. */
export const SEEN_WEIGHT = 0.05;

export function bestBetScore(t: Tally, rating?: number | null, seen = 0): number {
	const ratingBonus = rating == null ? 0 : RATING_WEIGHT * (rating - RATING_PIVOT);
	return (
		t.upWeighted +
		MEH_WEIGHT * t.meh -
		DOWN_WEIGHT * t.downWeighted +
		ratingBonus -
		SEEN_WEIGHT * seen
	);
}

/** One member's voting history: votes on every movie still listed, watched ones included. */
export type VoterHistory = {
	up: number;
	meh: number;
	down: number;
	/** Movies they could have voted on: listed, and not watched before they joined. */
	eligible: number;
};
export type VoterWeight = { up: number; down: number };

/**
 * How strongly a voter's rarity counts: weight = (group rate ÷ their rate) ^ strength.
 * 0 would make everyone equal, 1 fully proportional.
 */
export const GENEROSITY_STRENGTH = 0.2;
export const VOTER_WEIGHT_MIN = 0.8;
export const VOTER_WEIGHT_MAX = 1.2;

/**
 * A 👍 from someone who gives one to nearly everything counts a bit less than one from a
 * critical or selective voter; likewise for 👎. How often someone gives a 👍 is measured two
 * ways, both against the group: as a share of their own votes (critical voters) and as a share
 * of all movies they could vote on (selective voters). The weight blends the two (geometric
 * mean) and stays within [VOTER_WEIGHT_MIN, VOTER_WEIGHT_MAX].
 */
export function voterWeights(history: ReadonlyMap<number, VoterHistory>): Map<number, VoterWeight> {
	const all = [...history.values()];
	const sum = (f: (h: VoterHistory) => number) => all.reduce((s, h) => s + f(h), 0);
	const cast = (h: VoterHistory) => h.up + h.meh + h.down;
	const totalCast = sum(cast);
	const totalEligible = sum((h) => h.eligible);

	const weightFor = (key: 'up' | 'down') => {
		const given = sum((h) => h[key]);
		return (h: VoterHistory) => {
			if (given === 0 || cast(h) === 0 || h.eligible === 0) return 1;
			// (group ÷ theirs) for both measures; a voter who never gives one lands on the max.
			const ratio =
				(given / totalCast / (h[key] / cast(h))) * (given / totalEligible / (h[key] / h.eligible));
			return Math.min(
				VOTER_WEIGHT_MAX,
				Math.max(VOTER_WEIGHT_MIN, ratio ** (GENEROSITY_STRENGTH / 2))
			);
		};
	};
	const up = weightFor('up');
	const down = weightFor('down');
	return new Map([...history].map(([id, h]) => [id, { up: up(h), down: down(h) }]));
}

/**
 * Counts votes, optionally only those cast by `voters` (e.g. the next night's attendees).
 * `weights` (from `voterWeights`) feed the weighted sums; anyone missing counts as 1.
 */
export function tally(
	votes: Vote[],
	voters?: ReadonlySet<number>,
	weights?: ReadonlyMap<number, VoterWeight>
): Tally {
	let up = 0;
	let meh = 0;
	let down = 0;
	let upWeighted = 0;
	let downWeighted = 0;
	for (const v of votes) {
		if (voters && !voters.has(v.userId)) continue;
		const w = weights?.get(v.userId);
		if (v.value === 1) {
			up++;
			upWeighted += w?.up ?? 1;
		} else if (v.value === -1) {
			down++;
			downWeighted += w?.down ?? 1;
		} else meh++;
	}
	return { up, meh, down, score: up - DOWN_WEIGHT * down, upWeighted, downWeighted };
}

/**
 * `rating` is the TMDB rating (0–10); `released` is an ISO date or just a year.
 * Both are optional and missing values sort last.
 */
type Rankable = {
	tally: Tally;
	addedAt: number;
	rating?: number | null;
	released?: string | null;
	/** People (in the ranking scope) who have already seen it. */
	seen?: number;
};

const byNewest = (a: Rankable, b: Rankable) => b.addedAt - a.addedAt;

const COMPARATORS: Record<SortKey, (a: Rankable, b: Rankable) => number> = {
	best: (a, b) =>
		bestBetScore(b.tally, b.rating, b.seen) - bestBetScore(a.tally, a.rating, a.seen) ||
		b.tally.up - a.tally.up ||
		byNewest(a, b),
	liked: (a, b) => b.tally.up - a.tally.up || a.tally.down - b.tally.down || byNewest(a, b),
	hated: (a, b) => a.tally.down - b.tally.down || b.tally.up - a.tally.up || byNewest(a, b),
	controversial: (a, b) =>
		Math.min(b.tally.up, b.tally.down) - Math.min(a.tally.up, a.tally.down) ||
		total(b.tally) - total(a.tally) ||
		byNewest(a, b),
	// Unrated movies go last.
	rated: (a, b) =>
		(b.rating ?? -1) - (a.rating ?? -1) || b.tally.score - a.tally.score || byNewest(a, b),
	released: (a, b) => (b.released ?? '').localeCompare(a.released ?? '') || byNewest(a, b),
	added: byNewest
};

function total(t: Tally) {
	return t.up + t.meh + t.down;
}

/** Returns a new array sorted by `key`; ties fall back to newest first. */
export function rank<T extends Rankable>(items: T[], key: SortKey): T[] {
	return [...items].sort(COMPARATORS[key]);
}
