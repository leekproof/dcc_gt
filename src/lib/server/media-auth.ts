
import { importX509, decodeProtectedHeader, jwtVerify } from 'jose';
import {
	FIREBASE_PROJECT_ID,
	SUPABASE_URL,
	SUPABASE_SERVICE_ROLE_KEY
} from '$app/env/private';

const CERT_URL =
	'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpireAt = 0;

async function getCertificate(kid: string) {
	if (Date.now() >= certsExpireAt || !cachedCerts[kid]) {
		const response = await fetch(CERT_URL);

		if (!response.ok) {
			throw new Error('Could not retrieve Firebase certificates.');
		}

		cachedCerts = await response.json();

		const cacheControl = response.headers.get('cache-control') ?? '';
		const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] ?? 3600);

		certsExpireAt = Date.now() + Math.max(60, maxAge) * 1000;
	}

	const certificate = cachedCerts[kid];

	if (!certificate) {
		throw new Error('Unknown Firebase signing key.');
	}

	return importX509(certificate, 'RS256');
}

export async function verifyFirebaseToken(request: Request) {
	const authorization = request.headers.get('authorization') ?? '';
	const match = authorization.match(/^Bearer\s+(.+)$/i);

	if (!match) {
		throw new Error('Missing bearer token.');
	}

	const projectId = FIREBASE_PROJECT_ID;

	if (!projectId) {
		throw new Error('FIREBASE_PROJECT_ID is missing.');
	}

	const token = match[1];
	const header = decodeProtectedHeader(token);

	if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
		throw new Error('Invalid Firebase token header.');
	}

	const key = await getCertificate(header.kid);

	const { payload } = await jwtVerify(token, key, {
		issuer: `https://securetoken.google.com/${projectId}`,
		audience: projectId,
		algorithms: ['RS256']
	});

	const now = Math.floor(Date.now() / 1000);

	if (
		typeof payload.sub !== 'string' ||
		!payload.sub ||
		typeof payload.iat !== 'number' ||
		payload.iat > now ||
		typeof payload.auth_time !== 'number' ||
		payload.auth_time > now
	) {
		throw new Error('Invalid Firebase token claims.');
	}

	return { uid: payload.sub };
}

export function getSupabaseConfig() {
	const url = SUPABASE_URL;
	const serviceKey = SUPABASE_SERVICE_ROLE_KEY;

	if (!url || !serviceKey) {
		throw new Error('Supabase environment variables are missing.');
	}

	return { url, serviceKey };
}
