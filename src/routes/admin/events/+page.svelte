<script lang="ts">
	import { goto } from '$app/navigation';
	import Avatar from '#lib/components/Avatar.svelte';
	import { describeEvent } from '#lib/event-labels.ts';
	import { formatDate } from '#lib/ui.ts';

	let { data } = $props();

	let names = $derived(new Map(data.members.map((m) => [m.id, m.name])));
	const time = new Intl.DateTimeFormat('hu-HU', { hour: '2-digit', minute: '2-digit' });

	// One heading per day, newest first.
	let days = $derived.by(() => {
		const out: { day: string; events: typeof data.events }[] = [];
		for (const e of data.events) {
			const day = formatDate(e.at);
			if (out.at(-1)?.day !== day) out.push({ day, events: [] });
			out.at(-1)!.events.push(e);
		}
		return out;
	});

	function query(over: Record<string, string | null>) {
		const merged: Record<string, string | null> = {
			user: data.filter.userId ? String(data.filter.userId) : null,
			views: data.filter.hideViews ? '0' : null,
			...over
		};
		const s = Object.entries(merged)
			.filter(([, v]) => v)
			.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
			.join('&');
		return `?${s}`;
	}
</script>

<svelte:head><title>Eseménynapló · mozi</title></svelte:head>

<div class="wrap page">
	<p class="back"><a href="/admin">← Admin</a></p>
	<h1>Eseménynapló</h1>

	<div class="filters">
		<label>
			<span class="sr-only">Tag</span>
			<select
				class="input"
				value={data.filter.userId ?? ''}
				onchange={(e) => goto(query({ user: e.currentTarget.value || null }))}
			>
				<option value="">Mindenki</option>
				{#each data.members as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
			</select>
		</label>
		<label class="check">
			<input
				type="checkbox"
				checked={data.filter.hideViews}
				onchange={(e) => goto(query({ views: e.currentTarget.checked ? '0' : null }))}
			/>
			Oldalmegnyitások nélkül
		</label>
	</div>

	{#if days.length === 0}
		<p class="faint">Még nincs esemény.</p>
	{/if}

	{#each days as d (d.day)}
		<section>
			<h2>{d.day}</h2>
			<ol class="events">
				{#each d.events as e (e.id)}
					<li class:view={e.type === 'view'}>
						<time class="faint" datetime={new Date(e.at).toISOString()}>{time.format(e.at)}</time>
						{#if e.userId}
							<Avatar seed={e.avatarSeed ?? ''} name={e.nickname ?? e.email ?? ''} size={22} />
							<strong>{e.nickname ?? e.email}</strong>
						{:else}
							<span class="faint">ismeretlen</span>
						{/if}
						<span class="what">
							{describeEvent(
								e,
								(id) => names.get(id) ?? '?'
							)}{#if e.movieTitle && e.movieDeleted}<span class="movie"
									>{e.movieTitle} (törölve)</span
								>{:else if e.movieTitle}<a class="movie" href="/movie/{e.movieId}">{e.movieTitle}</a
								>{/if}
						</span>
						{#if e.ip || e.detail?.userAgent}
							<span class="faint meta" title={e.detail?.userAgent ?? ''}>{e.ip ?? ''}</span>
						{/if}
					</li>
				{/each}
			</ol>
		</section>
	{/each}

	{#if data.olderThan}
		<a class="btn btn-small older" href={query({ before: String(data.olderThan) })}>Régebbiek</a>
	{/if}
</div>

<style>
	.page {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding-top: 20px;
		max-width: 820px;
	}

	.back {
		margin: 0;
		font-size: 14px;
	}

	.back a {
		color: var(--text-muted);
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
	}

	.filters select {
		width: auto;
	}

	.check {
		display: flex;
		gap: 6px;
		align-items: center;
		font-size: 14px;
		color: var(--text-muted);
	}

	h2 {
		font-size: 16px;
		margin: 8px 0 6px;
	}

	.events {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	.events li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
		font-size: 14px;
	}

	.events li.view {
		color: var(--text-muted);
	}

	time {
		width: 42px;
		font-variant-numeric: tabular-nums;
		font-size: 13px;
	}

	.what .movie {
		margin-left: 0.3em;
	}

	.what a {
		color: inherit;
		text-decoration-color: var(--line-strong);
		text-underline-offset: 3px;
	}

	.meta {
		margin-left: auto;
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}

	.older {
		align-self: flex-start;
	}

	.faint {
		color: var(--text-faint);
	}
</style>
