
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';

const firebaseConfig = {
	apiKey: 'AIzaSyDaPFdfNdhUZ-I2TWycsM4aS1i5Uj9hNec',
	authDomain: 'exhibitionstuff2012.firebaseapp.com',
	projectId: 'exhibitionstuff2012',
	storageBucket: 'exhibitionstuff2012.firebasestorage.app',
	messagingSenderId: '930029275540',
	appId: '1:930029275540:web:93999e095718e77d516781'
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app);

// Call this only in the browser, not during SSR.
export function getFirebaseAuth() {
	return getAuth(app);
}
