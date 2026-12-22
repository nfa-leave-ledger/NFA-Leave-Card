export type InstallPlatform = 'ios' | 'android' | 'desktop';

export type InstallBrowser = 'chrome' | 'edge' | 'safari' | 'firefox' | 'other';

export interface InstallGuideStep {
  title: string;
  description: string;
}

export interface InstallGuideSection {
  id: InstallPlatform;
  label: string;
  browserHint: string;
  steps: InstallGuideStep[];
  offlineNote: string;
}

export function detectInstallPlatform(
  userAgent: string,
  maxTouchPoints = 0,
): InstallPlatform {
  const ua = userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'ios';
  }
  // iPadOS 13+ reports a desktop Macintosh UA with multi-touch support.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) {
    return 'ios';
  }
  if (/Android/i.test(ua)) {
    return 'android';
  }
  return 'desktop';
}

export function detectInstallBrowser(userAgent: string): InstallBrowser {
  const ua = userAgent || '';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox|FxiOS/i.test(ua)) return 'firefox';
  if (/Chrome|CriOS/i.test(ua) && !/Edg\//i.test(ua)) return 'chrome';
  if (/Safari/i.test(ua) && !/Chrome|CriOS|Android/i.test(ua)) return 'safari';
  return 'other';
}

export function getInstallGuideSections(): InstallGuideSection[] {
  return [
    {
      id: 'desktop',
      label: 'Computer',
      browserHint: 'Google Chrome or Microsoft Edge (Windows / Mac)',
      steps: [
        {
          title: 'Open in Chrome or Edge',
          description:
            'Make sure you are viewing NFA Leave Card directly in Chrome or Edge (not inside an embedded preview frame).',
        },
        {
          title: 'Click the Install icon',
          description:
            'Click the Install icon on the right side of the address bar, or open the browser menu (⋮) and choose "Install NFA Leave Card" / "Apps → Install this site as an app".',
        },
        {
          title: 'Confirm & launch from Desktop',
          description:
            'Click Install. The app opens in its own window and adds a shortcut to your Desktop, Start Menu, Taskbar, or Applications folder.',
        },
      ],
      offlineNote:
        'After opening once while online, the installed app launches without an internet connection.',
    },
    {
      id: 'android',
      label: 'Android',
      browserHint: 'Google Chrome or Microsoft Edge',
      steps: [
        {
          title: 'Open the browser menu',
          description:
            'Tap the three-dot menu (⋮) in the top-right corner of Chrome while viewing NFA Leave Card.',
        },
        {
          title: 'Choose "Install app"',
          description:
            'Tap "Install app" (or "Add to Home screen" on older browsers), then confirm by tapping Install.',
        },
        {
          title: 'Open from your Home screen',
          description:
            'The NFA Leave Card icon is added to your app drawer and home screen and runs full-screen like a native app.',
        },
      ],
      offlineNote:
        'Keep the app opened once while connected so leave cards remain cached for offline viewing.',
    },
    {
      id: 'ios',
      label: 'iPhone / iPad',
      browserHint: 'Safari (required for Home Screen install on iOS)',
      steps: [
        {
          title: 'Open in Safari',
          description:
            'Open NFA Leave Card in Safari on your iPhone or iPad.',
        },
        {
          title: 'Tap Share → Add to Home Screen',
          description:
            'Tap the Share icon at the bottom (or top on iPad), scroll down, and tap "Add to Home Screen".',
        },
        {
          title: 'Tap Add',
          description:
            'Keep the name "NFA Leave" and tap Add. Launch it anytime from your Home Screen in its own full-screen window.',
        },
      ],
      offlineNote:
        'iOS opens the Home Screen app without browser bars and keeps cached screens ready offline.',
    },
  ];
}

export function getInstallStatusSummary(params: {
  isInstalled: boolean;
  canInstall: boolean;
  platform: InstallPlatform;
}): string {
  if (params.isInstalled) {
    return 'Installed on this device and running as a standalone app.';
  }
  if (params.canInstall) {
    return 'Ready to download and install directly to this device for one-click launch and offline access.';
  }
  if (params.platform === 'ios') {
    return 'Add NFA Leave Card to your iPhone or iPad Home Screen from Safari for full-screen access.';
  }
  if (params.platform === 'android') {
    return 'Install NFA Leave Card to your Android home screen for full-screen app launch and offline access.';
  }
  return 'Install NFA Leave Card onto your computer to launch it in its own window with offline support.';
}
