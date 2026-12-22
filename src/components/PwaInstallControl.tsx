import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  Smartphone,
  Tablet,
  WifiOff,
  X,
} from 'lucide-react';
import { usePwaInstallPrompt } from '../hooks/usePwaInstallPrompt';
import {
  getInstallGuideSections,
  getInstallStatusSummary,
  type InstallPlatform,
} from '../utils/pwaInstall';
import { NfaLogo } from './NfaLogo';

interface PwaInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  canInstall: boolean;
  isInstalled: boolean;
  platform: InstallPlatform;
  isEmbeddedFrame: boolean;
  onPromptInstall: () => Promise<boolean>;
}

const PLATFORM_ICONS: Record<InstallPlatform, typeof Laptop> = {
  desktop: Laptop,
  android: Smartphone,
  ios: Tablet,
};

export function PwaInstallGuideModal({
  isOpen,
  onClose,
  canInstall,
  isInstalled,
  platform,
  isEmbeddedFrame,
  onPromptInstall,
}: PwaInstallGuideModalProps) {
  const sections = getInstallGuideSections();
  const [selectedPlatform, setSelectedPlatform] = useState<InstallPlatform>(platform);
  const [isPrompting, setIsPrompting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedPlatform(platform);
  }, [isOpen, platform]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeSection =
    sections.find((section) => section.id === selectedPlatform) ?? sections[0];

  const handleInstallClick = async () => {
    setIsPrompting(true);
    try {
      const accepted = await onPromptInstall();
      if (accepted) {
        onClose();
      }
    } finally {
      setIsPrompting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-install-modal-title"
        data-testid="pwa-install-modal"
        className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <NfaLogo className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <h2
                id="pwa-install-modal-title"
                className="text-base font-bold text-slate-900 tracking-tight"
              >
                Install NFA Leave Card
              </h2>
              <p className="text-xs text-slate-600">
                Download as a standalone app with offline access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            data-testid="pwa-install-modal-close"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {isInstalled ? (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
              <span>
                NFA Leave Card is already installed on this device and running as a standalone app.
              </span>
            </div>
          ) : canInstall ? (
            <div className="p-4 rounded-lg bg-[#1E3A5F]/[0.05] border border-[#1E3A5F]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-slate-900">
                  Ready for one-click install
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Adds an app icon to this device and launches in its own window.
                </p>
              </div>
              <button
                type="button"
                disabled={isPrompting}
                onClick={() => void handleInstallClick()}
                data-testid="pwa-install-modal-confirm"
                className="shrink-0 min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{isPrompting ? 'Opening...' : 'Install Now'}</span>
              </button>
            </div>
          ) : null}

          {!isInstalled && !canInstall && isEmbeddedFrame && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed"
            >
              <ExternalLink className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <span>
                If your browser does not show the Install option inside this window, open the app URL directly in Chrome, Edge, or Safari first.
              </span>
            </div>
          )}

          <div className="space-y-3">
            <div
              role="tablist"
              aria-label="Choose your device"
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.88fr)_minmax(0,1.25fr)] sm:grid-cols-3 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
            >
              {sections.map((section) => {
                const Icon = PLATFORM_ICONS[section.id];
                const isActive = section.id === selectedPlatform;
                return (
                  <button
                    key={section.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-testid={`pwa-install-tab-${section.id}`}
                    onClick={() => setSelectedPlatform(section.id)}
                    className={`min-h-[38px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-[#1E3A5F] shadow-xs border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{section.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {activeSection.browserHint}
              </p>

              <ol className="space-y-2.5">
                {activeSection.steps.map((step, index) => (
                  <li
                    key={step.title}
                    className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/90"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#1E3A5F] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {index + 1}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-slate-900">{step.title}</p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {step.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="flex items-start gap-2 pt-1 text-[11px] text-slate-600 leading-relaxed">
                <WifiOff className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
                <span>{activeSection.offlineNote}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface PwaInstallActionProps {
  variant?: 'card' | 'subtle' | 'header';
  testId?: string;
}

export function PwaInstallAction({
  variant = 'subtle',
  testId = 'pwa-install-button',
}: PwaInstallActionProps) {
  const { canInstall, isInstalled, platform, isEmbeddedFrame, promptInstall } =
    usePwaInstallPrompt();
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  const handleClick = async () => {
    if (canInstall) {
      await promptInstall();
      return;
    }
    setIsGuideOpen(true);
  };

  if (variant === 'header') {
    if (!canInstall) return null;
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Install app for offline use"
        title="Install app on this device for offline access"
        data-testid={testId}
        className="hidden sm:inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden xl:inline">Install</span>
      </button>
    );
  }

  if (variant === 'card') {
    const summary = getInstallStatusSummary({ isInstalled, canInstall, platform });
    return (
      <>
        <div
          className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          data-testid={`${testId}-section`}
        >
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-slate-900">
              Install on This Device
            </p>
            <p className="text-[11px] text-slate-600 leading-relaxed">{summary}</p>
          </div>
          {isInstalled ? (
            <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Installed</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleClick()}
              data-testid={testId}
              className="shrink-0 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] bg-white border border-[#1E3A5F]/30 rounded-md hover:bg-[#1E3A5F]/[0.06] hover:border-[#1E3A5F]/50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{canInstall ? 'Install App' : 'How to Install'}</span>
            </button>
          )}
        </div>
        <PwaInstallGuideModal
          isOpen={isGuideOpen}
          onClose={() => setIsGuideOpen(false)}
          canInstall={canInstall}
          isInstalled={isInstalled}
          platform={platform}
          isEmbeddedFrame={isEmbeddedFrame}
          onPromptInstall={promptInstall}
        />
      </>
    );
  }

  if (isInstalled) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        data-testid={testId}
        className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#1E3A5F] bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Install App on This Device</span>
      </button>
      <PwaInstallGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        canInstall={canInstall}
        isInstalled={isInstalled}
        platform={platform}
        isEmbeddedFrame={isEmbeddedFrame}
        onPromptInstall={promptInstall}
      />
    </>
  );
}
