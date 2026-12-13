import { useEffect, useState } from 'react';
import { post } from '../lib/api';
import { REPORT_REASONS } from '../lib/safety';
import { useSheetDrag } from '../lib/useSheetDrag';
import { SheetHandle } from './SheetHandle';
import { toast } from './ui';
import '../styles/challenges.css';

/** Report a person (or a challenge they made) to Cor925. */
export function ReportSheet({
  userId,
  name,
  challengeId,
  onClose,
}: {
  userId: string;
  name: string;
  challengeId?: string;
  onClose: () => void;
}) {
  const drag = useSheetDrag(onClose);
  const [reason, setReason] = useState<string>('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function send() {
    setBusy(true);
    try {
      await post('/api/reports', { userId, challengeId, reason, details });
      toast('Thanks. We review every report.');
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not send the report');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={drag.overlayRef}
      className="qr-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={challengeId ? 'Report challenge' : `Report ${name}`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={drag.sheetRef}
        className="card stack qr-sheet"
        style={{ gap: 12, textAlign: 'left' }}
      >
        <SheetHandle drag={drag} />
        <b style={{ fontSize: 18 }}>{challengeId ? 'Report this challenge' : `Report ${name}`}</b>
        <div className="stack" role="radiogroup" aria-label="Reason" style={{ gap: 6 }}>
          {REPORT_REASONS.map((r) => (
            <label key={r.key} className="row" style={{ gap: 10, alignItems: 'center' }}>
              <input
                type="radio"
                name="reason"
                value={r.key}
                checked={reason === r.key}
                onChange={() => setReason(r.key)}
              />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
        <label className="input">
          <textarea
            placeholder="Anything else we should know (optional)"
            aria-label="Details"
            maxLength={1000}
            rows={3}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </label>
        <small className="muted">
          {name} won't be told who reported them. To stop them contacting you, block them too.
        </small>
        <div className="row">
          <button className="btn danger" disabled={!reason || busy} onClick={send}>
            Send report
          </button>
          <button className="btn secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
