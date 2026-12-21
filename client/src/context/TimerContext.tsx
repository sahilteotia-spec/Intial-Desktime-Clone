import React, { createContext, useContext, useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import toast from 'react-hot-toast';
import { isVersionLessThan } from '../utils/version';

export interface ProjectTask {
  id: string;
  name: string;
}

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
  targetUserId: string | null;
  requestedAt: string;
  requestedBy?: string;
}

interface TimerContextType {
  isDesktopApp: boolean;
  isDesktopActive: boolean;
  desktopStatus: string;
  userDesktopVersion: string | null;
  latestDesktopVersion: string | null;
  activeBanner: AnnouncementBanner | null;
  dismissBanner: (bannerId: string) => void;
  triggerSelfUpdate: (targetVersion?: string, fallbackUrl?: string) => void;
  isClockedIn: boolean;
  isIdle: boolean;
  isOnBreak: boolean;
  breakSecondsLeft: number;
  breakDurationMinutes: number;
  currentProject: ProjectTask | null;
  currentTask: ProjectTask | null;
  workSeconds: number;
  coreSeconds: number;
  passiveSeconds: number;
  idleSeconds: number;
  totalSeconds: number;
  arrivalTime: string | null;
  leftTime: string | null;
  productiveSeconds: number;
  unproductiveSeconds: number;
  neutralSeconds: number;
  projectsSeconds: number;
  timeAtWorkSeconds: number;
  effectivenessPct: number;
  productivityPct: number;
  clockIn: () => Promise<void>;
  clockOut: () => Promise<void>;
  startBreak: (durationMinutes?: number) => Promise<void>;
  endBreak: () => Promise<void>;
  switchProjectTask: (projectId: string, taskId: string) => Promise<void>;
  setActiveEntryId: React.Dispatch<React.SetStateAction<string | null>>;
  setCurrentProject: React.Dispatch<React.SetStateAction<ProjectTask | null>>;
  setCurrentTask: React.Dispatch<React.SetStateAction<ProjectTask | null>>;
  setIsClockedIn: React.Dispatch<React.SetStateAction<boolean>>;
  setWorkSeconds: React.Dispatch<React.SetStateAction<number>>;
  setIdleSeconds: React.Dispatch<React.SetStateAction<number>>;
}

const TimerContext = createContext<TimerContextType | undefined>(undefined);

