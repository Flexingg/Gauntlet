/**
 * Blocking and reporting, shared across Cor925 (see cor925/firestore.rules):
 *   users/{uid}/blocks/{bid}   private; while it exists bid can't friend me or join my challenges
 *   reports/{rid}              write-only; Cor925 reviews them in the Firebase console
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { removeFriend } from '../cor925/friends';
import { badRequest } from '../apiError';
import { REPORT_REASONS, type BlockedPerson, type ReportReason } from '../safety';
import { cloud } from './ctx';
import { route } from './router';

export async function blockedUids(): Promise<Set<string>> {
  const { db, uid } = cloud();
  const snap = await getDocs(collection(db, 'users', uid, 'blocks')).catch(() => null);
  return new Set(snap?.docs.map((d) => d.id) ?? []);
}

route('GET /api/blocks', async (): Promise<BlockedPerson[]> => {
  const { db, uid } = cloud();
  const snap = await getDocs(collection(db, 'users', uid, 'blocks'));
  return snap.docs.map((d) => ({ id: d.id, displayName: (d.data().name as string) || 'Someone' }));
});

/** Block: they can't friend me or join my challenges, and any friendship or request ends. */
route('POST /api/blocks', async ({ body }) => {
  const { db, uid } = cloud();
  const b = (body ?? {}) as { userId?: string; name?: string };
  if (!b.userId || b.userId === uid) throw badRequest('Pick someone to block.');
  const other = b.userId;
  await setDoc(doc(db, 'users', uid, 'blocks', other), {
    name: (b.name ?? '').slice(0, 200),
    created: serverTimestamp(),
  });
  await deleteDoc(doc(db, 'friendRequests', `${other}_${uid}`)).catch(() => undefined);
  await deleteDoc(doc(db, 'friendRequests', `${uid}_${other}`)).catch(() => undefined);
  await removeFriend(db, uid, other).catch(() => undefined);
  return { ok: true };
});

route('DELETE /api/blocks/:id', async ({ params }) => {
  const { db, uid } = cloud();
  await deleteDoc(doc(db, 'users', uid, 'blocks', params.id!));
  return { ok: true };
});

route('POST /api/reports', async ({ body }) => {
  const { db, uid } = cloud();
  const b = (body ?? {}) as {
    userId?: string;
    challengeId?: string;
    reason?: string;
    details?: string;
  };
  if (!b.userId || b.userId === uid) throw badRequest('Pick someone to report.');
  if (!REPORT_REASONS.some((r) => r.key === b.reason)) throw badRequest('Pick a reason.');
  await addDoc(collection(db, 'reports'), {
    reporter: uid,
    app: 'gauntlet',
    targetUid: b.userId,
    ...(b.challengeId ? { challengeId: b.challengeId } : {}),
    reason: b.reason as ReportReason,
    details: (b.details ?? '').trim().slice(0, 1000),
    created: serverTimestamp(),
  });
  return { ok: true };
});
