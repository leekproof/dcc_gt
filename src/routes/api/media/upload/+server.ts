
import { json } from '@sveltejs/kit';
import { createClient } from '@supabase/supabase-js';
import { verifyFirebaseToken, getSupabaseConfig } from '#lib/server/media-auth';
import type { RequestHandler } from './$types';

const BUCKET = 'quiz-bucket';
const MAX_BYTES = 25 * 1024 * 1024;

const allowed: Record<string, Record<string, string>> = {
	photo: {
		'image/jpeg': 'jpg',
		'image/png': 'png',
		'image/webp': 'webp'
	},
	audio: {
		'audio/webm': 'webm',
		'audio/mp4': 'm4a',
		'audio/ogg': 'ogg'
	},
	video: {
		'video/webm': 'webm',
		'video/mp4': 'mp4'
	}
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { uid } = await verifyFirebaseToken(request);

		const form = await request.formData();
		const file = form.get('file');
		const kind = form.get('kind');

		if (
			!(file instanceof File) ||
			typeof kind !== 'string' ||
			!['photo', 'audio', 'video'].includes(kind)
		) {
			return json({ error: 'Invalid upload.' }, { status: 400 });
		}

		if (file.size <= 0 || file.size > MAX_BYTES) {
			return json(
				{ error: 'Files must be between 1 byte and 25 MB.' },
				{ status: 413 }
			);
		}

		const mimeType = file.type.split(';')[0].toLowerCase();
		const extension = allowed[kind][mimeType];

		if (!extension) {
			return json({ error: 'Unsupported file type.' }, { status: 415 });
		}

		const { url, serviceKey } = getSupabaseConfig();

		const supabase = createClient(url, serviceKey, {
			auth: {
				persistSession: false,
				autoRefreshToken: false
			}
		});

		// Every participant gets their own folder.
		const path = `${uid}/${crypto.randomUUID()}.${extension}`;

		const bytes = new Uint8Array(await file.arrayBuffer());

		const { error } = await supabase.storage
			.from(BUCKET)
			.upload(path, bytes, {
				contentType: mimeType,
				cacheControl: '3600',
				upsert: false
			});

		if (error) {
			console.error('Supabase upload failed:', error.message);

			return json(
				{ error: 'Storage upload failed.' },
				{ status: 502 }
			);
		}

		return json({ path });
	} catch (error) {
		console.error('Upload error:', error);

		return json(
			{ error: 'Upload could not be authorized or completed.' },
			{ status: 401 }
		);
	}
};
