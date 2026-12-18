import { Wifi, WifiOff } from 'lucide-react';

export interface OfflineModeToggleProps {
  isBrowserOnline: boolean;
  isManualOffline: boolean;
  pendingWriteCount?: number;
  isSyncing?: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

export function OfflineModeToggle({
  isBrowserOnline,
  isManualOffline,
  pendingWriteCount = 0,
  isSyncing = false,
  disabled = false,
  onToggle,
}: OfflineModeToggleProps) {
  const isOffline = !isBrowserOnline || isManualOffline;
  const isNoSignalAuto = !isBrowserOnline && !isManualOffline;

  const label = isOffline ? 'Offline' : 'Online';
  const countSuffix = pendingWriteCount > 0 ? ` (${pendingWriteCount})` : '';

  const ariaLabel = isManualOffline
    ? 'Offline mode active. Switch to Online mode'
    : isNoSignalAuto
      ? 'No internet connection. Edits are saved on this device'
      : 'Online mode active. Switch to Offline mode';

  const title = isManualOffline
    ? isBrowserOnline
      ? 'Offline mode is on. Click to go back online and sync.'
      : 'Offline mode is on (no internet). Click to return to automatic online sync when connected.'
    : isNoSignalAuto
      ? 'No internet connection. Edits save locally and will sync automatically when reconnected.'
      : isSyncing
        ? 'Syncing offline changes...'
        : 'Online. Click to switch to Offline mode for uninterrupted editing.';

  const colorClasses = isOffline
    ? 'text-amber-800 bg-amber-50 border-amber-300 hover:bg-amber-100 hover:text-amber-950'
    : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-100 hover:text-slate-900';

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled || isNoSignalAuto}
      aria-pressed={isManualOffline}
      aria-label={ariaLabel}
      title={title}
      data-testid="offline-mode-toggle"
      className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 px-2 md:px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default disabled:opacity-80 ${colorClasses}`}
    >
      {isOffline ? (
        <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
      ) : (
        <Wifi className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
      )}
      <span className="hidden xl:inline">
        {label}
        {countSuffix}
      </span>
      {pendingWriteCount > 0 && (
        <span className="xl:hidden text-[11px] font-semibold tabular-nums" aria-hidden="true">
          {pendingWriteCount}
        </span>
      )}
    </button>
  );
}
