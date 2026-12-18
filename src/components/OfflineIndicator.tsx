import { CloudUpload, RefreshCw, WifiOff } from 'lucide-react';
import { useOfflineMode } from '../hooks/useOnlineStatus';

export interface OfflineIndicatorProps {
  isSyncing?: boolean;
  isManualOffline?: boolean;
  isBrowserOnline?: boolean;
  pendingWriteCount?: number;
  onGoOnline?: () => void;
  onSyncNow?: () => void;
}

export function OfflineIndicator({
  isSyncing = false,
  isManualOffline: manualOfflineProp,
  isBrowserOnline: browserOnlineProp,
  pendingWriteCount: pendingProp,
  onGoOnline,
  onSyncNow,
}: OfflineIndicatorProps) {
  const mode = useOfflineMode();
  const isManualOffline = manualOfflineProp ?? mode.isManualOffline;
  const isBrowserOnline = browserOnlineProp ?? mode.isBrowserOnline;
  const pendingWriteCount = pendingProp ?? mode.pendingWriteCount;
  const isOnline = isBrowserOnline && !isManualOffline;

  if (isOnline && !isSyncing && pendingWriteCount <= 0) {
    return null;
  }

  const changeWord = pendingWriteCount === 1 ? 'change' : 'changes';
  const pendingBadge =
    pendingWriteCount > 0 ? (
      <span className="whitespace-nowrap"> ({pendingWriteCount} pending)</span>
    ) : null;

  const handleGoOnline = onGoOnline ?? (() => void mode.setManualOffline(false));

  const toneClasses = isSyncing
    ? 'bg-emerald-700 text-white border-emerald-800'
    : isOnline
      ? 'bg-[#1E3A5F] text-white border-[#162D4A]'
      : 'bg-amber-700 text-white border-amber-800';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-status-banner"
      className={`no-print fixed bottom-[4.5rem] md:bottom-4 left-3 right-3 sm:right-auto sm:left-4 max-w-[calc(100vw-1.5rem)] sm:max-w-2xl z-40 flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg text-xs font-medium shadow-md border ${toneClasses}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isSyncing ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
            <span className="leading-snug">
              Syncing {pendingWriteCount > 0 ? `${pendingWriteCount} offline ${changeWord}` : 'offline changes'}...
            </span>
          </>
        ) : isOnline ? (
          <>
            <CloudUpload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="leading-snug">
              {pendingWriteCount} offline {changeWord} waiting to sync.
            </span>
          </>
        ) : (
          <>
            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="leading-snug">
              {isManualOffline && isBrowserOnline
                ? 'Offline Mode — Edits save on this device until you go online'
                : 'Offline Mode — No internet. Edits save locally and sync when online'}
              {pendingBadge}.
            </span>
          </>
        )}
      </div>

      {!isSyncing && isManualOffline && isBrowserOnline && (
        <button
          type="button"
          onClick={handleGoOnline}
          data-testid="offline-banner-go-online"
          className="shrink-0 px-2.5 py-1 text-[11px] font-semibold bg-white text-amber-900 rounded hover:bg-amber-50 transition-colors cursor-pointer"
        >
          Go Online
        </button>
      )}

      {!isSyncing && isOnline && pendingWriteCount > 0 && onSyncNow && (
        <button
          type="button"
          onClick={onSyncNow}
          data-testid="offline-banner-sync-now"
          className="shrink-0 px-2.5 py-1 text-[11px] font-semibold bg-white text-[#1E3A5F] rounded hover:bg-slate-100 transition-colors cursor-pointer"
        >
          Sync Now
        </button>
      )}
    </div>
  );
}