export const TimerProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, accessToken, fetchWithAuth } = useAuth();
  const { socket } = useSocket();

  useEffect(() => {
    console.log("⏱️ TimerProvider MOUNTED");
    return () => console.log("⏱️ TimerProvider UNMOUNTED");
  }, []);

  const isDesktopApp = typeof window !== 'undefined' && !!(window as any).electronAPI;
  const [desktopStatus, setDesktopStatus] = useState<string>('OFFLINE');
  const [isDesktopActive, setIsDesktopActive] = useState<boolean>(false);
  const [userDesktopVersion, setUserDesktopVersion] = useState<string | null>(() => {
    try {
      return (typeof window !== 'undefined' && (window as any).electronAPI?.getAppVersion?.()) || null;
    } catch {
      return null;
    }
  });
  const [latestDesktopVersion, setLatestDesktopVersion] = useState<string | null>(null);
  const [activeBanner, setActiveBanner] = useState<AnnouncementBanner | null>(null);
  const userDesktopVersionRef = useRef<string | null>(userDesktopVersion);
  const latestDesktopVersionRef = useRef<string | null>(null);
  const desktopInstalledRef = useRef<boolean>(isDesktopApp);

  // Core States
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const [isOnBreak, setIsOnBreak] = useState(false);
  const [breakSecondsLeft, setBreakSecondsLeft] = useState(0);
  const [breakDurationMinutes, setBreakDurationMinutes] = useState(30);
  const [currentProject, setCurrentProject] = useState<ProjectTask | null>(null);
  const [currentTask, setCurrentTask] = useState<ProjectTask | null>(null);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);

  // Time Counters (in seconds)
  const [workSeconds, setWorkSeconds] = useState(0);
  const [coreSeconds, setCoreSeconds] = useState(0);
  const [passiveSeconds, setPassiveSeconds] = useState(0);
  const [idleSeconds, setIdleSeconds] = useState(0);
  const [arrivalTime, setArrivalTime] = useState<string | null>(null);
  const [leftTime, setLeftTime] = useState<string | null>(null);
  const [productiveSeconds, setProductiveSeconds] = useState(0);
  const [unproductiveSeconds, setUnproductiveSeconds] = useState(0);
  const [neutralSeconds, setNeutralSeconds] = useState(0);
  const [projectsSeconds, setProjectsSeconds] = useState(0);
  const [timeAtWorkSeconds, setTimeAtWorkSeconds] = useState(0);
  const [effectivenessPct, setEffectivenessPct] = useState(0);
  const [productivityPct, setProductivityPct] = useState(0);

  // Configuration thresholds
  const [idleThreshold, setIdleThreshold] = useState(300); // 5 minutes default
  const [trackingInterval, setTrackingInterval] = useState(10); // 10s default

  // Refs for tracking activity and calendar day
  const lastInputTime = useRef<number>(Date.now());
  const tickCounter = useRef<number>(0);
  const isIdleRef = useRef<boolean>(false);
  const isClockingInRef = useRef<boolean>(false);
  const activeTrackingDateRef = useRef<string>(new Date().toDateString());
  const shiftHoursRef = useRef<{ start: string; end: string }>({ start: '09:00', end: '20:00' });

  // Restore active break if within break window
  useEffect(() => {
    try {
      const breakUntil = localStorage.getItem('desktime_break_until');
      const savedMins = Number(localStorage.getItem('desktime_break_minutes') || '30');
      if (breakUntil) {
        const remaining = Math.floor((Number(breakUntil) - Date.now()) / 1000);
        if (remaining > 0) {
          setIsOnBreak(true);
          setBreakDurationMinutes(savedMins > 0 ? savedMins : 30);
          setBreakSecondsLeft(remaining);
        } else {
          localStorage.removeItem('desktime_break_until');
          localStorage.removeItem('desktime_break_minutes');
        }
      }
    } catch (e) {}
  }, []);

  // Break Countdown ticker
  useEffect(() => {
    if (!isOnBreak) return;
    const interval = setInterval(() => {
      const breakUntilStr = localStorage.getItem('desktime_break_until');
      if (!breakUntilStr) {
        setIsOnBreak(false);
        setBreakSecondsLeft(0);
        return;
      }
      const remaining = Math.max(0, Math.floor((Number(breakUntilStr) - Date.now()) / 1000));
      setBreakSecondsLeft(remaining);
      if (remaining <= 0) {
        endBreak();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isOnBreak]);

  // Synchronous day boundary check: instantly zero out counters if date changed without waiting for server response
  const checkDayBoundary = useCallback(() => {
    const todayDate = new Date().toDateString();
    if (activeTrackingDateRef.current !== todayDate) {
      console.log(`⏱️ Day rollover detected (${activeTrackingDateRef.current} -> ${todayDate}). Instant 0ms counter reset.`);
      activeTrackingDateRef.current = todayDate;
      setWorkSeconds(0);
      setCoreSeconds(0);
      setPassiveSeconds(0);
      setIdleSeconds(0);
      setArrivalTime(null);
      setLeftTime(null);
      setProductiveSeconds(0);
      setUnproductiveSeconds(0);
      setNeutralSeconds(0);
      setProjectsSeconds(0);
      setTimeAtWorkSeconds(0);
      setEffectivenessPct(0);
      setProductivityPct(0);
      const isDesktopApp = typeof window !== 'undefined' && !!(window as any).electronAPI;
      const day = new Date().getDay();
      const isWeekend = day === 0 || day === 6;
      const wasManuallyPaused = localStorage.getItem(`desktime_user_paused_${user?.id}`) === todayDate;
      setIsClockedIn(isDesktopApp && !isWeekend && !wasManuallyPaused);
      setIsOnBreak(false);
      setBreakSecondsLeft(0);
      localStorage.removeItem('desktime_break_until');
    }
  }, [user]);

  const getEffectiveDesktopVersion = useCallback((): string | null => {
    try {
      const ipcVer = (typeof window !== 'undefined' && (window as any).electronAPI?.getAppVersion?.()) || null;
      if (ipcVer) return ipcVer;
    } catch {}
    return userDesktopVersionRef.current;
  }, []);

  const dismissBanner = useCallback((bannerId: string) => {
    try {
      localStorage.setItem(`sr_dismissed_banner_${bannerId}`, 'true');
    } catch {}
    setActiveBanner((prev) => (prev?.id === bannerId ? null : prev));
  }, []);

  const triggerSelfUpdate = useCallback((targetVersion?: string, fallbackUrl?: string) => {
    const electronAPI = typeof window !== 'undefined' ? (window as any).electronAPI : null;
    if (electronAPI?.installUpdate) {
      toast.success(`Downloading & installing SR TRACK v${targetVersion || 'latest'} silently in background...`, {
        duration: 6000,
      });
      electronAPI.installUpdate(targetVersion);
      return;
    }
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isLinuxBrowser = /linux/i.test(ua) && !/android/i.test(ua);
    const isMacBrowser = /macintosh|mac os x/i.test(ua);
    const defaultInstallerName = isMacBrowser
      ? 'SR-TRACK.dmg'
      : isLinuxBrowser
      ? 'SR-TRACK.deb'
      : 'SR-TRACK-Setup.exe';
    const defaultUrl = isMacBrowser
      ? 'https://github.com/sahilteotia-spec/Intial-Desktime-Clone/releases/download/mac-latest/SR-TRACK.dmg'
      : `https://steadyrabbit.duckdns.org/updates/${defaultInstallerName}`;
    const url =
      (isMacBrowser || isLinuxBrowser) && (!fallbackUrl || fallbackUrl.includes('SR-TRACK-Setup.exe'))
        ? defaultUrl
        : (fallbackUrl || defaultUrl);
    const downloadName = url.includes('SR-TRACK.dmg')
      ? 'SR-TRACK.dmg'
      : url.includes('SR-TRACK.deb')
      ? 'SR-TRACK.deb'
      : url.includes('SR-TRACK.AppImage')
      ? 'SR-TRACK.AppImage'
      : 'SR-TRACK-Setup.exe';
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', downloadName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.success(
      downloadName === 'SR-TRACK.dmg'
        ? 'Downloading SR-TRACK.dmg — open the DMG and drag SR TRACK into Applications!'
        : downloadName === 'SR-TRACK.deb'
        ? 'Downloading SR-TRACK.deb — double-click it to install via Ubuntu Software / App Center!'
        : downloadName === 'SR-TRACK.AppImage'
        ? 'Downloading SR-TRACK.AppImage — mark it executable (chmod +x) and run it on Ubuntu!'
        : 'Downloading SR-TRACK-Setup.exe — double-click the downloaded file to finish updating!',
      { duration: 8000 }
    );
  }, []);

  const applyIncomingBanner = useCallback(
    (banner: AnnouncementBanner | null) => {
      if (!banner || !banner.isActive) {
        setActiveBanner(null);
        return;
      }

      if (banner.targetAudience === 'OUTDATED_DESKTOP') {
        if (!isDesktopApp && !desktopInstalledRef.current) {
          setActiveBanner(null);
          return;
        }
        const currentVer = getEffectiveDesktopVersion();
        const targetVer = banner.targetVersion || latestDesktopVersionRef.current;
        if (targetVer && !isVersionLessThan(currentVer, targetVer)) {
          setActiveBanner(null);
          return;
        }
      }

      try {
        if (localStorage.getItem(`sr_dismissed_banner_${banner.id}`) === 'true') {
          setActiveBanner(null);
          return;
        }
      } catch {}

      setActiveBanner(banner);

      if (banner.sendDesktopNotification) {
        try {
          const lastNotifiedId = localStorage.getItem('sr_notified_banner_id');
          if (lastNotifiedId !== banner.id) {
            localStorage.setItem('sr_notified_banner_id', banner.id);
            const electronAPI = typeof window !== 'undefined' ? (window as any).electronAPI : null;
            if (electronAPI?.showNotification) {
              electronAPI.showNotification(banner.title, banner.message);
            }
          }
        } catch {}
      }
    },
    [getEffectiveDesktopVersion, isDesktopApp]
  );

  const processForceUpdateState = useCallback(
    (forceState: ForceUpdateState | null) => {
      if (!forceState || !forceState.id || !isDesktopApp) return;
      if (forceState.targetUserId && forceState.targetUserId !== user?.id) return;

      try {
        if (localStorage.getItem('sr_last_force_update_id') === forceState.id) return;
        localStorage.setItem('sr_last_force_update_id', forceState.id);
      } catch {}

      const currentVer = getEffectiveDesktopVersion();
      if (!isVersionLessThan(currentVer, forceState.targetVersion)) return;

      const electronAPI = typeof window !== 'undefined' ? (window as any).electronAPI : null;
      if (electronAPI?.installUpdate) {
        electronAPI.installUpdate(forceState.targetVersion);
      } else if (electronAPI?.showNotification) {
        electronAPI.showNotification(
          `SR TRACK Update Available (v${forceState.targetVersion})`,
          `Your app is on an older version${currentVer ? ` (v${currentVer})` : ''}. Click here to update to v${forceState.targetVersion}.`
        );
      }
    },
    [getEffectiveDesktopVersion, isDesktopApp, user?.id]
  );

  // Synchronize with server DB status to guarantee today's work hours match actual calendar day
  const fetchServerStatus = useCallback(async () => {
    checkDayBoundary();
    try {
      const res = await fetchWithAuth('/api/time/status');
      if (res.ok) {
        const data = await res.json();
        if (data.desktopStatus) setDesktopStatus(data.desktopStatus);
        if (data.isDesktopActive !== undefined) setIsDesktopActive(data.isDesktopActive);
        if (data.desktopInstalled !== undefined) {
          desktopInstalledRef.current = Boolean(data.desktopInstalled) || isDesktopApp;
        }
        if (data.userDesktopVersion !== undefined) {
          const nativeVer = (() => {
            try {
              return (typeof window !== 'undefined' && (window as any).electronAPI?.getAppVersion?.()) || null;
            } catch {
              return null;
            }
          })();
          const resolvedVer = nativeVer || data.userDesktopVersion || null;
          userDesktopVersionRef.current = resolvedVer;
          setUserDesktopVersion(resolvedVer);
        }
        if (data.latestDesktopVersion) {
          latestDesktopVersionRef.current = data.latestDesktopVersion;
          setLatestDesktopVersion(data.latestDesktopVersion);
        }
        if (data.activeBanner !== undefined) {
          applyIncomingBanner(data.activeBanner);
        }
        if (data.forceUpdateState) {
          processForceUpdateState(data.forceUpdateState);
        }

        // In web browser (!isDesktopApp), isClockedIn strictly mirrors whether the desktop app is active!
        if (!isDesktopApp) {
          setIsClockedIn(Boolean(data.isClockedIn && data.isDesktopActive));
        } else {
          setIsClockedIn(data.isClockedIn);
        }

        if (data.todayWorkSeconds !== undefined && data.todayIdleSeconds !== undefined) {
          setWorkSeconds(data.todayWorkSeconds);
          setIdleSeconds(data.todayIdleSeconds);
        }

        if (data.todayCoreSeconds !== undefined) {
          setCoreSeconds(data.todayCoreSeconds);
        }
        if (data.todayPassiveSeconds !== undefined) {
          setPassiveSeconds(data.todayPassiveSeconds);
        }
        if (data.arrivalTime !== undefined) setArrivalTime(data.arrivalTime);
        if (data.leftTime !== undefined) setLeftTime(data.leftTime);
        if (data.todayProductiveSeconds !== undefined) setProductiveSeconds(data.todayProductiveSeconds);
        if (data.todayUnproductiveSeconds !== undefined) setUnproductiveSeconds(data.todayUnproductiveSeconds);
        if (data.todayNeutralSeconds !== undefined) setNeutralSeconds(data.todayNeutralSeconds);
        if (data.todayProjectsSeconds !== undefined) setProjectsSeconds(data.todayProjectsSeconds);
        if (data.todayTimeAtWorkSeconds !== undefined) setTimeAtWorkSeconds(data.todayTimeAtWorkSeconds);
        if (data.todayEffectivenessPct !== undefined) setEffectivenessPct(data.todayEffectivenessPct);
        if (data.todayProductivityPct !== undefined) setProductivityPct(data.todayProductivityPct);

        if (data.trackingState) {
          if (data.trackingState.project) {
            setCurrentProject({ id: data.trackingState.project.id, name: data.trackingState.project.name });
          }
          if (data.trackingState.task) {
            setCurrentTask({ id: data.trackingState.task.id, name: data.trackingState.task.name });
          }
        }
      }
    } catch (err) {
      console.error("⏱️ Failed to sync timer state with server database", err);
    }
  }, [applyIncomingBanner, checkDayBoundary, fetchWithAuth, isDesktopApp, processForceUpdateState]);

  // Synchronize session details with native Electron agent if running inside Electron wrapper
  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      const electronAPI = (window as any).electronAPI;
      const storedRefreshToken = localStorage.getItem('desktime_refresh_token') || undefined;

      electronAPI.syncSession(accessToken, isClockedIn, user?.role || 'EMPLOYEE', false, isOnBreak, storedRefreshToken, user);

      // Listen for hardware OS-level idle events from Electron (across Antigravity, VS Code, all apps!)
      if (electronAPI.onSystemIdleState) {
        electronAPI.onSystemIdleState((data: { isIdle: boolean; idleSeconds: number }) => {
          if (data.isIdle !== isIdleRef.current) {
            setIsIdle(data.isIdle);
            isIdleRef.current = data.isIdle;
            if (data.isIdle) {
              toast('You went idle due to inactivity', { icon: '⏳' });
              fetchWithAuth('/api/time/track', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  projectId: currentProject?.id,
                  taskId: currentTask?.id,
                  isIdle: true,
                }),
              });
            } else {
              toast('Active status resumed', { icon: '💼' });
              lastInputTime.current = Date.now();
              fetchWithAuth('/api/time/track', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  projectId: currentProject?.id,
                  taskId: currentTask?.id,
                  isIdle: false,
                }),
              });
            }
          }
        });
      }

      if (electronAPI.onAutoClockIn) {
        electronAPI.onAutoClockIn(async () => {
          const day = new Date().getDay();
          if (day === 0 || day === 6) {
            console.log('🛑 [TimerContext] Auto clock-in blocked: Saturday / Sunday weekend.');
            return;
          }
          const wasManuallyPausedToday = localStorage.getItem(`desktime_user_paused_${user?.id}`) === new Date().toDateString();
          if (wasManuallyPausedToday) {
            console.log('⏸️ [TimerContext] Auto clock-in ignored because user manually paused tracking.');
            return;
          }
          if (isOnBreak) return;
          
          setIsClockedIn(true);
          setIsIdle(false);
          isIdleRef.current = false;
          lastInputTime.current = Date.now();
          fetchServerStatus();
        });
      }
      if (electronAPI.onAutoClockOut) {
        electronAPI.onAutoClockOut(() => {
          setIsClockedIn(false);
          toast('⏸️ Attendance paused (Lock screen / Sleep)', { id: 'timer-status-toast', icon: '🌙' });
        });
      }

      // Listen for tray click actions: Take Break (30m/45m/1h) & End Break Early
      if (electronAPI.onStartBreak) {
        electronAPI.onStartBreak((durationMinutes?: unknown) => {
          const validDuration = typeof durationMinutes === 'number' && [30, 45, 60].includes(durationMinutes)
            ? durationMinutes
            : 30;
          console.log(`☕ [TimerContext] Start ${validDuration}m break triggered from system tray.`);
          startBreak(validDuration);
        });
      }
      if (electronAPI.onEndBreak) {
        electronAPI.onEndBreak(() => {
          console.log('☕ [TimerContext] End break triggered from system tray.');
          endBreak();
        });
      }
    }
  }, [accessToken, fetchServerStatus, isClockedIn, isOnBreak, user, currentProject, currentTask]);

  // Sync state with local storage or DB status on mount
  useEffect(() => {
    if (!user) {
      console.log("⏱️ Restore effect skipped - user is null");
      return;
    }

    console.log("⏱️ Restore effect triggered for user:", user.email);
    const savedState = localStorage.getItem(`desktime_timer_${user.id}`);
    if (savedState) {
      try {
        const parsed = JSON.parse(savedState);
        console.log("⏱️ Found saved state in localStorage:", parsed);
        const savedDate = new Date(parsed.savedAt).toDateString();
        const todayDate = new Date().toDateString();

        if (savedDate === todayDate) {
          const timeGap = Math.floor((Date.now() - new Date(parsed.savedAt).getTime()) / 1000);
          const isQuickRefresh = timeGap < 45;
          const isDesktopApp = typeof window !== 'undefined' && !!(window as any).electronAPI;
          const day = new Date().getDay();
          const isWeekend = day === 0 || day === 6;
          const wasManuallyPaused = localStorage.getItem(`desktime_user_paused_${user?.id}`) === todayDate;

          // In desktop app on weekdays, auto-attendance resumes immediately at 0ms.
          // In web browser, start as false until fetchServerStatus checks desktop status.
          const restoredClockIn = isDesktopApp
            ? (!isWeekend && !wasManuallyPaused)
            : false;

          setIsClockedIn(restoredClockIn);
          setWorkSeconds(parsed.workSeconds);
          setIdleSeconds(parsed.idleSeconds);
          setCurrentProject(parsed.currentProject);
          setCurrentTask(parsed.currentTask);
          setActiveEntryId(parsed.activeEntryId);
          console.log("⏱️ Timer state successfully restored from local storage (restoredClockIn =", restoredClockIn, ").");
        } else {
          // Brand new calendar day: synchronous 0ms immediate reset!
          console.log(`⏱️ Previous day state detected (${savedDate} vs ${todayDate}). Initializing counters to 00:00:00.`);
          setWorkSeconds(0);
          setIdleSeconds(0);
          setCoreSeconds(0);
          setPassiveSeconds(0);
          const isDesktopApp = typeof window !== 'undefined' && !!(window as any).electronAPI;
          const day = new Date().getDay();
          const isWeekend = day === 0 || day === 6;
          const wasManuallyPaused = localStorage.getItem(`desktime_user_paused_${user?.id}`) === todayDate;
          setIsClockedIn(isDesktopApp && !isWeekend && !wasManuallyPaused);
        }
      } catch (e) {
        console.error('Failed to restore timer state from local storage', e);
      }
    }

    fetchServerStatus();

    // Re-synchronize with server database every 10 seconds and when user switches back to window
    const syncInterval = setInterval(() => {
      fetchServerStatus();
    }, 10000);

    const handleFocus = () => {
      checkDayBoundary();
      fetchServerStatus();
    };
    window.addEventListener('focus', handleFocus);

    const handleVisibility = () => {
      if (!document.hidden) {
        checkDayBoundary();
        fetchServerStatus();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(syncInterval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user]);

  // Save state regularly (preserve day's hours even when off-duty)
  // Strictly desktop app! Web browser must not overwrite desktop's state
  useEffect(() => {
    if (!user || !isDesktopApp) return;

    const stateToSave = {
      isClockedIn,
      workSeconds,
      idleSeconds,
      currentProject,
      currentTask,
      activeEntryId,
      savedAt: new Date().toISOString(),
    };

    localStorage.setItem(`desktime_timer_${user.id}`, JSON.stringify(stateToSave));

    // Sync live stats with native Windows System Tray tooltip
    if (typeof window !== 'undefined' && (window as any).electronAPI?.updateTrayInfo) {
      (window as any).electronAPI.updateTrayInfo({
        totalSeconds: workSeconds + idleSeconds,
        workSeconds,
        idleSeconds,
        isClockedIn,
        isIdle,
        projectName: currentProject?.name || 'Internal',
        taskName: currentTask?.name || 'General Work',
      });
    }
  }, [user, isClockedIn, workSeconds, idleSeconds, currentProject, currentTask, activeEntryId]);

  // Load configuration from backend settings
  useEffect(() => {
    if (!user) return;

    const loadSettings = async () => {
      try {
        const res = await fetchWithAuth('/api/time/settings/tracking');
        if (res.ok) {
          const data = await res.json();
          if (data.settings) {
            setIdleThreshold(data.settings.idleThreshold);
            setTrackingInterval(data.settings.trackingInterval);

            if (data.settings.workStartHour) shiftHoursRef.current.start = data.settings.workStartHour;
            if (data.settings.workEndHour) shiftHoursRef.current.end = data.settings.workEndHour;

            // Check if employee manually paused today
            const wasManuallyPausedToday = localStorage.getItem(`desktime_user_paused_${user?.id}`) === new Date().toDateString();

            // On weekdays (Monday to Friday), auto-start attendance strictly in the Desktop App
            const now = new Date();
            const day = now.getDay();
            const isWeekend = day === 0 || day === 6;

            if (isDesktopApp && !isClockedIn && !wasManuallyPausedToday && !isWeekend) {
              console.log('⚡ [TimerContext] Weekday active, auto-starting attendance in desktop app...');
              clockIn();
            }
          }
        }
      } catch (err) {
        console.warn('Failed to load tracking settings, using defaults.');
      }
    };

    loadSettings();
  }, [user]);

  const fetchIpLocation = async (): Promise<{ latitude: number; longitude: number }> => {
    try {
      const res = await fetch('https://ipapi.co/json/');
      if (!res.ok) throw new Error('Failed to query IP location service');
      const data = await res.json();
      if (data.latitude && data.longitude) {
        return { latitude: data.latitude, longitude: data.longitude };
      }
      throw new Error('Invalid IP location response data');
    } catch (err: any) {
      throw new Error(err.message || 'IP lookup failed');
    }
  };

  const getCoordinates = (): Promise<{ latitude: number; longitude: number; locationSource: 'GPS_WIFI' | 'ISP_IP' }> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        fetchIpLocation()
          .then((coords) => resolve({ ...coords, locationSource: 'ISP_IP' }))
          .catch(() => resolve({ latitude: 0, longitude: 0, locationSource: 'ISP_IP' }));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          console.log('📍 High-Accuracy Geolocation succeeded (Wi-Fi/GPS):', position.coords.latitude, position.coords.longitude);
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            locationSource: 'GPS_WIFI',
          });
        },
        async (error) => {
          console.warn('High-accuracy Geolocation failed or timed out:', error.message);
          // Attempt IP geolocation fallback
          try {
            console.log('Attempting IP Geolocation fallback...');
            const coords = await fetchIpLocation();
            resolve({
              ...coords,
              locationSource: 'ISP_IP',
            });
          } catch (ipErr: any) {
            console.warn('IP fallback failed:', ipErr);
            resolve({ latitude: 0, longitude: 0, locationSource: 'ISP_IP' });
          }
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  };

  // Clock In (Exclusively in Desktop App)
  const clockIn = async () => {
    if (!isDesktopApp) {
      toast('Attendance and tracking are recorded exclusively by the SR TRACK desktop app.', { icon: 'ℹ️' });
      return;
    }
    if (isClockingInRef.current) return;
    isClockingInRef.current = true;

    // Clear manual pause flag since user explicitly clicked start/resume
    try {
      localStorage.removeItem(`desktime_user_paused_${user?.id}`);
    } catch (e) {}

    // 1. Optimistic UI update immediately (0ms response)
    setIsClockedIn(true);
    setIsIdle(false);
    isIdleRef.current = false;
    lastInputTime.current = Date.now();
    toast.success('⚡ Automatic attendance active for today!', { id: 'timer-status-toast' });

    // Notify Electron that user manually started
    if (typeof window !== 'undefined' && (window as any).electronAPI?.syncSession) {
      const storedRefreshToken = localStorage.getItem('desktime_refresh_token') || undefined;
      (window as any).electronAPI.syncSession(accessToken, true, user?.role || 'EMPLOYEE', true, false, storedRefreshToken);
    }

    try {
      // Quick location lookup (non-blocking fallback)
      let coords: { latitude?: number; longitude?: number; locationSource?: string } = {};
      try {
        coords = await Promise.race([
          getCoordinates(),
          new Promise<any>((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500)),
        ]);
      } catch (locErr) {
        // Fallback gracefully without blocking
      }

      const res = await fetchWithAuth('/api/time/clock-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(coords),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Clock in failed');

      if (data.activeEntry) {
        setActiveEntryId(data.activeEntry.id);
        if (data.activeEntry.project) {
          setCurrentProject({ id: data.activeEntry.project.id, name: data.activeEntry.project.name });
        }
        if (data.activeEntry.task) {
          setCurrentTask({ id: data.activeEntry.task.id, name: data.activeEntry.task.name });
        }
      }

      if (socket) {
        socket.emit('status_change', user?.id);
      }
    } catch (err: any) {
      console.error('Failed to clock in:', err);
      setIsClockedIn(false);
      toast.error(err.message || 'Failed to clock in', { id: 'timer-status-toast' });
    } finally {
      isClockingInRef.current = false;
    }
  };

  // Clock Out
  const clockOut = async () => {
    // 1. Optimistic UI update immediately (0ms response)
    setIsClockedIn(false);
    toast.success('Tracking paused.', { id: 'timer-status-toast' });

    // Mark manual pause for today so background loops won't forcibly unpause
    try {
      const today = new Date().toDateString();
      localStorage.setItem(`desktime_user_paused_${user?.id}`, today);
    } catch (e) {}

    // Notify Electron that user manually paused
    if (typeof window !== 'undefined' && (window as any).electronAPI?.syncSession) {
      const storedRefreshToken = localStorage.getItem('desktime_refresh_token') || undefined;
      (window as any).electronAPI.syncSession(accessToken, false, user?.role || 'EMPLOYEE', true, false, storedRefreshToken);
    }

    try {
      // Background call to server to close active session
      const res = await fetchWithAuth('/api/time/clock-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('Clock out failed');

      if (socket) {
        socket.emit('status_change', user?.id);
      }
    } catch (err: any) {
      console.warn('Clock out notification error:', err);
    }
  };

  // Start Private Break (30m, 45m, or 1h / 60m)
  const startBreak = async (durationMinutes: number = 30) => {
    const mins = [30, 45, 60].includes(durationMinutes) ? durationMinutes : 30;
    const label = mins === 60 ? '1-Hour' : `${mins}-Minute`;

    if (isClockedIn) {
      setIsClockedIn(false);
      try {
        await fetchWithAuth('/api/time/clock-out', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: `Private ${label} Break` }),
        });
      } catch (e) {}
    }

    const breakDurationMs = mins * 60 * 1000;
    const breakUntil = Date.now() + breakDurationMs;
    localStorage.setItem('desktime_break_until', breakUntil.toString());
    localStorage.setItem('desktime_break_minutes', mins.toString());
    setIsOnBreak(true);
    setBreakDurationMinutes(mins);
    setBreakSecondsLeft(mins * 60);

    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      const electronAPI = (window as any).electronAPI;
      const storedRefreshToken = localStorage.getItem('desktime_refresh_token') || undefined;
      electronAPI.syncBreak?.(true, mins);
      electronAPI.syncSession?.(accessToken, false, user?.role || 'EMPLOYEE', true, true, storedRefreshToken);
    }

    if (socket && socket.connected) {
      socket.emit('heartbeat', {
        userId: user?.id,
        status: 'BREAK',
        breakActive: true,
        currentProject,
        currentTask,
        currentEntryId: activeEntryId,
      });
    }

    toast(`☕ ${label} Break started. Screenshots & window tracking are 100% stopped for your privacy.`, {
      id: 'timer-break-toast',
      icon: '☕',
      duration: 4000,
    });
  };

  // End Private Break Early or on Expiry
  const endBreak = async () => {
    const savedMins = Number(localStorage.getItem('desktime_break_minutes') || breakDurationMinutes || 30);
    const label = savedMins === 60 ? '1-hour' : `${savedMins}-minute`;
    localStorage.removeItem('desktime_break_until');
    localStorage.removeItem('desktime_break_minutes');
    setIsOnBreak(false);
    setBreakSecondsLeft(0);

    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      const electronAPI = (window as any).electronAPI;
      const storedRefreshToken = localStorage.getItem('desktime_refresh_token') || undefined;
      electronAPI.syncBreak?.(false);
      electronAPI.syncSession?.(accessToken, true, user?.role || 'EMPLOYEE', true, false, storedRefreshToken);
      electronAPI.showNotification?.('☕ Steady Rabbit', `Your ${label} private break has ended. Work tracking has automatically resumed!`);
    }

    toast.success('☕ Break ended. Resuming attendance tracking!', { id: 'timer-break-toast' });
    try {
      await clockIn();
    } catch (e) {}
  };

  // Switch Project/Task
  const switchProjectTask = async (projectId: string, taskId: string) => {
    try {
      const res = await fetchWithAuth('/api/time/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, taskId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error('Failed to update project');

      setActiveEntryId(data.entry.id);
      
      const projRes = await fetchWithAuth('/api/admin/projects');
      if (projRes.ok) {
        const projData = await projRes.json();
        const project = projData.projects.find((p: any) => p.id === projectId);
        if (project) {
          setCurrentProject({ id: project.id, name: project.name });
          const task = project.tasks.find((t: any) => t.id === taskId);
          if (task) {
            setCurrentTask({ id: task.id, name: task.name });
          }
        }
      }

      toast.success('Project/Task changed.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to change project');
    }
  };

  // Listen for user activity (Desktop App only)
  useEffect(() => {
    if (!isDesktopApp || !isClockedIn) return;

    const handleActivity = () => {
      lastInputTime.current = Date.now();
      if (isIdleRef.current) {
        setIsIdle(false);
        isIdleRef.current = false;
        
        fetchWithAuth('/api/time/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: currentProject?.id,
            taskId: currentTask?.id,
            isIdle: false,
          }),
        }).then(async (res) => {
          if (res.ok) {
            const data = await res.json();
            setActiveEntryId(data.entry.id);
          }
        });

        toast('Active status resumed', { icon: '💼' });
      }
    };

    window.addEventListener('mousemove', handleActivity);
    window.addEventListener('keydown', handleActivity);
    window.addEventListener('click', handleActivity);

    return () => {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('click', handleActivity);
    };
  }, [isDesktopApp, isClockedIn, currentProject, currentTask]);

  // Main Tracking Interval (1 second ticks)
  // Strictly Desktop App! Web browsers are live mirrors / viewers only.
  useEffect(() => {
    if (!isDesktopApp || !isClockedIn || isOnBreak) return;

    const timer = setInterval(() => {
      const isInsideElectron = typeof window !== 'undefined' && !!(window as any).electronAPI;
      const timeSinceLastInput = (Date.now() - lastInputTime.current) / 1000;

      // Only trigger idle from browser DOM inactivity if NOT running inside Electron agent!
      // In Electron, the OS-level powerMonitor handles system-wide hardware idle state across all apps (Antigravity, VS Code, etc.)
      if (!isInsideElectron && timeSinceLastInput >= idleThreshold && !isIdleRef.current) {
        setIsIdle(true);
        isIdleRef.current = true;
        toast('You went idle due to inactivity', { icon: '⏳' });

        fetchWithAuth('/api/time/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: currentProject?.id,
            taskId: currentTask?.id,
            isIdle: true,
          }),
        }).then(async (res) => {
          if (res.ok) {
            const data = await res.json();
            setActiveEntryId(data.entry.id);
          }
        });
      }

      if (isIdleRef.current) {
        setIdleSeconds((prev) => prev + 1);
        setTimeAtWorkSeconds((prev) => prev + 1);
      } else {
        setWorkSeconds((prev) => prev + 1);
        setTimeAtWorkSeconds((prev) => prev + 1);
        if (currentProject?.id) {
          setProjectsSeconds((prev) => prev + 1);
        }
        const now = new Date();
        const currentHours = now.getHours() + now.getMinutes() / 60;
        const [startH, startM] = (shiftHoursRef.current.start || '09:00').split(':').map(Number);
        const [endH, endM] = (shiftHoursRef.current.end || '20:00').split(':').map(Number);
        const workStart = startH + (startM || 0) / 60;
        const workEnd = endH + (endM || 0) / 60;
        const isCore = workStart <= workEnd
          ? (currentHours >= workStart && currentHours < workEnd)
          : (currentHours >= workStart || currentHours < workEnd);

        if (isCore) {
          setCoreSeconds((prev) => prev + 1);
        } else {
          setPassiveSeconds((prev) => prev + 1);
        }
      }

      tickCounter.current += 1;
      if (tickCounter.current >= trackingInterval) {
        tickCounter.current = 0;

        fetchWithAuth('/api/time/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: currentProject?.id,
            taskId: currentTask?.id,
            isIdle: isIdleRef.current,
            activityLevel: 75,
          }),
        });
      }

      if (socket && socket.connected && isDesktopApp) {
        socket.emit('heartbeat', {
          userId: user?.id,
          status: isIdleRef.current ? 'IDLE' : 'TRACKING',
          currentProject,
          currentTask,
          currentEntryId: activeEntryId,
          isDesktopApp: true,
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isDesktopApp, isClockedIn, isOnBreak, currentProject, currentTask, activeEntryId, idleThreshold, trackingInterval, socket, user]);

  // Continuous Desktop Presence Heartbeat (every 15s)
  // Strictly Desktop App! Web browsers never emit desktop presence.
  useEffect(() => {
    if (!user || !socket || !isDesktopApp) return;

    const emitPresence = () => {
      if (socket.connected) {
        socket.emit('heartbeat', {
          userId: user.id,
          status: isOnBreak ? 'BREAK' : (isClockedIn ? (isIdle ? 'IDLE' : 'TRACKING') : 'IDLE'),
          breakActive: isOnBreak,
          currentProject,
          currentTask,
          currentEntryId: activeEntryId,
          isDesktopApp: true,
        });
      }
    };

    emitPresence();
    const interval = setInterval(emitPresence, 15000);
    return () => clearInterval(interval);
  }, [user, socket, isDesktopApp, isClockedIn, isIdle, isOnBreak, currentProject, currentTask, activeEntryId]);

  // Real-time Socket.IO listener for global admin banners and instant Force Update commands
  useEffect(() => {
    if (!socket) return;

    const handleBannerPush = (banner: AnnouncementBanner) => {
      applyIncomingBanner(banner);
    };

    const handleForceUpdatePush = (forceState: ForceUpdateState) => {
      processForceUpdateState(forceState);
    };

    socket.on('announcement_banner', handleBannerPush);
    socket.on('force_desktop_update', handleForceUpdatePush);

    return () => {
      socket.off('announcement_banner', handleBannerPush);
      socket.off('force_desktop_update', handleForceUpdatePush);
    };
  }, [socket, applyIncomingBanner, processForceUpdateState]);

  return (
    <TimerContext.Provider
      value={{
        isDesktopApp,
        isDesktopActive,
        desktopStatus,
        userDesktopVersion,
        latestDesktopVersion,
        activeBanner,
        dismissBanner,
        triggerSelfUpdate,
        isClockedIn,
        isIdle,
        isOnBreak,
        breakSecondsLeft,
        breakDurationMinutes,
        currentProject,
        currentTask,
        workSeconds,
        coreSeconds,
        passiveSeconds,
        idleSeconds,
        totalSeconds: workSeconds + idleSeconds,
        arrivalTime,
        leftTime,
        productiveSeconds,
        unproductiveSeconds,
        neutralSeconds,
        projectsSeconds,
        timeAtWorkSeconds,
        effectivenessPct,
        productivityPct,
        clockIn,
        clockOut,
        startBreak,
        endBreak,
        switchProjectTask,
        setActiveEntryId,
        setCurrentProject,
        setCurrentTask,
        setIsClockedIn,
        setWorkSeconds,
        setIdleSeconds,
      }}
    >
      {children}
    </TimerContext.Provider>
  );
};

export const useTimerContext = () => {
  const context = useContext(TimerContext);
  if (context === undefined) {
    throw new Error('useTimerContext must be used within a TimerProvider');
  }
  return context;
};
