import fs from 'fs';
import path from 'path';
import redis from '../config/redis';

export interface AnnouncementBanner {
  id: string;
  title: string;
  message: string;
  actionLabel?: string;
  actionUrl?: string;
  severity: 'warning' | 'info' | 'success' | 'danger';
  targetAudience: 'ALL' | 'OUTDATED_DESKTOP';
  targetVersion?: string;
  sendDesktopNotification: boolean;
  isActive: boolean;
  createdAt: string;
  createdBy?: string;
}

export interface ForceUpdateState {
  id: string;
  targetVersion: string;
  targetUserId: string | null; // null means all outdated workstations
  requestedAt: string;
  requestedBy?: string;
}

const BANNER_REDIS_KEY = 'system:announcement_banner';
const FORCE_UPDATE_REDIS_KEY = 'system:force_desktop_update';
const PERSIST_DIR = path.resolve(process.cwd(), 'uploads');
const BANNER_FILE_PATH = path.join(PERSIST_DIR, 'system_banner.json');
const FORCE_UPDATE_FILE_PATH = path.join(PERSIST_DIR, 'force_update.json');

const DEFAULT_LATEST_VERSION = '1.0.12';
const LATEST_YML_INTERNAL_URL = 'http://client/updates/latest.yml';

let cachedLatestVersion = DEFAULT_LATEST_VERSION;
let cachedLatestFetchedAt = 0;

/**
 * Semver numeric comparison: returns true if installed < target (strictly older)
 */
export function isVersionLessThan(installed?: string | null, target?: string | null): boolean {
  if (!target) return false;
  if (!installed) return true;
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = parse(installed);
  const b = parse(target);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const numA = a[i] || 0;
    const numB = b[i] || 0;
    if (numA < numB) return true;
    if (numA > numB) return false;
  }
  return false;
}

/**
 * Fetch latest published desktop version from nginx /updates/latest.yml with brief caching
 */
export async function getLatestDesktopVersion(): Promise<string> {
  if (Date.now() - cachedLatestFetchedAt < 60 * 1000) {
    return cachedLatestVersion;
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${LATEST_YML_INTERNAL_URL}?t=${Date.now()}`, { signal: controller.signal });
    clearTimeout(timeout);
    if (res.ok) {
      const txt = await res.text();
      const match = txt.match(/version:\s*([0-9.]+)/i);
      if (match && match[1]) {
        cachedLatestVersion = match[1].trim();
        cachedLatestFetchedAt = Date.now();
        return cachedLatestVersion;
      }
    }
  } catch {
    // Fallback quietly when running outside Docker or during client restart
  }
  cachedLatestFetchedAt = Date.now();
  return cachedLatestVersion;
}

function getDefaultInitialBanner(latestVersion: string): AnnouncementBanner {
  return {
    id: `update-prompt-v${latestVersion}`,
    title: `SR TRACK Update Available (v${latestVersion})`,
    message: `Your system is running on an older version of SR TRACK. Click here to update to v${latestVersion} for seamless sleep/wake tracking & background auto-updates.`,
    actionLabel: 'Click Here to Update',
    actionUrl: 'https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe',
    severity: 'warning',
    targetAudience: 'OUTDATED_DESKTOP',
    targetVersion: latestVersion,
    sendDesktopNotification: true,
    isActive: true,
    createdAt: new Date().toISOString(),
    createdBy: 'System Rollout',
  };
}

function readJsonFileSafe<T>(filePath: string): T | null {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    }
  } catch {}
  return null;
}

function writeJsonFileSafe(filePath: string, data: unknown): void {
  try {
    if (!fs.existsSync(PERSIST_DIR)) {
      fs.mkdirSync(PERSIST_DIR, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch {}
}

export class BannerService {
  /**
   * Read the global banner config; seeds the outdated-version prompt once on initial rollout
   * until explicitly modified or cleared by an Admin.
   */
  static async getRawBanner(): Promise<AnnouncementBanner> {
    try {
      const cached = await redis.get(BANNER_REDIS_KEY);
      if (cached) {
        return JSON.parse(cached) as AnnouncementBanner;
      }
    } catch {}

    const fromFile = readJsonFileSafe<AnnouncementBanner>(BANNER_FILE_PATH);
    if (fromFile) {
      redis.set(BANNER_REDIS_KEY, JSON.stringify(fromFile)).catch(() => {});
      return fromFile;
    }

    // First-time initialization: seed active update notification for outdated workstations
    const latestVersion = await getLatestDesktopVersion();
    const initial = getDefaultInitialBanner(latestVersion);
    await BannerService.saveBanner(initial);
    return initial;
  }

  static async saveBanner(banner: AnnouncementBanner): Promise<AnnouncementBanner> {
    writeJsonFileSafe(BANNER_FILE_PATH, banner);
    try {
      await redis.set(BANNER_REDIS_KEY, JSON.stringify(banner));
    } catch {}
    return banner;
  }

  static async clearBanner(clearedBy?: string): Promise<AnnouncementBanner> {
    const current = await BannerService.getRawBanner();
    const disabled: AnnouncementBanner = {
      ...current,
      isActive: false,
      createdBy: clearedBy || current.createdBy,
    };
    return BannerService.saveBanner(disabled);
  }

  /**
   * Determine if this specific user should see the active banner.
   */
  static async getBannerForUser(desktopInstalled: boolean, desktopAppVersion?: string | null): Promise<AnnouncementBanner | null> {
    const banner = await BannerService.getRawBanner();
    if (!banner || !banner.isActive) return null;

    if (banner.targetAudience === 'OUTDATED_DESKTOP') {
      if (!desktopInstalled) return null;
      const targetVer = banner.targetVersion || (await getLatestDesktopVersion());
      if (!isVersionLessThan(desktopAppVersion, targetVer)) {
        return null;
      }
    }

    return banner;
  }

  static async getForceUpdateState(): Promise<ForceUpdateState | null> {
    try {
      const cached = await redis.get(FORCE_UPDATE_REDIS_KEY);
      if (cached) return JSON.parse(cached) as ForceUpdateState;
    } catch {}
    return readJsonFileSafe<ForceUpdateState>(FORCE_UPDATE_FILE_PATH);
  }

  static async setForceUpdateState(state: ForceUpdateState): Promise<ForceUpdateState> {
    writeJsonFileSafe(FORCE_UPDATE_FILE_PATH, state);
    try {
      await redis.set(FORCE_UPDATE_REDIS_KEY, JSON.stringify(state));
    } catch {}
    return state;
  }
}
