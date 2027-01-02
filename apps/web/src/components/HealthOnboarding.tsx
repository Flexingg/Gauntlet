import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import {
  healthAllowed,
  healthAvailable,
  openHealthSettings,
  requestHealthAccess,
  syncHealthConnect,
} from '../lib/health';
import { publishScores } from '../lib/local/scores';
import { HEALTH_APP, isIos, isNative } from '../lib/platform';
import { updateSettings } from '../lib/session';
import { storage } from '../lib/storage';
import { invalidateSyncedData } from '../lib/syncedData';
import { Icon } from './Icon';
import { ErrorBox, toast } from './ui';
import '../styles/badges.css';

const ONBOARDING_KEY = 'gauntlet.onboarding.health.v1';

function isDismissed(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === 'done';
  } catch {
    return false;
  }
}

function markDismissed() {
  try {
    localStorage.setItem(ONBOARDING_KEY, 'done');
  } catch {
    /* storage blocked */
  }
}

/**
 * First-run native onboarding prompt to grant Health Connect (Android) or Apple Health (iOS)
 * permissions when an account has not yet granted them. Skipped in demo mode and on the web.
 */
export function HealthOnboarding() {
  const { user, setUser, mode } = useAuth();
  const qc = useQueryClient();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!isNative || !user || user.demo || mode === 'demo' || isDismissed()) return;
    let cancelled = false;
    (async () => {
      const avail = await healthAvailable().catch(() => ({ available: false }));
      if (cancelled || !avail.available) return;
      if (!user.settings.healthConnectSync) {
        setShow(true);
        return;
      }
      // On Android, check whether any Health Connect read permission is actually granted.
      // On iOS, Apple Health hides read-grant status, so show onboarding if this device has never synced.
      if (!isIos) {
        const allowed = await healthAllowed().catch(() => null);
        if (!cancelled && allowed && allowed.length === 0) setShow(true);
      } else {
        const lastSync = await storage.get('gauntlet.hc.lastSync').catch(() => null);
        if (!cancelled && !lastSync) setShow(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, mode]);

  if (!show) return null;

  async function allow() {
    setBusy(true);
    setError(null);
    try {
      const ok = await requestHealthAccess();
      if (!ok) {
        setError(new Error(`${HEALTH_APP} access wasn't granted. Allow at least Steps to sync.`));
        return;
      }
      setUser(await updateSettings({ healthConnectSync: true }));
      const count = await syncHealthConnect({ days: 14 }).catch(() => 0);
      await publishScores().catch(() => undefined);
      await invalidateSyncedData(qc);
      markDismissed();
      setShow(false);
      toast(count ? `Synced ${count} records from ${HEALTH_APP}` : `Connected to ${HEALTH_APP}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function skip() {
    markDismissed();
    setShow(false);
  }

  return (
    <div className="bd-overlay" role="dialog" aria-modal="true" aria-labelledby="hc-onboard-title">
      <div className="bd-sheet stack" style={{ gap: 14 }}>
        <div className="bd-sheet-top">
          <div
            className="av lead"
            style={{ width: 56, height: 56, borderRadius: 16, marginBottom: 4 }}
          >
            <Icon name="pulse" size={28} />
          </div>
          <h2 id="hc-onboard-title">Connect {HEALTH_APP}</h2>
          <p>
            Grant read-only access to {HEALTH_APP} so your daily rings, trends, and friend
            challenges update automatically.
          </p>
        </div>

        <div className="list">
          <div className="item" style={{ minHeight: 50 }}>
            <Icon name="today" size={18} />
            <div className="grow">
              <div className="t">Automatic daily rings &amp; trends</div>
              <small>Steps, distance, active calories, workouts, sleep, and more</small>
            </div>
          </div>
          <div className="item" style={{ minHeight: 50 }}>
            <Icon name="trophy" size={18} />
            <div className="grow">
              <div className="t">Works with any watch or app</div>
              <small>Apple Watch, Garmin, Fitbit, Samsung, Oura, Strava &amp; others</small>
            </div>
          </div>
          <div className="item" style={{ minHeight: 50 }}>
            <Icon name="settings" size={18} />
            <div className="grow">
              <div className="t">Private on your device</div>
              <small>Raw health records stay on your phone; only challenge scores are shared</small>
            </div>
          </div>
        </div>

        <ErrorBox error={error} />

        <div className="stack" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={allow}>
            {busy ? 'Connecting…' : `Allow ${HEALTH_APP}`}
          </button>
          {!isIos && error != null && (
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => openHealthSettings()}
            >
              Open Health Connect settings
            </button>
          )}
          <button type="button" className="btn ghost" disabled={busy} onClick={skip}>
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
