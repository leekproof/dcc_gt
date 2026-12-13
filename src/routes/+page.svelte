<script lang="ts">
	import { onDestroy } from 'svelte';
	import { db, getFirebaseAuth } from '#lib/firebase';
	import { signInAnonymously } from 'firebase/auth';
	import { addDoc, collection, serverTimestamp } from 'firebase/firestore';

	let saving = $state(false);
	let saveError = $state('');
	let stage = $state('welcome');
	let selectedTrack = $state('');
	let step = $state(0);
	let completed = $state(false);

	let photoFile = $state<File | null>(null);
	let audioBlob = $state<Blob | null>(null);
	let videoBlob = $state<Blob | null>(null);

	let photoPreview = $state('');
	let audioPreview = $state('');
	let videoPreview = $state('');

	let mediaConsent = $state(false);
	let mediaError = $state('');
	let mediaUploading = $state(false);

	let recording = $state<'audio' | 'video' | ''>('');

	let activeStream: MediaStream | null = null;
	let activeRecorder: MediaRecorder | null = null;
	let recordingChunks: Blob[] = [];

	let answers = $state({
		name: '',
		age: '',
		curiosity: '',
		assumptions: '',
		family: '',
		grades: '',
		issue: '',
		humanity: '',
		success: '',
		change: ''
	});

	let inputElement;

	let subject = $derived(selectedTrack || 'Humanities');

	const questions = [
		{
			id: 'name',
			number: '01 / 10',
			heading: 'Hi.',
			question: 'What is your name?',
			placeholder: 'Your name...',
			visual: 'name',
			type: 'text'
		},
		{
			id: 'age',
			number: '02 / 10',
			heading: () => `Hello, ${answers.name || 'there'}.`,
			question: 'How old are you?',
			placeholder: 'Your age...',
			visual: 'person',
			type: 'number'
		},
		{
			id: 'curiosity',
			number: '03 / 10',
			heading: 'The beginning.',
			question: (subject) => `What made you curious about ${subject.toLowerCase()}?`,
			placeholder: 'Tell us what sparked your interest...',
			visual: 'book',
			type: 'text'
		},
		{
			id: 'assumptions',
			number: '04 / 10',
			heading: 'First impressions.',
			question: (subject) =>
				`What do you think people misunderstand about ${subject.toLowerCase()}?`,
			placeholder: 'I think people misunderstand...',
			visual: 'thought',
			type: 'text'
		},
		{
			id: 'family',
			number: '05 / 10',
			heading: 'At home.',
			question: (subject) =>
				`How did your parents or family react to your interest in ${subject.toLowerCase()}?`,
			placeholder: 'Their reaction was...',
			visual: 'family',
			type: 'text'
		},
		{
			id: 'grades',
			number: '06 / 10',
			heading: 'Beyond numbers.',
			question:
				'Have marks or academic expectations ever affected how you feel about your interests?',
			placeholder: 'I feel that...',
			visual: 'grades',
			type: 'text'
		},
		{
			id: 'issue',
			number: '07 / 10',
			heading: 'The world outside.',
			question: 'What social issue do you care about most, and why?',
			placeholder: 'An issue I care about is...',
			visual: 'world',
			type: 'text'
		},
		{
			id: 'humanity',
			number: '08 / 10',
			heading: 'What makes us human?',
			question:
				'Can facts alone explain human behaviour, or do we need stories, history and emotions too?',
			placeholder: 'I believe...',
			visual: 'human',
			type: 'text'
		},
		{
			id: 'success',
			number: '09 / 10',
			heading: 'A different measure.',
			question: 'What does success mean to you beyond marks, money or a job title?',
			placeholder: 'To me, success means...',
			visual: 'success',
			type: 'text'
		},
		{
			id: 'change',
			number: '10 / 10',
			heading: 'Your turn.',
			question: (subject) =>
				`If you could change one thing about how schools treat ${subject.toLowerCase()}, what would it be?`,
			placeholder: 'I would change...',
			visual: 'future',
			type: 'text'
		}
	];

	async function saveResponse(media: Record<string, unknown> = {}) {
		saving = true;
		saveError = '';

		try {
			const auth = getFirebaseAuth();

			if (!auth.currentUser) {
				await signInAnonymously(auth);
			}

			await addDoc(collection(db, 'responses'), {
				name: String(answers.name).trim(),
				age: Number(answers.age),
				track: selectedTrack,
				answers: { ...answers },
				...(Object.keys(media).length ? { media } : {}),
				submittedAt: serverTimestamp()
			});

			completed = true;
			stage = 'complete';
		} catch (error) {
			console.error('Firebase submission failed:', error);
			saveError = 'Your response could not be submitted. Please try again.';
		} finally {
			saving = false;
		}
	}

	function revokePreview(url: string) {
		if (url) URL.revokeObjectURL(url);
	}

	function setPhoto(file: File | null) {
		mediaError = '';

		if (
			file &&
			(!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
				file.size > 25 * 1024 * 1024)
		) {
			mediaError = 'Choose a JPG, PNG or WebP image under 25 MB.';
			return;
		}

		revokePreview(photoPreview);
		photoFile = file;
		photoPreview = file ? URL.createObjectURL(file) : '';
	}

	function stopActiveStream() {
		activeStream?.getTracks().forEach((track) => track.stop());
		activeStream = null;
	}

	function getRecordingMime(kind: 'audio' | 'video') {
		const candidates =
			kind === 'audio'
				? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
				: ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

		return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
	}

	async function startRecording(kind: 'audio' | 'video') {
		mediaError = '';

		try {
			const constraints: MediaStreamConstraints =
				kind === 'audio'
					? { audio: true }
					: {
							audio: true,
							video: {
								facingMode: 'user',
								width: { ideal: 1280 },
								height: { ideal: 720 }
							}
						};

			activeStream = await navigator.mediaDevices.getUserMedia(constraints);

			const mimeType = getRecordingMime(kind);

			if (!mimeType) {
				throw new Error('Your browser does not support a compatible recording format.');
			}

			recordingChunks = [];

			const recorder = new MediaRecorder(activeStream, { mimeType });
			activeRecorder = recorder;
			recording = kind;

			recorder.ondataavailable = (event) => {
				if (!event.data.size) return;

				recordingChunks.push(event.data);

				const totalSize = recordingChunks.reduce((sum, chunk) => sum + chunk.size, 0);

				if (totalSize > 24 * 1024 * 1024) {
					mediaError = 'Recording reached the size limit and was stopped.';
					recorder.stop();
				}
			};

			recorder.onerror = () => {
				mediaError = 'Recording failed. Please try again.';
				recording = '';
				activeRecorder = null;
				stopActiveStream();
			};

			recorder.onstop = () => {
				const blob = new Blob(recordingChunks, {
					type: recorder.mimeType || mimeType
				});

				if (blob.size > 0 && blob.size <= 25 * 1024 * 1024) {
					if (kind === 'audio') {
						revokePreview(audioPreview);
						audioBlob = blob;
						audioPreview = URL.createObjectURL(blob);
					} else {
						revokePreview(videoPreview);
						videoBlob = blob;
						videoPreview = URL.createObjectURL(blob);
					}
				} else if (blob.size > 25 * 1024 * 1024) {
					mediaError = 'That recording is too large. Please record a shorter one.';
				}

				recordingChunks = [];
				recording = '';
				activeRecorder = null;
				stopActiveStream();
			};

			recorder.start(1000);
		} catch (error) {
			console.error(error);

			mediaError =
				error instanceof Error ? error.message : 'Could not access your camera or microphone.';

			recording = '';
			stopActiveStream();
		}
	}

	function stopRecording() {
		if (activeRecorder && activeRecorder.state !== 'inactive') {
			activeRecorder.stop();
		}
	}

	function removeMedia(kind: 'photo' | 'audio' | 'video') {
		if (kind === 'photo') {
			revokePreview(photoPreview);
			photoFile = null;
			photoPreview = '';
		} else if (kind === 'audio') {
			revokePreview(audioPreview);
			audioBlob = null;
			audioPreview = '';
		} else {
			revokePreview(videoPreview);
			videoBlob = null;
			videoPreview = '';
		}
	}

	function getExtension(type: string) {
		const mime = type.split(';')[0];

		const extensions: Record<string, string> = {
			'image/jpeg': 'jpg',
			'image/png': 'png',
			'image/webp': 'webp',
			'audio/webm': 'webm',
			'audio/mp4': 'm4a',
			'audio/ogg': 'ogg',
			'video/webm': 'webm',
			'video/mp4': 'mp4'
		};

		return extensions[mime] ?? '';
	}

	async function uploadMedia(file: File | Blob, kind: 'photo' | 'audio' | 'video') {
		const auth = getFirebaseAuth();

		if (!auth.currentUser) {
			await signInAnonymously(auth);
		}

		const token = await auth.currentUser!.getIdToken();
		const type = file.type || '';
		const extension = getExtension(type);

		if (!extension) {
			throw new Error(`Unsupported ${kind} format: ${type || 'unknown'}`);
		}

		const form = new FormData();

		form.append('file', file, `${kind}.${extension}`);
		form.append('kind', kind);

		const response = await fetch('/api/media/upload', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${token}`
			},
			body: form
		});

		const result = await response.json();

		if (!response.ok) {
			throw new Error(result.error || `Could not upload ${kind}.`);
		}

		return {
			path: result.path as string,
			mimeType: type.split(';')[0],
			size: file.size,
			kind
		};
	}

	async function finishSubmission() {
		if ((photoFile || audioBlob || videoBlob) && !mediaConsent) {
			mediaError = 'Please accept the media privacy notice, or remove your attachments.';
			return;
		}

		mediaUploading = true;
		mediaError = '';

		try {
			const media: Record<string, unknown> = {};

			if (photoFile) {
				media.photo = await uploadMedia(photoFile, 'photo');
			}

			if (audioBlob) {
				media.audio = await uploadMedia(audioBlob, 'audio');
			}

			if (videoBlob) {
				media.video = await uploadMedia(videoBlob, 'video');
			}

			await saveResponse(media);
		} catch (error) {
			console.error(error);

			mediaError =
				error instanceof Error ? error.message : 'Media upload failed. Please try again.';
		} finally {
			mediaUploading = false;
		}
	}

	onDestroy(() => {
		if (activeRecorder && activeRecorder.state !== 'inactive') {
			activeRecorder.stop();
		}

		stopActiveStream();

		revokePreview(photoPreview);
		revokePreview(audioPreview);
		revokePreview(videoPreview);
	});

	let current = $derived({
		...questions[step],
		heading:
			typeof questions[step].heading === 'function'
				? questions[step].heading()
				: questions[step].heading,
		question:
			typeof questions[step].question === 'function'
				? questions[step].question(subject)
				: questions[step].question
	});

	function chooseTrack(track) {
		selectedTrack = track;
		stage = 'disclaimer';
		step = 0;
	}

	function startQuiz() {
		stage = 'quiz';
	}

	async function submitAnswer() {
		const id = current.id;
		const rawValue = String(answers[id] ?? '').trim();

		if (!rawValue) return;

		if (id === 'age') {
			const parsedAge = Number(rawValue);

			if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
				return;
			}

			answers.age = String(parsedAge);
		} else {
			answers[id] = rawValue;
		}

		if (step === questions.length - 1) {
			stage = 'media';
			return;
		}

		step++;
	}

	function goBack() {
		if (step > 0) {
			step--;
			setTimeout(() => inputElement?.focus(), 100);
		} else {
			stage = 'disclaimer';
		}
	}

	function restart() {
		answers = {
			name: '',
			age: '',
			curiosity: '',
			assumptions: '',
			family: '',
			grades: '',
			issue: '',
			humanity: '',
			success: '',
			change: ''
		};

		step = 0;
		completed = false;
		selectedTrack = '';
		stage = 'welcome';
	}
</script>

<svelte:head>
	<title>The Quiz</title>
	<meta
		name="description"
		content="An exploration of people, perspectives and creative expression."
	/>
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
	<link
		href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&display=swap"
		rel="stylesheet"
	/>
</svelte:head>

<main>
	<div class="quiz">
		{#if stage === 'welcome'}
			<section class="welcome screen-enter">
				<p class="eyebrow">AN EXPLORATION OF PEOPLE & IDEAS</p>

				<h1>Humanities/Arts<br /><em>Quiz.</em></h1>

				<p class="welcome-subtitle">How, What, Why and When? - Made for GT Unfurled</p>

				<div class="welcome-decoration">
					<div class="decoration-circle"></div>
					<div class="decoration-square"></div>
					<div class="decoration-star">✳</div>
				</div>

				<button class="primary-button" onclick={() => (stage = 'selection')}>
					<span>Get started</span>
					<span class="button-arrow">↗</span>
				</button>

				<p class="welcome-note">TEN QUESTIONS · ONE PERSPECTIVE</p>
			</section>
		{:else if stage === 'selection'}
			<section class="selection screen-enter">
				<p class="eyebrow">FIRST, A LITTLE INTRODUCTION</p>

				<h1>Choose<br /><em>your field.</em></h1>

				<p class="selection-description">Which subject are you here to explore?</p>

				<div class="track-options">
					<button class="track-card humanities-card" onclick={() => chooseTrack('Humanities')}>
						<span class="track-number">01</span>
						<span class="track-symbol">文</span>
						<span class="track-title">Humanities</span>
						<span class="track-description">People, history, society & ideas.</span>
						<span class="track-arrow">↗</span>
					</button>

					<button class="track-card arts-card" onclick={() => chooseTrack('Arts')}>
						<span class="track-number">02</span>
						<span class="track-symbol">✳</span>
						<span class="track-title">Arts</span>
						<span class="track-description">Creativity, expression & imagination.</span>
						<span class="track-arrow">↗</span>
					</button>
				</div>

				<button class="back-button selection-back" onclick={() => (stage = 'welcome')}>
					← Go back
				</button>
			</section>
		{:else if stage === 'disclaimer'}
			<section class="disclaimer screen-enter">
				<p class="eyebrow">{subject.toUpperCase()} · BEFORE WE BEGIN</p>

				<h1>A little<br /><em>note.</em></h1>

				<div class="disclaimer-card">
					<div class="disclaimer-symbol">i</div>

					<h2>Before you continue.</h2>

					<p>
						Your name, age and written answers will be collected for this project. Your name and age
						are for the project administrator and will not be shown in the exhibition.
					</p>

					<p>
						Some written answers may be displayed anonymously in the exhibition. Please do not
						include addresses, phone numbers, school details or other private information.
					</p>

					<p>
						Photos, audio and video are optional. Submitted media is stored privately for project
						review and is not automatically included in the exhibition. If you are under 18, ask a
						parent or guardian and your school before participating.
					</p>

					<p class="disclaimer-final">
						By continuing, you acknowledge that your written answers will be submitted.
					</p>
				</div>

				<button class="primary-button" onclick={startQuiz}>
					<span>I understand, continue</span>
					<span class="button-arrow">↗</span>
				</button>

				<button class="back-button" onclick={() => (stage = 'selection')}>
					← Choose another field
				</button>
			</section>
		{:else if stage === 'media'}
			<section class="media-stage screen-enter">
				<div class="media-intro">
					<p class="eyebrow">{subject.toUpperCase()} · OPTIONAL MEDIA</p>
					<h1>Add a little<br /><em>more.</em></h1>
					<p class="question-text">
						You can attach a photo, a short voice recording or a video. Every item is optional.
					</p>
					<p class="media-privacy">
						Uploads are stored privately and can only be viewed by the project administrator. They
						will not automatically appear in the exhibition.
					</p>
				</div>

				<div class="media-options">
					<article class="media-card">
						<p class="eyebrow">01 / PHOTO</p>
						<h2>Share an image.</h2>

						{#if photoPreview}
							<img src={photoPreview} alt="Selected photo preview" />
							<button class="media-remove" onclick={() => removeMedia('photo')}>
								Remove photo
							</button>
						{:else}
							<label class="media-file-label">
								Choose or take a photo
								<input
									class="media-file-input"
									type="file"
									accept="image/jpeg,image/png,image/webp"
									capture="environment"
									onchange={(event) => setPhoto(event.currentTarget.files?.[0] ?? null)}
								/>
							</label>
							<p class="media-hint">JPG, PNG or WebP · Maximum 25 MB</p>
						{/if}
					</article>

					<article class="media-card">
						<p class="eyebrow">02 / AUDIO</p>
						<h2>Say something.</h2>

						{#if audioPreview}
							<audio controls src={audioPreview}></audio>
							<button class="media-remove" onclick={() => removeMedia('audio')}>
								Remove audio
							</button>
						{:else if recording === 'audio'}
							<p class="recording-label">Recording audio…</p>
							<button class="media-action" onclick={stopRecording}> Stop recording </button>
						{:else}
							<button class="media-action" onclick={() => startRecording('audio')}>
								Start voice recording
							</button>
							<p class="media-hint">Microphone permission required · Maximum 25 MB</p>
						{/if}
					</article>

					<article class="media-card">
						<p class="eyebrow">03 / VIDEO</p>
						<h2>Show your perspective.</h2>

						{#if videoPreview}
							<video controls playsinline src={videoPreview}></video>
							<button class="media-remove" onclick={() => removeMedia('video')}>
								Remove video
							</button>
						{:else if recording === 'video'}
							<p class="recording-label">Recording video…</p>
							<button class="media-action" onclick={stopRecording}> Stop recording </button>
						{:else}
							<button class="media-action" onclick={() => startRecording('video')}>
								Start video recording
							</button>
							<p class="media-hint">Camera and microphone permission required · Maximum 25 MB</p>
						{/if}
					</article>
				</div>

				{#if photoFile || audioBlob || videoBlob}
					<label class="media-consent">
						<input type="checkbox" bind:checked={mediaConsent} />
						<span>
							I understand these optional files will be stored privately for project review and will
							not automatically be shown publicly.
						</span>
					</label>
				{/if}

				{#if mediaError}
					<p class="media-error">{mediaError}</p>
				{/if}

				{#if saveError}
					<p class="media-error">{saveError}</p>
				{/if}

				<div class="media-actions">
					<button
						class="back-button"
						onclick={() => {
							stage = 'quiz';
							step = questions.length - 1;
						}}
					>
						← Back to last answer
					</button>

					<button
						class="primary-button"
						onclick={finishSubmission}
						disabled={mediaUploading || recording !== ''}
					>
						<span>{mediaUploading ? 'Submitting…' : 'Submit response'}</span>
						<span class="button-arrow">↗</span>
					</button>

					<button
						class="media-skip"
						onclick={() => {
							removeMedia('photo');
							removeMedia('audio');
							removeMedia('video');
							mediaConsent = false;
							finishSubmission();
						}}
						disabled={mediaUploading || recording !== ''}
					>
						Skip media and submit
					</button>
				</div>
			</section>
		{:else if !completed}
			<section class:question-right={step % 2 === 1} class="question screen-enter">
				<div class="question-content">
					<p class="eyebrow">{subject.toUpperCase()} · {current.number}</p>

					<h1>{current.heading}</h1>
					<p class="question-text">{current.question}</p>

					<form
						onsubmit={(event) => {
							event.preventDefault();
							submitAnswer();
						}}
					>
						<div class="answer-bar">
							<input
								bind:this={inputElement}
								bind:value={answers[current.id]}
								type="text"
								inputmode={current.type === 'number' ? 'numeric' : 'text'}
								placeholder={current.placeholder}
								aria-label={current.question}
								autocomplete="off"
								maxlength="500"
								required
							/>

							<button
								type="submit"
								aria-label={saving ? 'Submitting' : 'Continue'}
								disabled={saving}
							>
								<span class="enter-arrow">{saving ? '…' : '↵'}</span>
							</button>

							{#if saveError}
								<p class="error">{saveError}</p>
							{/if}
						</div>
					</form>

					<button class="back-button" onclick={goBack}>← Go back</button>
				</div>

				<div class="visual">
					<div class="artwork" class:person-art={current.visual === 'person'}>
						{#if current.visual === 'name'}
							<div class="name-tag">
								<div class="tag-top">HELLO</div>
								<div class="tag-middle">MY NAME IS</div>
								<div class="tag-name">{answers.name || 'YOUR NAME'}</div>
							</div>
						{:else if current.visual === 'person'}
							<div class="person">
								<div class="person-head">
									<div class="person-hair"></div>
									<div class="person-eyes"><i></i><i></i></div>
									<div class="person-mouth"></div>
								</div>
								<div class="person-body">
									<div class="person-arm"></div>
									<div class="person-shirt">
										<span>I AM</span>
										<strong>{answers.age || '??'}</strong>
									</div>
									<div class="person-arm"></div>
								</div>
								<div class="person-legs"><i></i><i></i></div>
							</div>
						{:else if current.visual === 'book'}
							<div class="book-scene">
								<div class="sun"></div>
								<div class="open-book">
									<div class="book-page"><span></span><span></span><span></span></div>
									<div class="book-page"><span></span><span></span><span></span></div>
								</div>
								<div class="little-star star-one">✳</div>
								<div class="little-star star-two">✳</div>
							</div>
						{:else if current.visual === 'thought'}
							<div class="thought-scene">
								<div class="thought-circle circle-one">?</div>
								<div class="thought-circle circle-two">!</div>
								<div class="thought-circle circle-three">...</div>
								<div class="thought-head"><div class="thought-face"></div></div>
								<div class="thought-dot dot-one"></div>
								<div class="thought-dot dot-two"></div>
							</div>
						{:else if current.visual === 'family'}
							<div class="family-scene">
								<div class="family-person family-one">
									<div class="family-head"></div>
									<div class="family-body"></div>
								</div>
								<div class="family-person family-two">
									<div class="family-head"></div>
									<div class="family-body"></div>
								</div>
								<div class="family-person family-three">
									<div class="family-head"></div>
									<div class="family-body"></div>
								</div>
								<div class="family-table"></div>
								<div class="family-heart">♥</div>
							</div>
						{:else if current.visual === 'grades'}
							<div class="grades-scene">
								<div class="paper">
									<div class="paper-heading"></div>
									<div class="paper-line"></div>
									<div class="paper-line"></div>
									<div class="paper-line"></div>
									<div class="paper-line short"></div>
									<div class="paper-grade">?</div>
								</div>
								<div class="pencil"></div>
								<div class="grade-star">✳</div>
							</div>
						{:else if current.visual === 'world'}
							<div class="world-scene">
								<div class="globe">
									<div class="globe-land land-one"></div>
									<div class="globe-land land-two"></div>
									<div class="globe-land land-three"></div>
									<div class="globe-line"></div>
								</div>
								<div class="world-orbit orbit-one"></div>
								<div class="world-orbit orbit-two"></div>
								<div class="world-star">✳</div>
							</div>
						{:else if current.visual === 'human'}
							<div class="human-scene">
								<div class="human-head">
									<div class="human-hair"></div>
									<div class="human-eye"></div>
									<div class="human-eye second"></div>
									<div class="human-smile"></div>
								</div>
								<div class="human-heart">♥</div>
								<div class="human-thought">?</div>
								<div class="human-rays"></div>
							</div>
						{:else if current.visual === 'success'}
							<div class="success-scene">
								<div class="success-sun"></div>
								<div class="success-path"></div>
								<div class="success-flag">✳</div>
								<div class="success-hill hill-one"></div>
								<div class="success-hill hill-two"></div>
							</div>
						{:else if current.visual === 'future'}
							<div class="future-scene">
								<div class="future-window">
									<div class="window-sun"></div>
									<div class="window-hill"></div>
								</div>
								<div class="future-plant">
									<i></i><i></i><i></i>
									<div></div>
								</div>
								<div class="future-star">✳</div>
							</div>
						{/if}
					</div>
				</div>
			</section>
		{:else}
			<section class="completion screen-enter">
				<p class="eyebrow">{subject.toUpperCase()} · COMPLETE</p>
				<h1>Thank you,<br /><em>{answers.name}.</em></h1>
				<p class="question-text">Your perspective matters.</p>

				<div class="complete-art">
					<div class="complete-sun"></div>
					<div class="complete-book"></div>
					<div class="complete-flower">✳</div>
				</div>

				<p class="completion-note">TEN QUESTIONS. ONE PERSPECTIVE.</p>

				<button class="primary-button" onclick={restart}>
					<span>Start again</span>
					<span class="button-arrow">↻</span>
				</button>
			</section>
		{/if}
	</div>

	<footer>
		<span>{stage === 'welcome' ? 'HUMANITIES & ARTS' : subject.toUpperCase()}</span>
		<span>AN EXPLORATION OF YOU</span>
		<span>Made with ❤️ by Manik Sharma and Shashwat Singh.</span>
	</footer>
</main>

<style>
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
	:global(input) {
		font: inherit;
	}

	:global(button:focus-visible) {
		outline: 3px solid #2879a7;
		outline-offset: 5px;
	}

	main {
		min-height: 100svh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 50px 7vw 35px;
	}

	.quiz {
		width: 100%;
		max-width: 1050px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 1;
	}

	.screen-enter {
		animation: screen-enter 650ms cubic-bezier(0.2, 0.75, 0.25, 1) both;
	}

	@keyframes screen-enter {
		from {
			opacity: 0;
			transform: translateY(22px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	/* Welcome */

	.welcome,
	.selection {
		width: 100%;
		min-height: 65vh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		position: relative;
	}

	.welcome h1,
	.selection h1 {
		font-family: 'Instrument Serif', serif;
		font-size: clamp(75px, 12vw, 145px);
		font-weight: 400;
		line-height: 0.77;
		letter-spacing: -4px;
		margin: 25px 0;
	}

	.welcome h1 em,
	.selection h1 em,
	.completion h1 em {
		color: #d93b32;
		font-weight: 400;
	}

	.welcome-subtitle {
		font-size: clamp(13px, 2vw, 17px);
		margin: 18px 0 0;
		letter-spacing: 1px;
	}

	.welcome-decoration {
		width: 200px;
		height: 75px;
		position: relative;
		margin: 25px 0 20px;
	}

	.decoration-circle {
		width: 52px;
		height: 52px;
		border-radius: 50%;
		background: #d9a34c;
		position: absolute;
		left: 25px;
		top: 5px;
		animation: float 3s ease-in-out infinite;
	}

	.decoration-square {
		width: 48px;
		height: 48px;
		background: #2879a7;
		position: absolute;
		right: 35px;
		top: 15px;
		transform: rotate(12deg);
		animation: rotate-float 5s ease-in-out infinite;
	}

	.decoration-star {
		position: absolute;
		top: -5px;
		left: 95px;
		font-size: 40px;
		color: #d93b32;
		animation: spin 12s linear infinite;
	}

	@keyframes float {
		50% {
			transform: translateY(-10px);
		}
	}

	@keyframes rotate-float {
		50% {
			transform: translateY(8px) rotate(25deg);
		}
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.primary-button {
		display: flex;
		align-items: center;
		gap: 35px;
		padding: 17px 20px 17px 25px;
		min-width: 190px;
		justify-content: space-between;
		border: 1.5px solid #211f18;
		background: #211f18;
		color: #f4eee0;
		cursor: pointer;
		font-size: 12px;
		transition:
			background 0.25s,
			color 0.25s,
			transform 0.25s,
			box-shadow 0.25s;
	}

	.primary-button:hover {
		background: #d93b32;
		color: white;
		transform: translateY(-5px);
		box-shadow: 5px 7px 0 #211f18;
	}

	.primary-button:active {
		transform: translateY(-1px);
		box-shadow: 1px 2px 0 #211f18;
	}

	.button-arrow {
		font-size: 22px;
		transition: transform 0.25s;
	}

	.primary-button:hover .button-arrow {
		transform: translate(4px, -3px);
	}

	.welcome-note {
		font-size: 9px;
		letter-spacing: 2px;
		opacity: 0.55;
		margin-top: 30px;
	}

	/* Selection */

	.selection-description {
		font-size: 14px;
		margin: 5px 0 35px;
		opacity: 0.75;
	}

	.track-options {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 20px;
		width: 100%;
		max-width: 700px;
	}

	.track-card {
		position: relative;
		min-height: 230px;
		padding: 25px;
		border: 1.5px solid #211f18;
		text-align: left;
		color: #211f18;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		overflow: hidden;
		transition:
			transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1),
			box-shadow 0.3s,
			background 0.3s;
	}

	.humanities-card {
		background: #d9a34c;
	}

	.arts-card {
		background: #f4eee0;
	}

	.track-card:hover {
		transform: translateY(-9px) rotate(-1deg);
		box-shadow: 8px 10px 0 #211f18;
	}

	.arts-card:hover {
		transform: translateY(-9px) rotate(1deg);
	}

	.track-card:active {
		transform: translateY(-2px);
		box-shadow: 2px 3px 0 #211f18;
	}

	.track-number {
		font-size: 10px;
		letter-spacing: 2px;
		opacity: 0.65;
	}

	.track-symbol {
		font-family: 'Instrument Serif', serif;
		font-size: 65px;
		position: absolute;
		right: 25px;
		top: 28px;
		transition: transform 0.4s;
	}

	.track-card:hover .track-symbol {
		transform: rotate(15deg) scale(1.15);
	}

	.track-title {
		font-family: 'Instrument Serif', serif;
		font-size: 43px;
		margin-top: auto;
	}

	.track-description {
		font-size: 10px;
		margin-top: 8px;
		opacity: 0.7;
	}

	.track-arrow {
		position: absolute;
		right: 25px;
		bottom: 25px;
		font-size: 22px;
		transition: transform 0.25s;
	}

	.track-card:hover .track-arrow {
		transform: translate(5px, -5px);
	}

	.selection-back {
		align-self: center;
	}

	/* Disclaimer */

	.disclaimer {
		width: 100%;
		max-width: 650px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.disclaimer h1 {
		font-family: 'Instrument Serif', serif;
		font-size: clamp(75px, 10vw, 115px);
		font-weight: 400;
		line-height: 0.85;
		letter-spacing: -3px;
		margin: 0 0 35px;
	}

	.disclaimer h1 em {
		color: #d93b32;
		font-weight: 400;
	}

	.disclaimer-card {
		width: 100%;
		padding: 30px;
		background: #f4eee0;
		border: 1.5px solid #211f18;
		text-align: left;
		margin-bottom: 30px;
		box-shadow: 7px 7px 0 #211f18;
	}

	.disclaimer-symbol {
		width: 35px;
		height: 35px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: #2879a7;
		color: white;
		font-family: 'Instrument Serif', serif;
		font-size: 25px;
		margin-bottom: 20px;
	}

	.disclaimer-card h2 {
		font-family: 'Instrument Serif', serif;
		font-size: 32px;
		font-weight: 400;
		margin: 0 0 18px;
	}

	.disclaimer-card p {
		font-size: 12px;
		line-height: 1.9;
		opacity: 0.8;
		margin: 0 0 15px;
	}

	.disclaimer-card .disclaimer-final {
		border-top: 1px solid #211f18;
		padding-top: 15px;
		margin: 20px 0 0;
		opacity: 1;
	}

	/* Questions */

	.question {
		width: 100%;
		display: grid;
		grid-template-columns: 1fr 1fr;
		align-items: center;
		gap: clamp(35px, 8vw, 110px);
	}

	.question-content {
		grid-column: 1;
		grid-row: 1;
		width: 100%;
		max-width: 450px;
	}

	.visual {
		grid-column: 2;
		grid-row: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 360px;
	}

	.question-right .question-content {
		grid-column: 2;
	}

	.question-right .visual {
		grid-column: 1;
	}

	.eyebrow {
		font-size: 10px;
		letter-spacing: 2px;
		margin: 0 0 28px;
		opacity: 0.65;
	}

	h1 {
		font-family: 'Instrument Serif', serif;
		font-size: clamp(65px, 8vw, 105px);
		font-weight: 400;
		line-height: 0.95;
		letter-spacing: -2px;
		margin: 0 0 20px;
	}

	.question-text {
		font-family: 'Instrument Serif', serif;
		font-size: clamp(25px, 3vw, 36px);
		margin: 0 0 38px;
		line-height: 1.15;
	}

	.answer-bar {
		width: 100%;
		height: 62px;
		display: flex;
		border: 1.5px solid #211f18;
		transition: box-shadow 0.25s;
	}

	.answer-bar:focus-within {
		box-shadow: 5px 5px 0 #211f18;
	}

	.answer-bar input {
		min-width: 0;
		flex: 1;
		border: none;
		outline: none;
		background: transparent;
		padding: 0 20px;
		color: #211f18;
		font-size: 13px;
	}

	.answer-bar input::placeholder {
		color: #211f18;
		opacity: 0.5;
	}

	.answer-bar button {
		width: 62px;
		flex-shrink: 0;
		border: none;
		border-left: 1.5px solid #211f18;
		background: #eae2c9;
		color: #211f18;
		cursor: pointer;
		transition:
			background 0.2s,
			color 0.2s;
	}

	.answer-bar button:hover {
		background: #211f18;
		color: #f4eee0;
	}

	.enter-arrow {
		font-size: 30px;
		line-height: 1;
		display: inline-block;
		transition: transform 0.2s;
	}

	.answer-bar button:hover .enter-arrow {
		transform: translate(3px, 3px);
	}

	.back-button {
		display: block;
		border: none;
		background: none;
		color: #211f18;
		opacity: 0.65;
		cursor: pointer;
		font-size: 11px;
		margin-top: 20px;
		padding: 5px 0;
		transition:
			opacity 0.2s,
			transform 0.2s;
	}

	.back-button:hover {
		opacity: 1;
		transform: translateX(-4px);
	}

	/* Name tag */

	.name-tag {
		width: 290px;
		min-height: 170px;
		background: #f4eee0;
		border: 3px solid #211f18;
		border-radius: 8px;
		overflow: hidden;
		box-shadow: 9px 10px 0 #211f18;
		transform: rotate(-4deg);
		transition: transform 250ms ease;
		text-align: center;
		display: flex;
		flex-direction: column;
	}

	.name-tag:hover {
		transform: rotate(2deg) translateY(-5px);
	}

	.tag-top {
		background: #d93b32;
		color: white;
		font-size: 29px;
		font-weight: 500;
		letter-spacing: 4px;
		padding: 10px;
	}

	.tag-middle {
		font-size: 10px;
		letter-spacing: 3px;
		padding: 12px 0 4px;
	}

	.tag-name {
		font-family: 'Instrument Serif', serif;
		font-size: 38px;
		padding: 0 8px 15px;
		overflow-wrap: anywhere;
	}

	/* Person */

	.person {
		width: 180px;
		display: flex;
		flex-direction: column;
		align-items: center;
		transform: scale(1.1);
	}

	.person-head {
		width: 100px;
		height: 100px;
		background: #b9784e;
		border: 3px solid #211f18;
		position: relative;
		z-index: 2;
	}

	.person-hair {
		height: 25px;
		background: #49372b;
		border-bottom: 3px solid #211f18;
	}

	.person-eyes {
		display: flex;
		justify-content: center;
		gap: 27px;
		margin-top: 18px;
	}

	.person-eyes i {
		width: 10px;
		height: 8px;
		background: #f3f0e5;
		border: 2px solid #211f18;
	}

	.person-mouth {
		width: 24px;
		height: 5px;
		background: #70412e;
		margin: 10px auto;
	}

	.person-body {
		display: flex;
		width: 160px;
		height: 110px;
	}

	.person-shirt {
		width: 90px;
		background: #2879a7;
		border: 3px solid #211f18;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		color: white;
		gap: 3px;
	}

	.person-shirt span {
		font-size: 11px;
		letter-spacing: 2px;
	}

	.person-shirt strong {
		font-size: 25px;
	}

	.person-arm {
		width: 35px;
		background: #b9784e;
		border: 3px solid #211f18;
	}

	.person-legs {
		display: flex;
		gap: 8px;
		width: 90px;
		height: 65px;
	}

	.person-legs i {
		flex: 1;
		background: #344d85;
		border: 3px solid #211f18;
	}

	/* Book */

	.book-scene {
		width: 300px;
		height: 270px;
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.sun {
		position: absolute;
		width: 95px;
		height: 95px;
		background: #d9a34c;
		border-radius: 50%;
		top: 15px;
		right: 20px;
	}

	.open-book {
		display: flex;
		width: 230px;
		height: 145px;
		position: relative;
		z-index: 1;
		transform: rotate(-7deg);
		filter: drop-shadow(7px 8px 0 #211f18);
	}

	.book-page {
		flex: 1;
		background: #f4eee0;
		border: 2px solid #211f18;
		padding: 35px 15px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.book-page:first-child {
		border-radius: 8px 0 0 8px;
	}

	.book-page:last-child {
		border-radius: 0 8px 8px 0;
	}

	.book-page span {
		height: 3px;
		background: #a6a080;
	}

	.little-star {
		position: absolute;
		font-size: 32px;
		color: #d93b32;
	}

	.star-one {
		left: 5px;
		top: 35px;
	}

	.star-two {
		right: 0;
		bottom: 25px;
	}

	/* Thought */

	.thought-scene {
		width: 300px;
		height: 290px;
		position: relative;
	}

	.thought-circle {
		position: absolute;
		display: grid;
		place-items: center;
		border: 2px solid #211f18;
		border-radius: 50%;
		font-family: 'Instrument Serif', serif;
		font-size: 35px;
		background: #f4eee0;
		z-index: 2;
	}

	.circle-one {
		width: 75px;
		height: 75px;
		top: 5px;
		left: 20px;
		transform: rotate(-10deg);
	}

	.circle-two {
		width: 85px;
		height: 85px;
		top: 30px;
		right: 10px;
		background: #d9a34c;
	}

	.circle-three {
		width: 70px;
		height: 70px;
		bottom: 5px;
		right: 25px;
	}

	.thought-head {
		position: absolute;
		width: 115px;
		height: 145px;
		background: #b9784e;
		border: 3px solid #211f18;
		border-radius: 48% 48% 43% 43%;
		bottom: 15px;
		left: 85px;
	}

	.thought-face {
		width: 45px;
		height: 5px;
		background: #70412e;
		position: absolute;
		bottom: 40px;
		left: 32px;
	}

	.thought-dot {
		position: absolute;
		background: #211f18;
		border-radius: 50%;
	}

	.dot-one {
		width: 14px;
		height: 14px;
		left: 45px;
		top: 110px;
	}

	.dot-two {
		width: 9px;
		height: 9px;
		left: 27px;
		top: 140px;
	}

	/* Family */

	.family-scene {
		width: 310px;
		height: 270px;
		position: relative;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: 15px;
		padding-bottom: 30px;
	}

	.family-person {
		display: flex;
		flex-direction: column;
		align-items: center;
		z-index: 1;
	}

	.family-head {
		width: 55px;
		height: 58px;
		background: #b9784e;
		border: 2px solid #211f18;
		border-radius: 45% 45% 40% 40%;
	}

	.family-body {
		width: 70px;
		height: 90px;
		background: #2879a7;
		border: 2px solid #211f18;
		border-radius: 12px 12px 0 0;
	}

	.family-two .family-body {
		background: #d9a34c;
	}

	.family-three .family-body {
		background: #d93b32;
	}

	.family-two {
		transform: translateY(-15px);
	}

	.family-table {
		position: absolute;
		bottom: 0;
		left: 0;
		width: 100%;
		height: 20px;
		background: #70412e;
		border: 2px solid #211f18;
	}

	.family-heart {
		position: absolute;
		top: 10px;
		right: 30px;
		font-size: 45px;
		color: #d93b32;
	}

	/* Grades */

	.grades-scene {
		width: 290px;
		height: 290px;
		position: relative;
		display: grid;
		place-items: center;
	}

	.paper {
		width: 180px;
		height: 225px;
		background: #f4eee0;
		border: 2px solid #211f18;
		box-shadow: 8px 8px 0 #211f18;
		transform: rotate(-7deg);
		padding: 25px 18px;
		position: relative;
	}

	.paper-heading {
		width: 80%;
		height: 8px;
		background: #d93b32;
		margin-bottom: 25px;
	}

	.paper-line {
		width: 100%;
		height: 3px;
		background: #b9b39c;
		margin-bottom: 15px;
	}

	.paper-line.short {
		width: 60%;
	}

	.paper-grade {
		position: absolute;
		right: 15px;
		bottom: 10px;
		font-family: 'Instrument Serif', serif;
		font-size: 65px;
		color: #d93b32;
		transform: rotate(8deg);
	}

	.pencil {
		position: absolute;
		width: 12px;
		height: 120px;
		background: #d9a34c;
		border: 2px solid #211f18;
		transform: rotate(35deg);
		right: 15px;
		bottom: 15px;
	}

	.grade-star {
		position: absolute;
		top: 15px;
		left: 10px;
		color: #d93b32;
		font-size: 40px;
	}

	/* World */

	.world-scene {
		width: 300px;
		height: 300px;
		position: relative;
		display: grid;
		place-items: center;
	}

	.globe {
		width: 190px;
		height: 190px;
		background: #2879a7;
		border: 3px solid #211f18;
		border-radius: 50%;
		overflow: hidden;
		position: relative;
		box-shadow: 9px 10px 0 #211f18;
	}

	.globe-land {
		position: absolute;
		background: #d9a34c;
		border: 2px solid #211f18;
		border-radius: 45% 35% 50% 30%;
	}

	.land-one {
		width: 75px;
		height: 65px;
		top: 25px;
		left: 25px;
		transform: rotate(25deg);
	}

	.land-two {
		width: 55px;
		height: 95px;
		bottom: 10px;
		right: 35px;
		transform: rotate(-25deg);
	}

	.land-three {
		width: 35px;
		height: 45px;
		top: 85px;
		left: 45px;
		transform: rotate(15deg);
	}

	.globe-line {
		position: absolute;
		width: 100%;
		height: 65px;
		border: 2px solid #f4eee0;
		border-radius: 50%;
		top: 60px;
	}

	.world-orbit {
		position: absolute;
		width: 270px;
		height: 110px;
		border: 2px solid #211f18;
		border-radius: 50%;
	}

	.orbit-one {
		transform: rotate(35deg);
	}

	.orbit-two {
		transform: rotate(-35deg);
	}

	.world-star {
		position: absolute;
		right: 10px;
		top: 10px;
		font-size: 38px;
		color: #d93b32;
	}

	/* Human */

	.human-scene {
		width: 300px;
		height: 300px;
		position: relative;
		display: grid;
		place-items: center;
	}

	.human-head {
		width: 140px;
		height: 175px;
		border: 3px solid #211f18;
		background: #b9784e;
		border-radius: 48% 48% 42% 42%;
		position: relative;
	}

	.human-hair {
		position: absolute;
		top: -5px;
		left: -3px;
		width: 140px;
		height: 55px;
		background: #49372b;
		border: 2px solid #211f18;
		border-radius: 60% 60% 10% 10%;
	}

	.human-eye {
		position: absolute;
		top: 85px;
		left: 35px;
		width: 10px;
		height: 10px;
		background: #211f18;
		border-radius: 50%;
	}

	.human-eye.second {
		left: auto;
		right: 35px;
	}

	.human-smile {
		position: absolute;
		bottom: 35px;
		left: 48px;
		width: 38px;
		height: 15px;
		border-bottom: 3px solid #211f18;
		border-radius: 50%;
	}

	.human-heart {
		position: absolute;
		left: 10px;
		bottom: 40px;
		color: #d93b32;
		font-size: 55px;
	}

	.human-thought {
		position: absolute;
		top: 5px;
		right: 10px;
		width: 70px;
		height: 70px;
		border: 2px solid #211f18;
		border-radius: 50%;
		background: #f4eee0;
		display: grid;
		place-items: center;
		font-family: 'Instrument Serif', serif;
		font-size: 38px;
	}

	.human-rays {
		position: absolute;
		width: 230px;
		height: 230px;
		border: 2px dashed #211f18;
		border-radius: 50%;
		z-index: -1;
	}

	/* Success */

	.success-scene {
		width: 300px;
		height: 290px;
		position: relative;
		overflow: hidden;
	}

	.success-sun {
		position: absolute;
		width: 105px;
		height: 105px;
		border-radius: 50%;
		background: #d9a34c;
		top: 15px;
		left: 100px;
	}

	.success-hill {
		position: absolute;
		width: 260px;
		height: 150px;
		border: 2px solid #211f18;
		border-radius: 50% 50% 0 0;
		bottom: -70px;
	}

	.hill-one {
		background: #2879a7;
		left: -100px;
		transform: rotate(-10deg);
	}

	.hill-two {
		background: #d9a34c;
		right: -110px;
		transform: rotate(10deg);
	}

	.success-path {
		position: absolute;
		width: 70px;
		height: 190px;
		border-left: 3px dashed #f4eee0;
		border-right: 3px dashed #f4eee0;
		bottom: -60px;
		left: 115px;
		transform: rotate(15deg);
		z-index: 1;
	}

	.success-flag {
		position: absolute;
		top: 80px;
		right: 30px;
		font-size: 38px;
		color: #d93b32;
	}

	/* Future */

	.future-scene {
		width: 300px;
		height: 300px;
		position: relative;
	}

	.future-window {
		position: absolute;
		width: 190px;
		height: 220px;
		background: #f4eee0;
		border: 3px solid #211f18;
		border-radius: 100px 100px 0 0;
		left: 35px;
		top: 25px;
		overflow: hidden;
		box-shadow: 8px 8px 0 #211f18;
	}

	.window-sun {
		width: 65px;
		height: 65px;
		background: #d9a34c;
		border-radius: 50%;
		position: absolute;
		top: 35px;
		left: 65px;
	}

	.window-hill {
		position: absolute;
		width: 230px;
		height: 120px;
		background: #2879a7;
		border: 2px solid #211f18;
		border-radius: 50% 50% 0 0;
		bottom: -55px;
		left: -25px;
	}

	.future-plant {
		position: absolute;
		bottom: 20px;
		right: 10px;
		width: 60px;
		height: 100px;
	}

	.future-plant div {
		position: absolute;
		bottom: 0;
		width: 50px;
		height: 45px;
		background: #d93b32;
		border: 2px solid #211f18;
		border-radius: 0 0 10px 10px;
	}

	.future-plant i {
		position: absolute;
		bottom: 45px;
		left: 22px;
		width: 17px;
		height: 48px;
		background: #386b43;
		border: 2px solid #211f18;
		border-radius: 100% 0 100% 0;
		transform: rotate(-25deg);
		transform-origin: bottom;
	}

	.future-plant i:nth-child(2) {
		transform: rotate(30deg);
		left: 5px;
	}

	.future-plant i:nth-child(3) {
		transform: rotate(60deg);
		left: 30px;
	}

	.future-star {
		position: absolute;
		top: 5px;
		right: 10px;
		color: #d93b32;
		font-size: 40px;
	}

	/* Completion */

	.completion {
		width: 100%;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.completion h1 {
		font-size: clamp(55px, 8vw, 90px);
	}

	.complete-art {
		width: 240px;
		height: 190px;
		position: relative;
		margin: 20px 0;
	}

	.complete-sun {
		position: absolute;
		width: 120px;
		height: 120px;
		background: #d9a34c;
		border-radius: 50%;
		top: 0;
		left: 60px;
	}

	.complete-book {
		position: absolute;
		width: 160px;
		height: 65px;
		background: #f4eee0;
		border: 3px solid #211f18;
		border-radius: 5px;
		bottom: 10px;
		left: 40px;
		transform: rotate(-5deg);
		box-shadow: 6px 6px 0 #211f18;
	}

	.complete-flower {
		position: absolute;
		font-size: 45px;
		color: #d93b32;
		right: 0;
		top: 10px;
	}

	.completion-note {
		font-size: 10px;
		letter-spacing: 2px;
		opacity: 0.6;
		margin: 10px 0 30px;
	}

	footer {
		width: 100%;
		max-width: 1050px;
		display: flex;
		justify-content: space-between;
		font-size: 9px;
		letter-spacing: 1.5px;
		opacity: 0.6;
		padding-top: 40px;
	}

	@media (max-width: 650px) {
		main {
			padding: 35px 24px 25px;
		}

		.welcome h1,
		.selection h1 {
			font-size: clamp(70px, 16vw, 100px);
		}

		.track-options {
			grid-template-columns: 1fr;
			max-width: 400px;
			gap: 14px;
		}

		.track-card {
			min-height: 175px;
		}

		.track-title {
			font-size: 36px;
		}

		.disclaimer-card {
			padding: 22px;
		}

		.disclaimer-card p {
			font-size: 11px;
		}

		.question {
			grid-template-columns: 1fr;
			gap: 25px;
		}

		.question-content,
		.question-right .question-content {
			grid-column: 1;
			grid-row: 1;
			max-width: none;
		}

		.visual,
		.question-right .visual {
			grid-column: 1;
			grid-row: 2;
			min-height: 250px;
		}

		.question-content h1 {
			font-size: 72px;
		}

		.name-tag {
			width: 230px;
			min-height: 140px;
		}

		.tag-top {
			font-size: 23px;
		}

		.person {
			transform: scale(0.85);
		}

		footer {
			font-size: 8px;
			gap: 15px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		*,
		*::before,
		*::after {
			animation-duration: 0.01ms !important;
			animation-iteration-count: 1 !important;
			transition-duration: 0.01ms !important;
		}
	}

	.media-stage {
		width: 100%;
		max-width: 900px;
		padding: 30px 0;
	}

	.media-intro {
		max-width: 620px;
		margin: 0 auto 30px;
		text-align: center;
	}

	.media-intro h1 {
		font-family: 'Instrument Serif', serif;
		font-size: clamp(48px, 7vw, 76px);
		font-weight: 400;
		line-height: 0.95;
		margin: 18px 0;
	}

	.media-intro h1 em {
		color: #d93b32;
	}

	.media-privacy,
	.media-hint {
		font-size: 10px;
		line-height: 1.8;
		opacity: 0.65;
	}

	.media-options {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}

	.media-card {
		min-width: 0;
		padding: 20px;
		background: #f4eee0;
		border: 1px solid #211f1825;
	}

	.media-card h2 {
		font-family: 'Instrument Serif', serif;
		font-size: 27px;
		font-weight: 400;
		margin: 10px 0 22px;
	}

	.media-file-label,
	.media-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 12px 14px;
		background: #211f18;
		color: #f4eee0;
		border: 0;
		font-size: 10px;
		cursor: pointer;
	}

	.media-file-input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
	}

	.media-card img,
	.media-card video {
		display: block;
		width: 100%;
		max-height: 220px;
		object-fit: contain;
		background: #211f18;
		margin: 12px 0;
	}

	.media-card audio {
		width: 100%;
		margin: 12px 0;
	}

	.media-remove,
	.media-skip {
		display: block;
		border: 0;
		background: transparent;
		color: #d93b32;
		padding: 12px 0;
		font: inherit;
		font-size: 10px;
		cursor: pointer;
	}

	.media-consent {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		max-width: 680px;
		margin: 22px auto;
		font-size: 10px;
		line-height: 1.7;
		cursor: pointer;
	}

	.media-consent input {
		margin-top: 2px;
		accent-color: #2879a7;
	}

	.recording-label {
		font-size: 10px;
		color: #d93b32;
		margin: 15px 0;
	}

	.media-error {
		color: #b3261e;
		font-size: 10px;
		text-align: center;
		margin: 15px 0;
	}

	.media-actions {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		margin-top: 25px;
	}

	.media-actions .primary-button {
		min-width: 230px;
	}

	@media (max-width: 700px) {
		.media-options {
			grid-template-columns: 1fr;
		}

		.media-card {
			padding: 18px;
		}
	}
</style>
