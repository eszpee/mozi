import { error } from '@sveltejs/kit';
import { asc } from 'drizzle-orm';
import { db, schema } from '#lib/server/db/index.ts';
import { EVENTS_PAGE, listEvents } from '#lib/server/events.ts';

export function load({ locals, url }) {
	if (!locals.admin) error(404, 'Nincs ilyen oldal');
	const num = (name: string) => {
		const n = Number(url.searchParams.get(name));
		return Number.isInteger(n) && n > 0 ? n : undefined;
	};
	const userId = num('user');
	const hideViews = url.searchParams.get('views') === '0';
	const rows = listEvents({ userId, hideViews, before: num('before') });
	const events = rows.slice(0, EVENTS_PAGE);
	const members = db
		.select({
			id: schema.users.id,
			nickname: schema.users.nickname,
			email: schema.users.email
		})
		.from(schema.users)
		.orderBy(asc(schema.users.nickname))
		.all()
		.map((m) => ({ id: m.id, name: m.nickname ?? m.email }));
	return {
		events,
		members,
		filter: { userId: userId ?? null, hideViews },
		olderThan: rows.length > EVENTS_PAGE ? events[events.length - 1].id : null
	};
}
