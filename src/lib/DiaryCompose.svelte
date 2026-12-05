<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import RichText from './RichText.svelte';
	import { DIARY_KINDS } from './diary.js';
	import { closeDiary, diary } from './diary.svelte.js';
	import { t } from './i18n.svelte.js';
	import { api, ui } from './ui.svelte.js';

	/**
	 * Writing into the diary (5.12.2026): a few words, what kind of an entry it is — a thought, or something to
	 * look at, to check, to decide — and what it is about. Opened from anywhere with the subject chosen: an
	 * expense's «⋯», a future expense, the diary's own «+».
	 */
	const subjects = $derived(diary.options);
	let body = $state('');
	let problem = $state<string | null>(null);
	let busy = $state(false);
	// each opening starts from what it was opened with
	$effect(() => {
		if (diary.open) ((body = diary.body), (problem = null));
	});
	const answer = $derived(diary.parentId !== null);
	async function save() {
		busy = true;
		try {
			await api('/api/diary', {
				action: 'save',
				...(diary.id ? { id: diary.id } : {}),
				body,
				...(answer ? { parentId: diary.parentId } : { kind: diary.kind, subject: diary.subject, personId: diary.id ? undefined : (diary.personId ?? (ui.view === 'all' ? null : ui.view)) })
			});
			diary.version++;
			closeDiary();
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

{#if diary.open}
	<div class="backdrop" role="presentation" onclick={closeDiary}></div>
	<div class="sheet" role="dialog" aria-label={t('diary.write')}>
		<header>
			<b>{diary.id ? t('diary.edit') : answer ? t('diary.answer') : t('diary.write')}</b>
			<button class="link" onclick={closeDiary}>{t('cancel')}</button>
		</header>
		{#if !answer}
			<div class="seg" role="radiogroup" aria-label={t('diary.kind')}>
				{#each DIARY_KINDS as k (k)}
					<button role="radio" aria-checked={diary.kind === k} class:on={diary.kind === k} onclick={() => (diary.kind = k)}>{t(`diary.kind.${k}`)}</button>
				{/each}
			</div>
			<p class="hint">{t(`diary.kind.${diary.kind}.hint`)}</p>
		{/if}
		{#key `${diary.id}|${diary.parentId}|${diary.subject}`}
			<RichText value={diary.body} label={t('diary.write')} placeholder={answer ? t('diary.answer.ph') : t('diary.ph')} onChange={(html) => (body = html)} />
		{/key}
		{#if !answer}
			{#if diary.subject && diary.label}
				<p class="about"><span>{t('diary.about')}</span> <b>{diary.label}</b><button aria-label={t('diary.about.drop')} title={t('diary.about.drop')} onclick={() => ((diary.subject = null), (diary.label = null))}><X size={14} /></button></p>
			{:else if subjects.length}
				<label class="pick">
					<span>{t('diary.about')}</span>
					<select
						value={diary.subject ?? ''}
						onchange={(e) => {
							const v = e.currentTarget.value;
							diary.subject = v || null;
							diary.label = v ? (subjects.flatMap((g) => g.items).find((x) => x.value === v)?.label ?? null) : null;
						}}
					>
						<option value="">{t('diary.about.none')}</option>
						{#each subjects as g (g.group)}
							<optgroup label={g.group}>{#each g.items as x (x.value)}<option value={x.value}>{x.label}</option>{/each}</optgroup>
						{/each}
					</select>
				</label>
			{/if}
		{/if}
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		<button class="primary" disabled={busy} onclick={save}>{t('save')}</button>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 30;
		background: rgb(0 0 0 / 0.35);
	}
	.sheet {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 31;
		max-width: 560px;
		max-height: 92vh;
		overflow-y: auto;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 10px 16px calc(env(safe-area-inset-bottom) + 16px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 40px;
	}
	.link {
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg button {
		min-height: 38px;
		padding: 0 4px;
		border: none;
		border-radius: 8px;
		background: none;
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
	}
	.hint {
		margin: -4px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.about {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-size: 14px;
	}
	.about span,
	.pick span {
		color: var(--muted);
	}
	.about button {
		display: inline-grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border: 1px solid var(--line);
		border-radius: 50%;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.pick {
		display: grid;
		gap: 4px;
		font-size: 14px;
	}
	.pick select {
		min-height: 40px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		color: inherit;
		font-size: 16px;
	}
	.error {
		margin: 0;
		color: var(--down);
		font-size: 14px;
	}
	.primary {
		width: 100%;
		min-height: 46px;
		border: none;
		border-radius: var(--r);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
</style>
