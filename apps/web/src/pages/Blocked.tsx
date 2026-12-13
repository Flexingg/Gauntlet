import { initials } from '@gauntlet/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, Empty, ErrorBox, Header, Screen, toast } from '../components/ui';
import { SkeletonList } from '../components/Skeleton';
import { del } from '../lib/api';
import { blockedKey, useBlocked, type BlockedPerson } from '../lib/safety';
import { invalidateSyncedData } from '../lib/syncedData';

/** People you've blocked, with Unblock. */
export function BlockedPage() {
  const q = useBlocked();
  const qc = useQueryClient();

  async function unblock(p: BlockedPerson) {
    try {
      await del(`/api/blocks/${p.id}`);
      toast(`Unblocked ${p.displayName}`);
      await qc.invalidateQueries({ queryKey: blockedKey });
      await invalidateSyncedData(qc);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Something went wrong');
    }
  }

  return (
    <Screen>
      <Header title="Blocked people" back />
      <p className="muted" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 0 }}>
        People you block can't send you friend requests or join your challenges. They aren't told.
      </p>
      <ErrorBox error={q.error} />
      {q.isPending && <SkeletonList rows={2} />}
      {q.data && !q.data.length && <Empty title="You haven't blocked anyone." />}
      {q.data && q.data.length > 0 && (
        <div className="list">
          {q.data.map((p) => (
            <div key={p.id} className="item">
              <Avatar user={{ initials: initials(p.displayName) }} size={36} />
              <div className="grow t">{p.displayName}</div>
              <button
                className="btn sm secondary"
                style={{ width: 'auto' }}
                onClick={() => unblock(p)}
              >
                Unblock
              </button>
            </div>
          ))}
        </div>
      )}
    </Screen>
  );
}
