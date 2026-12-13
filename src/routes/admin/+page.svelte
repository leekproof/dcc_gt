<script lang="ts">
	import { onMount } from 'svelte';
	import { db, getFirebaseAuth } from '#lib/firebase';
	import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
	import { collection, getDocs } from 'firebase/firestore';

	const ADMIN_UID = 'mkuTSSmCsZaR7lXfVlk3zAupOvo2';

	type MediaAttachment = {
		path: string;
		mimeType: string;
		size: number;
		kind: 'photo' | 'audio' | 'video';
	};

	type Response = {
		id: string;
		name: string;
		age: number;
		track: string;
		answers: Record<string, unknown>;
		media?: Partial<Record<'photo' | 'audio' | 'video', MediaAttachment>>;
		submittedAt: any;
	};

	let email = $state('');
	let password = $state('');
	let isAdmin = $state(false);
	let checkingAuth = $state(true);
	let loading = $state(false);
	let error = $state('');

	let randomMedia = $state<{
		response: Response;
		kind: 'photo' | 'audio' | 'video';
		item: MediaAttachment;
		url: string;
	} | null>(null);

	let randomMediaLoading = $state(false);
	let randomMediaError = $state('');

	let mediaUrls = $state<Record<string, string>>({});
	let mediaLoading = $state(false);
	let mediaError = $state('');

	async function openResponse(response: Response) {
		selected = response;
		mediaUrls = {};
		mediaError = '';

		const paths = Object.values(response.media ?? {})
			.map((item) => item?.path)
			.filter((path): path is string => Boolean(path));

		if (!paths.length) return;

		mediaLoading = true;

		try {
			const user = getFirebaseAuth().currentUser;

			if (!user) {
				throw new Error('Your admin session has expired.');
			}

			const token = await user.getIdToken();

			const result = await fetch('/api/media-urls', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token}`
				},
				body: JSON.stringify({ paths })
			});

			const body = await result.json();

			if (!result.ok) {
				throw new Error(body.error || 'Could not load media.');
			}

			// Don't attach an old response's URLs to a newly opened response.
			if (selected?.id === response.id) {
				mediaUrls = body.urls ?? {};
			}
		} catch (error) {
			console.error(error);

			mediaError = error instanceof Error ? error.message : 'Could not load media.';
		} finally {
			mediaLoading = false;
		}
	}

	async function loadRandomMedia() {
		const candidates = responses.flatMap((response) =>
			Object.entries(response.media ?? {})
				.filter(([kind, item]) => ['photo', 'audio', 'video'].includes(kind) && Boolean(item?.path))
				.map(([kind, item]) => ({
					response,
					kind: kind as 'photo' | 'audio' | 'video',
					item: item!
				}))
		);

		if (!candidates.length) {
			randomMedia = null;
			randomMediaError = 'No media submissions found yet.';
			return;
		}

		randomMediaLoading = true;
		randomMediaError = '';

		try {
			const selectedMedia = candidates[Math.floor(Math.random() * candidates.length)];

			const user = getFirebaseAuth().currentUser;

			if (!user) {
				throw new Error('Your admin session has expired.');
			}

			const token = await user.getIdToken();

			const result = await fetch('/api/media-urls', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token}`
				},
				body: JSON.stringify({
					paths: [selectedMedia.item.path]
				})
			});

			const body = await result.json();

			if (!result.ok) {
				throw new Error(body.error || 'Could not load random media.');
			}

			const url = body.urls?.[selectedMedia.item.path];

			if (!url) {
				throw new Error('No viewing URL was returned.');
			}

			randomMedia = {
				...selectedMedia,
				url
			};
		} catch (err) {
			console.error('Random media error:', err);
			randomMediaError = err instanceof Error ? err.message : 'Could not load random media.';
		} finally {
			randomMediaLoading = false;
		}
	}

	let responses = $state<Response[]>([]);
	let selected = $state<Response | null>(null);

	let search = $state('');
	let trackFilter = $state('All');
	let activeView = $state('Overview');

	const humanitiesCount = $derived(responses.filter((r) => r.track === 'Humanities').length);

	const artsCount = $derived(responses.filter((r) => r.track === 'Arts').length);

	const total = $derived(responses.length);

	const humanitiesPercent = $derived(total ? Math.round((humanitiesCount / total) * 100) : 0);

	const artsPercent = $derived(total ? 100 - humanitiesPercent : 0);

	const averageAge = $derived(
		total ? (responses.reduce((sum, r) => sum + Number(r.age || 0), 0) / total).toFixed(1) : '—'
	);

	const latestResponse = $derived(responses[0] ?? null);

	const filteredResponses = $derived(
		responses.filter((r) => {
			const term = search.toLowerCase().trim();

			const matchesSearch =
				!term ||
				r.name?.toLowerCase().includes(term) ||
				r.track?.toLowerCase().includes(term) ||
				String(r.age).includes(term) ||
				Object.values(r.answers ?? {}).some((value) =>
					String(value ?? '')
						.toLowerCase()
						.includes(term)
				);

			const matchesTrack = trackFilter === 'All' || r.track === trackFilter;

			return matchesSearch && matchesTrack;
		})
	);

	const ageGroups = $derived(
		[
			{ label: 'Under 13', min: 0, max: 12 },
			{ label: '13–15', min: 13, max: 15 },
			{ label: '16–18', min: 16, max: 18 },
			{ label: '19+', min: 19, max: 120 }
		].map((group) => ({
			...group,
			count: responses.filter((r) => Number(r.age) >= group.min && Number(r.age) <= group.max)
				.length
		}))
	);

	const maxAgeCount = $derived(Math.max(1, ...ageGroups.map((g) => g.count)));

	const activity = $derived.by(() => {
		const days: { label: string; key: string; count: number }[] = [];

		for (let i = 6; i >= 0; i--) {
			const date = new Date();
			date.setDate(date.getDate() - i);

			const key = [
				date.getFullYear(),
				String(date.getMonth() + 1).padStart(2, '0'),
				String(date.getDate()).padStart(2, '0')
			].join('-');

			days.push({
				key,
				label: date.toLocaleDateString('en-IN', { weekday: 'short' }),
				count: 0
			});
		}

		for (const response of responses) {
			const date = response.submittedAt?.toDate?.();
			if (!date) continue;

			const key = [
				date.getFullYear(),
				String(date.getMonth() + 1).padStart(2, '0'),
				String(date.getDate()).padStart(2, '0')
			].join('-');

			const day = days.find((d) => d.key === key);
			if (day) day.count++;
		}

		return days;
	});

	const maxActivity = $derived(Math.max(1, ...activity.map((d) => d.count)));

	const commonAnswers = $derived.by(() => {
		const questionMap = new Map<string, Map<string, { display: string; count: number }>>();

		for (const response of responses) {
			for (const [key, rawValue] of Object.entries(response.answers ?? {})) {
				if (['name', 'age'].includes(key.toLowerCase())) continue;

				const display = String(rawValue ?? '').trim();
				if (!display) continue;

				const normalized = display.toLowerCase().replace(/\s+/g, ' ');

				if (!questionMap.has(key)) {
					questionMap.set(key, new Map());
				}

				const answers = questionMap.get(key)!;
				const existing = answers.get(normalized);

				if (existing) {
					existing.count++;
				} else {
					answers.set(normalized, { display, count: 1 });
				}
			}
		}

		return Array.from(questionMap.entries()).map(([key, answers]) => ({
			key,
			label: questionLabels[key] ?? prettify(key),
			answers: Array.from(answers.values())
				.sort((a, b) => b.count - a.count)
				.slice(0, 3)
		}));
	});

	const themes = $derived.by(() => {
		const categories = [
			{
				label: 'Education',
				pattern: /\b(education|school|teacher|student|learning|study|class|curriculum)\b/i
			},
			{
				label: 'Equality & fairness',
				pattern: /\b(equality|equal|fairness|fair|rights|justice|discrimination)\b/i
			},
			{
				label: 'Environment',
				pattern: /\b(environment|climate|pollution|nature|forest|wildlife|sustainab)\b/i
			},
			{
				label: 'Society & people',
				pattern: /\b(society|community|people|human|social|culture|tradition)\b/i
			},
			{
				label: 'History & heritage',
				pattern: /\b(history|historical|heritage|past|civilisation|culture)\b/i
			},
			{
				label: 'Technology',
				pattern: /\b(technology|internet|artificial intelligence|ai|digital|computer)\b/i
			},
			{
				label: 'Poverty & inequality',
				pattern: /\b(poverty|poor|wealth|inequality|unemployment|income)\b/i
			},
			{
				label: 'Mental wellbeing',
				pattern: /\b(mental health|stress|anxiety|happiness|wellbeing|emotions)\b/i
			},
			{
				label: 'Arts & creativity',
				pattern: /\b(art|arts|music|painting|creative|creativity|literature|dance)\b/i
			}
		];

		return categories
			.map((category) => {
				const count = responses.filter((response) => {
					const text = Object.values(response.answers ?? {})
						.map((value) => String(value ?? ''))
						.join(' ');

					return category.pattern.test(text);
				}).length;

				return {
					label: category.label,
					count,
					percent: total ? Math.round((count / total) * 100) : 0
				};
			})
			.filter((category) => category.count > 0)
			.sort((a, b) => b.count - a.count);
	});

	const questionLabels: Record<string, string> = {
		curiosity: 'Curiosity about the subject',
		assumptions: 'Common assumptions',
		family: 'Family reaction',
		grades: 'Academic expectations',
		issue: 'Social issues',
		humanity: 'Stories, history & human behaviour',
		success: 'Meaning of success',
		change: 'Changing education'
	};

	function prettify(value: string) {
		return value
			.replace(/([A-Z])/g, ' $1')
			.replace(/[_-]/g, ' ')
			.replace(/^./, (letter) => letter.toUpperCase());
	}

	async function loadResponses() {
		loading = true;
		error = '';

		try {
			const snapshot = await getDocs(collection(db, 'responses'));

			responses = snapshot.docs.map((doc) => ({
				id: doc.id,
				...doc.data()
			})) as Response[];

			responses.sort((a, b) => {
				const dateA = a.submittedAt?.toMillis?.() ?? 0;
				const dateB = b.submittedAt?.toMillis?.() ?? 0;
				return dateB - dateA;
			});
			await loadRandomMedia();
		} catch (err) {
			console.error(err);
			error = 'Could not load responses. Check your Firestore rules.';
		} finally {
			loading = false;
		}
	}

	async function login(event: SubmitEvent) {
		event.preventDefault();
		error = '';

		try {
			const auth = getFirebaseAuth();
			const credential = await signInWithEmailAndPassword(auth, email, password);

			if (credential.user.uid !== ADMIN_UID) {
				await signOut(auth);
				error = 'This account does not have admin access.';
			}
		} catch (err) {
			console.error(err);
			error = 'Login failed. Check your email and password.';
		}
	}

	async function logout() {
		await signOut(getFirebaseAuth());
		selected = null;
		responses = [];
	}

	function formatDate(timestamp: any) {
		if (!timestamp?.toDate) return 'Unknown';

		return timestamp.toDate().toLocaleString('en-IN', {
			dateStyle: 'medium',
			timeStyle: 'short'
		});
	}

	function escapeCSV(value: unknown) {
		const text = String(value ?? '');
		return `"${text.replace(/"/g, '""')}"`;
	}

	function exportCSV() {
		const headers = ['Name', 'Age', 'Track', 'Submitted At', 'Answers'];

		const rows = filteredResponses.map((r) => [
			r.name,
			r.age,
			r.track,
			formatDate(r.submittedAt),
			Object.entries(r.answers ?? {})
				.map(([key, value]) => `${key}: ${value}`)
				.join(' | ')
		]);

		const csv = [
			headers.map(escapeCSV).join(','),
			...rows.map((row) => row.map(escapeCSV).join(','))
		].join('\n');

		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');

		a.href = url;
		a.download = 'humanities-quiz-responses.csv';
		a.click();

		URL.revokeObjectURL(url);
	}

	onMount(() => {
		const auth = getFirebaseAuth();

		const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
			isAdmin = currentUser?.uid === ADMIN_UID;
			checkingAuth = false;

			if (isAdmin) {
				await loadResponses();
			} else {
				responses = [];
			}
		});

		return unsubscribe;
	});
