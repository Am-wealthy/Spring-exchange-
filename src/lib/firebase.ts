import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export const GOOGLE_OAUTH_CLIENT_ID = firebaseConfig.oAuthClientId || '';

function mapFirebaseGoogleAuthError(err: any): Error {
  const code = String(err?.code || '');
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Your browser blocked the Google sign-in popup. Allow popups for this site and tap Continue with Google again.'
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('Google sign-in popup was closed before completing sign-in.');
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      'This preview domain is not yet authorized in Firebase Auth. Please sign in with Student Email below or open from the main app domain.'
    );
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Network error while contacting Google. Please check your connection.');
  }
  return new Error(err?.message || 'Google sign-in failed. Please try again.');
}

/**
 * Opens Google's popup account chooser via Firebase Auth so sign-in works cleanly inside the iframe without 403 redirects.
 */
export async function signInWithRealGoogle(): Promise<{
  email: string;
  displayName: string;
  photoURL: string;
  uid: string;
  firebaseIdToken: string;
  googleIdToken: string | null;
}> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    if (!user.email) {
      throw new Error('Google did not return an email address.');
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const firebaseIdToken = await user.getIdToken();
    return {
      uid: user.uid,
      email: user.email.toLowerCase(),
      displayName: user.displayName || user.email.split('@')[0],
      photoURL: user.photoURL || '',
      firebaseIdToken,
      googleIdToken: credential?.idToken || null,
    };
  } catch (err: any) {
    throw mapFirebaseGoogleAuthError(err);
  }
}

/**
 * Signs into Firebase using a Google One Tap ID token credential.
 */
export async function signInWithGoogleIdToken(idToken: string): Promise<{
  email: string;
  displayName: string;
  photoURL: string;
  uid: string;
}> {
  const credential = GoogleAuthProvider.credential(idToken);
  const result = await signInWithCredential(auth, credential);
  const user = result.user;
  return {
    uid: user.uid,
    email: (user.email || '').toLowerCase(),
    displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Poly Student'),
    photoURL: user.photoURL || '',
  };
}

export function subscribeToGoogleAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}

export async function getFirebaseIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function signOutGoogle() {
  await signOut(auth);
}
