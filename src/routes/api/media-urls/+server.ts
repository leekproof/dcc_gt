
import { json } from '@sveltejs/kit';
import { createClient } from '@supabase/supabase-js';
import { verifyFirebaseToken, getSupabaseConfig } from '#lib/server/media-auth';
import type { RequestHandler } from './$types';

const ADMIN_UID = 'mkuTSSmCsZaR7lXfVlk3zAupOvo2';
const BUCKET = 'quiz-bucket';

const PATH_PATTERN =
	/^[A-Za-z0-9_-]{1,128}\/[0-9a-f-]{36}\.(jpg|png|webp|webm|m4a|ogg|mp4)$/i;

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { uid } = await verifyFirebaseToken(request);

		if (uid !== ADMIN_UID) {
			return json({ error: 'Admin access required.' }, { status: 403 });
		}

		const body = await request.json();
		const paths = body?.paths;

		if (
			!Array.isArray(paths) ||
			paths.length > 3 ||
			!paths.every(
				(path: unknown) =>
					typeof path === 'string' && PATH_PATTERN.test(path)
			)
		) {
			return json({ error: 'Invalid media paths.' }, { status: 400 });
		}

		if (paths.length === 0) {
			return json({ urls: {} });
		}

		const { url, serviceKey } = getSupabaseConfig();

		const supabase = createClient(url, serviceKey, {
			auth: {
				persistSession: false,
				autoRefreshToken: false
			}
		});

		const { data, error } = await supabase.storage
			.from(BUCKET)
			.createSignedUrls(paths, 300);

		if (error || !data) {
			console.error('Signing error:', error?.message);

			return json(
				{ error: 'Could not load submitted media.' },
				{ status: 502 }
			);
		}

		const urls: Record<string, string> = {};

		for (const item of data) {
			if (item.path && item.signedUrl) {
				urls[item.path] = item.signedUrl;
			}
		}

		return json({ urls });
	} catch (error) {
		console.error('Admin media error:', error);

		return json(
			{ error: 'Could not authorize media access.' },
			{ status: 401 }
		);
	}
};
