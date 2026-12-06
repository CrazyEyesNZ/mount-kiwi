import { app, db } from './firebase-config.js';
import { createUserWithEmailAndPassword, getAuth, onAuthStateChanged, sendEmailVerification, signInWithEmailAndPassword, signOut } from
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { collection, doc, getDoc, onSnapshot, runTransaction, serverTimestamp, setDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const auth = getAuth(app);
const pages = new Set(['orders.html', 'inventory.html', 'analytics.html', 'logs.html',
  'intake.html', 'progress.html', 'packaging.html', 'shipping.html', 'access-requests.html']);
const allowedRoles = new Set(['owner', 'nikki', 'rita']);

async function roleFor(user) {
  const profile = await getDoc(doc(db, 'app_access', user.uid));
  return profile.exists() && allowedRoles.has(profile.data().role) ? profile.data().role : null;
}

function loginUrl() {
  const page = location.pathname.split('/').pop();
  const url = new URL('sign-in.html', location.href);
  if (pages.has(page)) url.searchParams.set('next', page + location.search);
  return url;
}

export function requireWorkspace(workspace) {
  return new Promise(resolve => {
    let established = false;
    onAuthStateChanged(auth, async user => {
      if (!user || !user.emailVerified) {
        location.replace(loginUrl());
        return;
      }
      if (established) return;
      try {
        const role = await roleFor(user);
        if (!role) {
          await signOut(auth);
          return;
        }
        if ((workspace === 'owner' && role !== 'owner') || (workspace === 'nikki' && role === 'rita')) {
          location.replace('intake.html');
          return;
        }

        const controls = document.createElement('nav');
        controls.className = 'account-controls';
        controls.setAttribute('aria-label', 'Account');
        if (role !== 'rita') {
          const workspaceLink = document.createElement('a');
          workspaceLink.href = workspace === 'nikki' ? 'intake.html' : 'orders.html';
          workspaceLink.textContent = workspace === 'nikki' ? 'Rita’s workspace' : 'Nikki’s workspace';
          controls.append(workspaceLink);
        }
        if (role === 'owner' && workspace !== 'owner') {
          const requests = document.createElement('a');
          requests.href = 'access-requests.html';
          requests.textContent = 'Access requests';
          controls.append(requests);
        }
        const exit = document.createElement('button');
        exit.type = 'button';
        exit.textContent = 'Sign out';
        exit.addEventListener('click', () => signOut(auth));
        controls.append(exit);
        document.querySelector('header')?.after(controls);
        established = true;
        resolve();
      } catch (error) {
        console.error('Could not check access', error);
        const status = document.createElement('p');
        status.setAttribute('role', 'alert');
        status.textContent = 'Could not check your access. Retry by reloading the page.';
        document.querySelector('header')?.after(status);
      }
    }, error => console.error('Sign-in status unavailable', error));
  });
}

export async function signUpForMountKiwi(email, password) {
  const { user } = await createUserWithEmailAndPassword(auth, email, password);
  try {
    await sendEmailVerification(user);
  } finally {
    await signOut(auth);
  }
}

export async function resendMountKiwiVerification(email, password) {
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  try {
    if (user.emailVerified) return 'Your email is already verified. Use Sign in to continue.';
    await sendEmailVerification(user);
    return 'Verification email requested. Check your inbox and junk folder.';
  } finally {
    await signOut(auth);
  }
}

export async function signInToMountKiwi(email, password) {
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  if (!user.emailVerified) {
    await signOut(auth);
    return 'Verify your email using the link we sent, then sign in again.';
  }
  const role = await roleFor(user);
  if (!role) {
    const request = doc(db, 'access_requests', user.uid);
    try {
      if (!(await getDoc(request)).exists()) {
        await setDoc(request, { email: user.email, requestedAt: serverTimestamp() });
      }
    } finally {
      await signOut(auth);
    }
    return 'Your account is waiting for approval. Sign in again after the owner approves it.';
  }
  const requested = new URLSearchParams(location.search).get('next') || '';
  const [page] = requested.split('?');
  if (pages.has(page)) {
    location.replace(requested);
  } else {
    location.replace(role === 'rita' ? 'intake.html' : 'orders.html');
  }
}

export function subscribeAccessRequests(callback, onError) {
  return onSnapshot(collection(db, 'access_requests'), snapshot => {
    callback(snapshot.docs.map(entry => ({ uid: entry.id, ...entry.data() })));
  }, onError);
}

export function approveAccess(uid, role) {
  const request = doc(db, 'access_requests', uid);
  const profile = doc(db, 'app_access', uid);
  const slot = doc(db, 'access_slots', role);
  return runTransaction(db, async transaction => {
    const pending = await transaction.get(request);
    const occupied = await transaction.get(slot);
    if (!pending.exists()) throw new Error('This request has already been processed.');
    if (occupied.exists()) throw new Error('That role has already been assigned.');
    transaction.set(slot, { uid });
    transaction.set(profile, { role });
    transaction.delete(request);
  });
}