</script>

<svelte:head>
	<title>Results — Humanities/Arts Quiz</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="admin-shell">
	<header class="topbar">
		<a href="/" class="brand">GT UNFURLED<span>.</span></a>

		<div class="top-right">
			<span class="status">ADMIN / RESULTS</span>
			{#if isAdmin}
				<button class="logout" onclick={logout}>Sign out ↗</button>
			{/if}
		</div>
	</header>

	{#if checkingAuth}
		<div class="center">Checking access...</div>
	{:else if !isAdmin}
		<main class="login-area">
			<div class="login-card">
				<p class="eyebrow">PRIVATE ACCESS / 001</p>
				<h1>Welcome<br />back.</h1>
				<p class="subtext">Sign in with your administrator account to access quiz responses.</p>

				<form onsubmit={login}>
					<label for="email">EMAIL ADDRESS</label>
					<input
						id="email"
						type="email"
						bind:value={email}
						placeholder="you@example.com"
						required
					/>

					<label for="password">PASSWORD</label>
					<input
						id="password"
						type="password"
						bind:value={password}
						placeholder="Your password"
						required
					/>

					{#if error}
						<p class="error">{error}</p>
					{/if}

					<button class="primary" type="submit">
						Sign in <span>↗</span>
					</button>
				</form>
			</div>
		</main>
	{:else}
		<main class="dashboard">
			<div class="heading">
				<div>
					<p class="eyebrow">RESPONSE ANALYTICS / 001</p>
					<h1>Results<span>.</span></h1>
					<p class="subtext">An overview of what people think about Humanities and Arts.</p>
				</div>

				<div class="heading-actions">
					<button class="refresh" onclick={loadResponses} disabled={loading}>
						{loading ? 'Loading...' : '↻ Refresh'}
					</button>
					<button class="export" onclick={exportCSV} disabled={filteredResponses.length === 0}>
						Export CSV ↓
					</button>
				</div>
			</div>

			{#if error}
				<p class="error">{error}</p>
			{/if}

			<nav class="tabs">
				<button class:active={activeView === 'Overview'} onclick={() => (activeView = 'Overview')}>
					Overview
				</button>
				<button
					class:active={activeView === 'Responses'}
					onclick={() => (activeView = 'Responses')}
				>
					All responses <span>{total}</span>
				</button>
			</nav>

			{#if activeView === 'Overview'}
				<section class="stats">
					<div class="stat">
						<p>TOTAL RESPONSES</p>
						<strong>{total}</strong>
						<span>All submissions received</span>
					</div>

					<div class="stat">
						<p>HUMANITIES</p>
						<strong>{humanitiesPercent}%</strong>
						<span>{humanitiesCount} submissions</span>
					</div>

					<div class="stat">
						<p>ARTS</p>
						<strong>{artsPercent}%</strong>
						<span>{artsCount} submissions</span>
					</div>

					<div class="stat">
						<p>AVERAGE AGE</p>
						<strong>{averageAge}</strong>
						<span>Across all participants</span>
					</div>
				</section>

				<div class="analytics-grid">
					<section class="panel track-panel">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">TRACK DISTRIBUTION / 001</p>
								<h2>What did people choose?</h2>
							</div>
							<span class="panel-number">01</span>
						</div>

						{#if total > 0}
							<div class="donut-area">
								<div
									class="donut"
									style={`background: conic-gradient(#2879a7 0% ${humanitiesPercent}%, #d93b32 ${humanitiesPercent}% 100%)`}
								>
									<div class="donut-hole">
										<strong>{total}</strong>
										<span>RESPONSES</span>
									</div>
								</div>

								<div class="legend">
									<div>
										<span class="legend-dot humanities-dot"></span>
										<div>
											<strong>Humanities</strong>
											<small>{humanitiesCount} responses</small>
										</div>
										<b>{humanitiesPercent}%</b>
									</div>

									<div>
										<span class="legend-dot arts-dot"></span>
										<div>
											<strong>Arts</strong>
											<small>{artsCount} responses</small>
										</div>
										<b>{artsPercent}%</b>
									</div>
								</div>
							</div>
						{:else}
							<p class="empty">The chart will appear when responses arrive.</p>
						{/if}
					</section>

					<section class="panel">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">AGE DISTRIBUTION / 002</p>
								<h2>Participant ages</h2>
							</div>
							<span class="panel-number">02</span>
						</div>

						<div class="age-chart">
							{#each ageGroups as group}
								<div class="age-row">
									<div class="age-label">
										<span>{group.label}</span>
										<strong>{group.count}</strong>
									</div>
									<div class="bar-track">
										<div
											class="bar-fill blue-fill"
											style={`width: ${(group.count / maxAgeCount) * 100}%`}
										></div>
									</div>
								</div>
							{/each}
						</div>
					</section>

					<section class="panel activity-panel">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">RECENT ACTIVITY / 003</p>
								<h2>Submissions this week</h2>
							</div>
							<span class="panel-number">03</span>
						</div>

						<div class="activity-chart">
							{#each activity as day}
								<div class="activity-column">
									<strong>{day.count}</strong>
									<div class="activity-bar-area">
										<div
											class="activity-bar"
											style={`height: ${(day.count / maxActivity) * 100}%`}
										></div>
									</div>
									<small>{day.label}</small>
								</div>
							{/each}
						</div>
						<p class="chart-note">Based on the last seven calendar days.</p>
					</section>

					<section class="panel latest-panel">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">LATEST SUBMISSION / 004</p>
								<h2>Most recent response</h2>
							</div>
							<span class="panel-number">04</span>
						</div>

						{#if latestResponse}
							<div class="latest-person">
								<div class="avatar">
									{latestResponse.name?.charAt(0)?.toUpperCase() || '?'}
								</div>
								<div>
									<strong>{latestResponse.name}</strong>
									<small>{formatDate(latestResponse.submittedAt)}</small>
								</div>
							</div>

							<div class="latest-meta">
								<span>Age: {latestResponse.age}</span>
								<span class:arts={latestResponse.track === 'Arts'}>
									{latestResponse.track}
								</span>
							</div>

							<button class="text-button" onclick={() => openResponse(latestResponse)}>
								Read response ↗
							</button>
						{:else}
							<p class="empty">No submissions yet.</p>
						{/if}
					</section>
				</div>

				<section class="panel themes-panel">
					<div class="panel-heading">
						<div>
							<p class="eyebrow">RECURRING TOPICS / 005</p>
							<h2>What are people talking about?</h2>
							<p class="panel-description">
								Keyword-based themes detected in written answers. One response can mention multiple
								themes.
							</p>
						</div>
					</div>

					{#if themes.length}
						<div class="theme-grid">
							{#each themes as theme}
								<div class="theme">
									<div class="theme-top">
										<strong>{theme.label}</strong>
										<span>{theme.count} / {total}</span>
									</div>
									<div class="bar-track">
										<div class="bar-fill red-fill" style={`width: ${theme.percent}%`}></div>
									</div>
									<small>{theme.percent}% of submissions mentioned this theme</small>
								</div>
							{/each}
						</div>
					{:else}
						<p class="empty">Themes will appear as written responses arrive.</p>
					{/if}
				</section>

				<section class="panel common-panel">
					<div class="panel-heading">
						<div>
							<p class="eyebrow">ANSWER ANALYSIS / 006</p>
							<h2>Common answers</h2>
							<p class="panel-description">
								Exact repeated answers, grouped by question. Similar wording is not automatically
								treated as identical.
							</p>
						</div>
					</div>

					{#if commonAnswers.length}
						<div class="common-grid">
							{#each commonAnswers as question}
								<div class="common-card">
									<h3>{question.label}</h3>

									{#each question.answers as answer, i}
										<div class="common-answer">
											<div class="answer-rank">{i + 1}</div>
											<div class="answer-content">
												<p>{answer.display}</p>
												<small>
													{answer.count}
													{answer.count === 1 ? 'response' : 'responses'}
												</small>
											</div>
										</div>
									{/each}
								</div>
							{/each}
						</div>
					{:else}
						<p class="empty">Common answers will appear when responses arrive.</p>
					{/if}
				</section>
			{:else}
				<section class="responses-section">
					<div class="section-heading">
						<div>
							<p class="eyebrow">DATABASE / 007</p>
							<h2>All responses</h2>
							<p class="panel-description">
								{filteredResponses.length} of {total} submissions shown.
							</p>
						</div>
					</div>

					<div class="filters">
						<input
							class="search"
							bind:value={search}
							placeholder="Search names, answers, ages..."
						/>

						<select bind:value={trackFilter}>
							<option value="All">All tracks</option>
							<option value="Humanities">Humanities</option>
							<option value="Arts">Arts</option>
						</select>
					</div>

					{#if loading && responses.length === 0}
						<p class="empty">Loading responses...</p>
					{:else if filteredResponses.length === 0}
						<p class="empty">No responses found.</p>
					{:else}
						<div class="table-wrap">
							<table>
								<thead>
									<tr>
										<th>PARTICIPANT</th>
										<th>AGE</th>
										<th>TRACK</th>
										<th>SUBMITTED</th>
										<th></th>
									</tr>
								</thead>
								<tbody>
									{#each filteredResponses as response}
										<tr>
											<td class="name">{response.name}</td>
											<td>{response.age}</td>
											<td>
												<span class:arts={response.track === 'Arts'} class="track">
													{response.track}
												</span>
											</td>
											<td>{formatDate(response.submittedAt)}</td>
											<td>
												<button class="view" onclick={() => openResponse(response)}>
													View ↗
												</button>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</section>
			{/if}
			<section class="panel random-media-panel">
				<div class="panel-heading">
					<div>
						<p class="eyebrow">RANDOM SELECTION / 008</p>
						<h2>Something from the collection.</h2>
						<p class="panel-description">
							One randomly selected photo, recording or video from all submissions.
						</p>
					</div>

					<button
						class="refresh"
						onclick={loadRandomMedia}
						disabled={randomMediaLoading || responses.length === 0}
					>
						{randomMediaLoading ? 'Loading...' : '↻ Shuffle'}
					</button>
				</div>

				{#if randomMediaLoading}
					<p class="empty">Finding something...</p>
				{:else if randomMediaError}
					<p class="empty">{randomMediaError}</p>
				{:else if randomMedia}
					<div class="random-media-content">
						<div class="random-media-preview">
							{#if randomMedia.kind === 'photo'}
								<a href={randomMedia.url} target="_blank" rel="noreferrer">
									<img src={randomMedia.url} alt="Random participant-submitted photograph" />
								</a>
							{:else if randomMedia.kind === 'audio'}
								<audio controls preload="metadata" src={randomMedia.url}></audio>
							{:else if randomMedia.kind === 'video'}
								<!-- svelte-ignore a11y_media_has_caption -->
								<video
									controls
									playsinline
									preload="metadata"
									src={randomMedia.url}
									aria-label="Random participant-submitted video"
								></video>
							{/if}
						</div>

						<div class="random-media-info">
							<span class="random-kind">
								{randomMedia.kind.toUpperCase()}
							</span>

							<h3>{randomMedia.response.name}</h3>

							<p>
								Age {randomMedia.response.age}
								· {randomMedia.response.track}
							</p>

							<small>
								{(randomMedia.item.size / (1024 * 1024)).toFixed(2)} MB · Private attachment
							</small>

							<button class="text-button" onclick={() => openResponse(randomMedia!.response)}>
								View full response ↗
							</button>
						</div>
					</div>
				{:else}
					<p class="empty">No media available.</p>
				{/if}
			</section>
			<footer class="footer">
				<span>HUMANITIES/ARTS QUIZ / ADMIN</span>
				<span>{total} TOTAL SUBMISSIONS</span>
				<span>Made with ❤️ by Manik Sharma and Shashwat Singh.</span>
			</footer>
		</main>
	{/if}
</div>

{#if selected}
	<div
		class="modal-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) selected = null;
		}}
	>
		<section class="detail">
			<div class="detail-top">
				<div>
					<p class="eyebrow">INDIVIDUAL RESPONSE</p>
					<h2>{selected.name}</h2>
				</div>
				<button class="close" onclick={() => (selected = null)}>✕</button>
			</div>

			<div class="detail-meta">
				<span>AGE: {selected.age}</span>
				<span>TRACK: {selected.track}</span>
				<span>{formatDate(selected.submittedAt)}</span>
			</div>

			{#if Object.keys(selected.media ?? {}).length}
				<section class="detail-media">
					<p class="eyebrow">ATTACHMENTS / MEDIA</p>
					<h3>Submitted media</h3>

					{#if mediaLoading}
						<p class="media-status">Loading private attachments…</p>
					{:else if mediaError}
						<p class="media-status media-error">{mediaError}</p>
					{:else}
						<div class="detail-media-grid">
							{#each Object.entries(selected.media ?? {}) as [kind, item]}
								{#if item && mediaUrls[item.path]}
									<article class="detail-media-item">
										<p class="eyebrow">{kind.toUpperCase()}</p>

										{#if kind === 'photo'}
											<a href={mediaUrls[item.path]} target="_blank" rel="noreferrer">
												<img src={mediaUrls[item.path]} alt="Participant-submitted photo" />
											</a>
										{:else if kind === 'audio'}
											<audio controls preload="metadata" src={mediaUrls[item.path]}></audio>
										{:else if kind === 'video'}
											<video controls playsinline preload="metadata" src={mediaUrls[item.path]}
											></video>
										{/if}

										<small>
											{(item.size / (1024 * 1024)).toFixed(2)} MB · Private attachment
										</small>
									</article>
								{/if}
							{/each}
						</div>
					{/if}
				</section>
			{/if}

			<div class="answer-list">
				{#each Object.entries(selected.answers ?? {}) as [key, value], i}
					<div class="answer">
						<p class="eyebrow">ANSWER / {String(i + 1).padStart(2, '0')}</p>
						<h3>{questionLabels[key] ?? prettify(key)}</h3>
						<p>{String(value ?? '—')}</p>
					</div>
				{/each}
			</div>
		</section>
	</div>
{/if}

<style>
	@import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap');

	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		background: #e4d58d;
		color: #211f18;
		font-family: 'DM Mono', monospace;
	}

	:global(button),
	:global(input),
	:global(select) {
		font: inherit;
	}

	button {
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.admin-shell {
		min-height: 100vh;
	}

	.topbar {
		height: 72px;
		padding: 0 6%;
		border-bottom: 1px solid #211f1830;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.brand {
		color: #211f18;
		text-decoration: none;
		font-size: 17px;
		font-weight: 500;
		letter-spacing: -1px;
	}

	.brand span,
	h1 span {
		color: #d93b32;
	}

	.top-right,
	.heading-actions {
		display: flex;
		align-items: center;
		gap: 20px;
	}

	.status,
	.eyebrow {
		font-size: 9px;
		letter-spacing: 1.5px;
	}

	.logout,
	.refresh,
	.close {
		border: 0;
		background: transparent;
		color: #211f18;
	}

	.dashboard {
		max-width: 1400px;
		margin: auto;
		padding: 55px 6% 30px;
	}

	.heading {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 20px;
		margin-bottom: 35px;
	}

	h1,
	h2,
	h3 {
		font-family: 'Instrument Serif', serif;
		font-weight: 400;
	}

	.heading h1 {
		font-size: clamp(52px, 8vw, 82px);
		margin: 10px 0 0;
		line-height: 0.95;
	}

	.subtext,
	.panel-description {
		font-size: 11px;
		line-height: 1.8;
		opacity: 0.65;
	}

	.export,
	.primary {
		padding: 14px 19px;
		background: #211f18;
		color: #f4eee0;
		border: 0;
		font-size: 10px;
	}

	.refresh {
		padding: 12px;
		font-size: 11px;
	}

	.tabs {
		display: flex;
		gap: 25px;
		border-bottom: 1px solid #211f1830;
		margin-bottom: 25px;
	}

	.tabs button {
		background: transparent;
		border: 0;
		padding: 14px 0;
		font-size: 11px;
		opacity: 0.55;
		border-bottom: 2px solid transparent;
	}

	.tabs button.active {
		opacity: 1;
		border-color: #d93b32;
	}

	.tabs button span {
		margin-left: 5px;
		opacity: 0.6;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 12px;
		margin: 25px 0;
	}

	.stat,
	.panel {
		background: #f4eee0;
		border: 1px solid #211f1825;
	}

	.stat {
		padding: 21px;
	}

	.stat p {
		font-size: 9px;
		letter-spacing: 1px;
		opacity: 0.6;
	}

	.stat strong {
		display: block;
		font-family: 'Instrument Serif', serif;
		font-size: 43px;
		font-weight: 400;
		margin: 14px 0 5px;
	}

	.stat span {
		font-size: 9px;
		opacity: 0.6;
	}

	.analytics-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px;
	}

	.panel {
		padding: 25px;
		min-width: 0;
	}

	.panel-heading {
		display: flex;
		justify-content: space-between;
		align-items: start;
		gap: 15px;
		margin-bottom: 24px;
	}

	.panel-heading h2,
	.section-heading h2 {
		font-size: 30px;
		margin: 7px 0 0;
	}

	.panel-number {
		font-size: 10px;
		opacity: 0.4;
	}

	.donut-area {
		display: flex;
		align-items: center;
		justify-content: space-around;
		gap: 25px;
		padding: 10px 0 15px;
	}

	.donut {
		width: 180px;
		height: 180px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}

	.donut-hole {
		width: 125px;
		height: 125px;
		border-radius: 50%;
		background: #f4eee0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
	}

	.donut-hole strong {
		font-family: 'Instrument Serif', serif;
		font-size: 42px;
		font-weight: 400;
	}

	.donut-hole span {
		font-size: 8px;
		letter-spacing: 1px;
		opacity: 0.6;
	}

	.legend {
		display: flex;
		flex-direction: column;
		gap: 22px;
		width: 190px;
	}

	.legend > div {
		display: grid;
		grid-template-columns: 10px 1fr auto;
		align-items: center;
		gap: 9px;
	}

	.legend-dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
	}

	.humanities-dot {
		background: #2879a7;
	}

	.arts-dot {
		background: #d93b32;
	}

	.legend strong,
	.legend b {
		font-size: 10px;
		font-weight: 500;
	}

	.legend small {
		display: block;
		font-size: 9px;
		opacity: 0.55;
		margin-top: 5px;
	}

	.age-chart {
		display: flex;
		flex-direction: column;
		gap: 21px;
		padding-top: 8px;
	}

	.age-label,
	.theme-top {
		display: flex;
		justify-content: space-between;
		font-size: 10px;
		margin-bottom: 8px;
	}

	.age-label strong {
		font-weight: 500;
	}

	.bar-track {
		width: 100%;
		height: 8px;
		background: #211f1815;
		overflow: hidden;
	}

	.bar-fill {
		height: 100%;
		transition: width 0.3s ease;
	}

	.blue-fill {
		background: #2879a7;
	}

	.red-fill {
		background: #d93b32;
	}

	.activity-chart {
		height: 180px;
		display: flex;
		align-items: end;
		justify-content: space-around;
		gap: 12px;
		padding-top: 10px;
	}

	.activity-column {
		flex: 1;
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: end;
		gap: 7px;
	}

	.activity-column strong {
		font-size: 10px;
		font-weight: 400;
	}

	.activity-bar-area {
		height: 125px;
		width: 100%;
		display: flex;
		align-items: end;
		background: #211f1808;
	}

	.activity-bar {
		width: 100%;
		min-height: 2px;
		background: #d93b32;
	}

	.activity-column small {
		font-size: 9px;
		opacity: 0.6;
	}

	.chart-note {
		font-size: 9px;
		opacity: 0.5;
		margin-top: 15px;
	}

	.latest-person {
		display: flex;
		align-items: center;
		gap: 13px;
		margin: 25px 0;
	}

	.avatar {
		width: 43px;
		height: 43px;
		border-radius: 50%;
		background: #e4d58d;
		display: grid;
		place-items: center;
		font-family: 'Instrument Serif', serif;
		font-size: 23px;
	}

	.latest-person strong,
	.latest-person small {
		display: block;
		font-size: 11px;
	}

	.latest-person small {
		font-size: 9px;
		opacity: 0.55;
		margin-top: 6px;
	}

	.latest-meta {
		display: flex;
		gap: 10px;
		font-size: 9px;
		opacity: 0.7;
	}

	.latest-meta span:last-child {
		color: #2879a7;
	}

	.latest-meta span:last-child.arts {
		color: #d93b32;
	}

	.text-button,
	.view {
		background: transparent;
		border: 0;
		color: #d93b32;
		font-size: 10px;
		padding: 0;
		margin-top: 25px;
	}

	.themes-panel,
	.common-panel {
		margin-top: 14px;
	}

	.theme-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 25px 30px;
	}

	.theme small {
		display: block;
		font-size: 9px;
		opacity: 0.55;
		margin-top: 8px;
	}

	.common-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 12px;
	}

	.common-card {
		border: 1px solid #211f1820;
		padding: 18px;
		min-width: 0;
	}

	.common-card h3 {
		font-size: 22px;
		margin: 0 0 15px;
	}

	.common-answer {
		display: flex;
		gap: 12px;
		padding: 12px 0;
		border-top: 1px solid #211f1818;
	}

	.answer-rank {
		font-size: 10px;
		opacity: 0.5;
		padding-top: 2px;
	}

	.answer-content {
		min-width: 0;
	}

	.answer-content p {
		font-size: 10px;
		line-height: 1.7;
		margin: 0;
		overflow-wrap: anywhere;
	}

	.answer-content small {
		display: block;
		font-size: 9px;
		opacity: 0.5;
		margin-top: 5px;
	}

	.responses-section {
		margin-top: 30px;
	}

	.section-heading {
		margin-bottom: 22px;
	}

	.filters {
		display: flex;
		gap: 12px;
		margin-bottom: 18px;
	}

	.search,
	.filters select,
	input {
		padding: 14px;
		border: 1px solid #211f1835;
		background: #f4eee0;
		color: #211f18;
		outline: none;
		font-size: 10px;
	}

	.search {
		flex: 1;
		min-width: 0;
	}

	.filters select {
		min-width: 150px;
	}

	input:focus,
	select:focus {
		border-color: #d93b32;
	}

	.table-wrap {
		overflow-x: auto;
		background: #f4eee0;
		border: 1px solid #211f1825;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		text-align: left;
		font-size: 10px;
		min-width: 650px;
	}

	th,
	td {
		padding: 17px;
		border-bottom: 1px solid #211f1820;
	}

	th {
		font-size: 9px;
		letter-spacing: 1px;
		opacity: 0.6;
	}

	.name {
		font-weight: 500;
	}

	.track {
		background: #2879a7;
		color: white;
		padding: 5px 8px;
		font-size: 9px;
	}

	.track.arts {
		background: #d93b32;
	}

	.empty {
		padding: 25px;
		font-size: 10px;
		opacity: 0.65;
		background: #f4eee0;
	}

	.error {
		color: #b3261e;
		font-size: 11px;
		margin: 15px 0;
	}

	.footer {
		display: flex;
		justify-content: space-between;
		padding: 25px 0;
		margin-top: 30px;
		border-top: 1px solid #211f1830;
		font-size: 9px;
		letter-spacing: 1px;
		opacity: 0.6;
	}

	.center {
		display: grid;
		place-items: center;
		min-height: 70vh;
		font-size: 12px;
	}

	.login-area {
		min-height: calc(100vh - 72px);
		display: grid;
		place-items: center;
		padding: 40px 20px;
	}

	.login-card {
		width: min(100%, 440px);
		padding: 42px;
		background: #f4eee0;
		border: 1px solid #211f1825;
	}

	.login-card h1 {
		font-size: 64px;
		line-height: 0.95;
		margin: 25px 0;
	}

	form {
		margin-top: 35px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	label {
		font-size: 10px;
		letter-spacing: 1px;
		margin-top: 10px;
	}

	.primary {
		display: flex;
		justify-content: space-between;
		margin-top: 18px;
		padding: 17px;
	}

	.modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 10;
		background: #211f18a8;
		display: grid;
		place-items: center;
		padding: 20px;
	}

	.detail {
		width: min(100%, 700px);
		max-height: 90vh;
		overflow-y: auto;
		background: #f4eee0;
		padding: 35px;
	}

	.detail-top {
		display: flex;
		justify-content: space-between;
		align-items: start;
	}

	.detail-top h2 {
		font-size: 45px;
		margin: 10px 0;
	}

	.close {
		font-size: 20px;
	}

	.detail-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 15px;
		padding: 18px 0;
		border-top: 1px solid #211f1825;
		border-bottom: 1px solid #211f1825;
		font-size: 9px;
		opacity: 0.7;
	}

	.answer {
		padding: 22px 0;
		border-bottom: 1px solid #211f1825;
	}

	.answer h3 {
		font-size: 23px;
		margin: 10px 0;
	}

	.answer > p:last-child {
		font-size: 12px;
		line-height: 1.8;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	@media (max-width: 850px) {
		.stats {
			grid-template-columns: repeat(2, 1fr);
		}

		.theme-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	@media (max-width: 650px) {
		.dashboard {
			padding: 35px 5% 20px;
		}

		.heading {
			align-items: start;
			flex-direction: column;
		}

		.heading-actions {
			width: 100%;
		}

		.analytics-grid,
		.common-grid {
			grid-template-columns: 1fr;
		}

		.theme-grid {
			grid-template-columns: 1fr;
		}

		.donut-area {
			flex-direction: column;
		}

		.legend {
			width: 100%;
		}

		.filters {
			flex-direction: column;
		}

		.filters select {
			width: 100%;
		}

		.login-card {
			padding: 28px;
		}

		.detail {
			padding: 22px;
		}

		.footer {
			gap: 12px;
			flex-wrap: wrap;
		}
	}
	.detail-media {
		padding: 24px 0;
		border-bottom: 1px solid #211f1825;
	}

	.detail-media h3 {
		font-size: 25px;
		margin: 8px 0 18px;
	}

	.detail-media-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}

	.detail-media-item {
		min-width: 0;
		padding: 14px;
		border: 1px solid #211f1825;
	}

	.detail-media-item img,
	.detail-media-item video {
		display: block;
		width: 100%;
		max-height: 300px;
		object-fit: contain;
		background: #211f18;
		margin: 10px 0;
	}

	.detail-media-item audio {
		width: 100%;
		margin: 10px 0;
	}

	.detail-media-item small,
	.media-status {
		display: block;
		font-size: 9px;
		line-height: 1.7;
		opacity: 0.65;
	}

	@media (max-width: 650px) {
		.detail-media-grid {
			grid-template-columns: 1fr;
		}
	}

	.random-media-panel {
		margin-top: 14px;
	}

	.random-media-content {
		display: grid;
		grid-template-columns: minmax(0, 1.5fr) minmax(180px, 1fr);
		gap: 25px;
		align-items: center;
	}

	.random-media-preview {
		min-width: 0;
		background: #211f18;
		display: grid;
		place-items: center;
		min-height: 220px;
		overflow: hidden;
	}

	.random-media-preview img,
	.random-media-preview video {
		display: block;
		width: 100%;
		max-height: 420px;
		object-fit: contain;
	}

	.random-media-preview audio {
		width: 90%;
		margin: 30px 0;
	}

	.random-media-info h3 {
		font-size: 32px;
		margin: 12px 0;
	}

	.random-media-info p,
	.random-media-info small {
		font-size: 10px;
		line-height: 1.8;
		opacity: 0.65;
	}

	.random-kind {
		font-size: 9px;
		letter-spacing: 2px;
		color: #d93b32;
	}

	@media (max-width: 650px) {
		.random-media-content {
			grid-template-columns: 1fr;
		}
	}
</style>
