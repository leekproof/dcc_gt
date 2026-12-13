import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	FIREBASE_PROJECT_ID: {},
	SUPABASE_URL: {},
	SUPABASE_SERVICE_ROLE_KEY: {}
});