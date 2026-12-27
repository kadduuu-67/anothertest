import { firebaseConfig } from '../../firebase-config.js';

let firebasePromise;
export function isFirebaseConfigured() {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.databaseURL && firebaseConfig.projectId && firebaseConfig.appId);
}
export async function getFirebase() {
  if (!isFirebaseConfigured()) throw new Error('Firebase is not configured. Add your Firebase web app settings to firebase-config.js.');
  if (!firebasePromise) {
    firebasePromise = Promise.all([
      import('https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js')
    ]).then(async ([appMod, authMod, dbMod]) => {
      const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
      const auth = authMod.getAuth(app);
      if (!auth.currentUser) await authMod.signInAnonymously(auth);
      return { app, auth, db: dbMod.getDatabase(app), ...dbMod };
    }).catch(error => { firebasePromise = null; throw error; });
  }
  return firebasePromise;
}
