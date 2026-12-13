/** Blocking and reporting: what the screens share with lib/local/safety.ts (the routes). */
import { useQuery } from '@tanstack/react-query';
import { get } from './api';

export interface BlockedPerson {
  id: string;
  displayName: string;
}

export const REPORT_REASONS = [
  { key: 'harassment', label: 'Harassment or bullying' },
  { key: 'inappropriate', label: 'Offensive or inappropriate name or text' },
  { key: 'spam', label: 'Spam or scam' },
  { key: 'impersonation', label: 'Pretending to be someone else' },
  { key: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['key'];

export const blockedKey = ['blocks'] as const;
export const useBlocked = (enabled = true) =>
  useQuery({ queryKey: blockedKey, queryFn: () => get<BlockedPerson[]>('/api/blocks'), enabled });
