export type SyncCursorStatus = 'NEVER_SYNCED' | 'SUCCESS' | 'ERROR' | 'OFFLINE';

export interface SyncStatusResponseDto {
  branchId: string | null;
  syncEnabled: boolean;
  configured: boolean;
  lastPulledVersion: number;
  lastSyncAt: string | null;
  lastSyncStatus: SyncCursorStatus;
  lastError: string | null;
  pendingOutboxCount: number;
  quarantinedCount: number;
  failedPermanentCount: number;
}

export type SyncDisplayState =
  | 'SYNCED'
  | 'OFFLINE'
  | 'ERROR'
  | 'NEVER_SYNCED'
  | 'UNCONFIGURED'
  | 'DISABLED'
  | 'UNAVAILABLE'
  | 'LOADING';

export type SyncTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export interface SyncStatusPresentation {
  state: SyncDisplayState;
  label: string;
  icon: string;
  tone: SyncTone;
  badgeClass: string;
  description: string;
}
