import { useCallback, useEffect, useState } from 'react';
import { setAppOfflineMode } from '../utils/firebase';
import {
  getManualOfflineMode,
  getPendingOfflineWriteCount,
  isBrowserOnline as readBrowserOnline,
  subscribeOfflineState,
} from '../utils/offlineMode';

interface OfflineModeSnapshot {
  isBrowserOnline: boolean;
  isManualOffline: boolean;
  pendingWriteCount: number;
}

function readSnapshot(): OfflineModeSnapshot {
  return {
    isBrowserOnline: readBrowserOnline(),
    isManualOffline: getManualOfflineMode(),
    pendingWriteCount: getPendingOfflineWriteCount(),
  };
}

export function useOfflineMode() {
  const [snapshot, setSnapshot] = useState<OfflineModeSnapshot>(readSnapshot);

  useEffect(() => {
    const sync = () => setSnapshot(readSnapshot());
    sync();
    return subscribeOfflineState(sync);
  }, []);

  const setManualOffline = useCallback(async (offline: boolean) => {
    await setAppOfflineMode(offline);
  }, []);

  const toggleManualOffline = useCallback(async () => {
    await setAppOfflineMode(!getManualOfflineMode());
  }, []);

  return {
    isOnline: snapshot.isBrowserOnline && !snapshot.isManualOffline,
    isBrowserOnline: snapshot.isBrowserOnline,
    isManualOffline: snapshot.isManualOffline,
    pendingWriteCount: snapshot.pendingWriteCount,
    setManualOffline,
    toggleManualOffline,
  };
}

export function useOnlineStatus(): boolean {
  return useOfflineMode().isOnline;
}
