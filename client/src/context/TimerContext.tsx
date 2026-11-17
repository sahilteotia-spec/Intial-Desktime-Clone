import React, { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import toast from 'react-hot-toast';

export interface ProjectTask {
  id: string;
  name: string;
}

interface TimerContextType {
  isClockedIn: boolean;
  isIdle: boolean;
  isOnBreak: boolean;
  breakSecondsLeft: number;
  currentProject: ProjectTask | null;
  currentTask: ProjectTask | null;
  workSeconds: number;
  coreSeconds: number;
  passiveSeconds: number;
  idleSeconds: number;
  totalSeconds: number;
  clockIn: () => Promise<void>;
  clockOut: () => Promise<void>;
  startBreak: () => Promise<void>;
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

  // Core States
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const [isOnBreak, setIsOnBreak] = useState(false);
  const [breakSecondsLeft, setBreakSecondsLeft] = useState(0);
  const [currentProject, setCurrentProject] = useState<ProjectTask | null>(null);
  const [currentTask, setCurrentTask] = useState<ProjectTask | null>(null);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);

  // Time Counters (in seconds)
  const [workSeconds, setWorkSeconds] = useState(0);
  const [coreSeconds, setCoreSeconds] = useState(0);
  const [passiveSeconds, setPassiveSeconds] = useState(0);
  const [idleSeconds, setIdleSeconds] = useState(0);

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

  // Restore active break if within 30-minute break window
  useEffect(() => {
    try {
      const breakUntil = localStorage.getItem('desktime_break_until');
      if (breakUntil) {
        const remaining = Math.floor((Number(breakUntil) - Date.now()) / 1000);
        if (remaining > 0) {
          setIsOnBreak(true);
          setBreakSecondsLeft(remaining);
        } else {
          localStorage.removeItem('desktime_break_until');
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

  // Synchronize session details with native Electron agent if running inside Electron wrapper
  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      const electronAPI = (window as any).electronAPI;

      // If user is ADMIN, supervisor mode: don't track attendance or screens
      if (user?.role === 'ADMIN') {
        electronAPI.syncSession(accessToken, false, 'ADMIN', false, false);
        return;
      }

      electronAPI.syncSession(accessToken, isClockedIn, user?.role || 'EMPLOYEE', false, isOnBreak);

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
          if (user?.role === 'ADMIN' || isClockedIn || isClockingInRef.current || isOnBreak) return;
          try {
            await clockIn();
          } catch (e) {
            setIsClockedIn(true);
          }
        });
      }
      if (electronAPI.onAutoClockOut) {
        electronAPI.onAutoClockOut(() => {
          setIsClockedIn(false);
          toast('⏸️ Attendance paused (Lock screen / Sleep)', { id: 'timer-status-toast', icon: '🌙' });
        });
      }

      // Listen for tray click actions: Take Short Break & End Break Early
      if (electronAPI.onStartBreak) {
        electronAPI.onStartBreak(() => {
          console.log('☕ [TimerContext] Start break triggered from system tray.');
          startBreak();
        });
      }
      if (electronAPI.onEndBreak) {
        electronAPI.onEndBreak(() => {
          console.log('☕ [TimerContext] End break triggered from system tray.');
          endBreak();
        });
      }
    }
  }, [accessToken, isClockedIn, isOnBreak, user]);

  // Sync state with local storage or DB status on mount (Employees only)
  useEffect(() => {
    if (!user) {
      console.log("⏱️ Restore effect skipped - user is null");
      return;
    }

    if (user.role === 'ADMIN') {
      console.log("⏱️ Admin detected. Personal timer disabled.");
      setIsClockedIn(false);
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

          // In desktop app on weekdays, auto-attendance resumes immediately at 0ms
          const restoredClockIn = isDesktopApp
            ? (!isWeekend && !wasManuallyPaused)
            : (parsed.isClockedIn && isQuickRefresh);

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
          setIsClockedIn(false);
        }
      } catch (e) {
        console.error('Failed to restore timer state from local storage', e);
      }
    }

    // Synchronous day boundary check: instantly zero out counters if date changed without waiting for server response
    const checkDayBoundary = () => {
      const todayDate = new Date().toDateString();
      if (activeTrackingDateRef.current !== todayDate) {
        console.log(`⏱️ Day rollover detected (${activeTrackingDateRef.current} -> ${todayDate}). Instant 0ms counter reset.`);
        activeTrackingDateRef.current = todayDate;
        setWorkSeconds(0);
        setCoreSeconds(0);
        setPassiveSeconds(0);
        setIdleSeconds(0);
        setIsClockedIn(false);
        setIsOnBreak(false);
        setBreakSecondsLeft(0);
        localStorage.removeItem('desktime_break_until');
      }
    };

    // Synchronize with server DB status to guarantee today's work hours match actual calendar day
    const fetchServerStatus = async () => {
      checkDayBoundary();
      try {
        const res = await fetchWithAuth('/api/time/status');
        if (res.ok) {
          const data = await res.json();
          setIsClockedIn(data.isClockedIn);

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
    };

    fetchServerStatus();

    // Re-synchronize with server database every 30 seconds and when user switches back to window
    const syncInterval = setInterval(() => {
      checkDayBoundary();
      fetchServerStatus();
    }, 30000);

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
  useEffect(() => {
    if (!user) return;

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

            // On weekdays (Monday to Friday), auto-start attendance continuously (Core shift by day, Passive by night)
            const now = new Date();
            const day = now.getDay();
            const isWeekend = day === 0 || day === 6;

            if (user?.role !== 'ADMIN' && !isClockedIn && !wasManuallyPausedToday && !isWeekend) {
              console.log('⚡ [TimerContext] Weekday active, auto-starting attendance...');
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

  // Clock In
  const clockIn = async () => {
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
      (window as any).electronAPI.syncSession(accessToken, true, user?.role || 'EMPLOYEE', true);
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
      (window as any).electronAPI.syncSession(accessToken, false, user?.role || 'EMPLOYEE', true);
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

  // Start 30-Minute Private Break
  const startBreak = async () => {
    if (isClockedIn) {
      setIsClockedIn(false);
      try {
        await fetchWithAuth('/api/time/clock-out', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'Private 30-Minute Break' }),
        });
      } catch (e) {}
    }

    const breakDurationMs = 30 * 60 * 1000;
    const breakUntil = Date.now() + breakDurationMs;
    localStorage.setItem('desktime_break_until', breakUntil.toString());
    setIsOnBreak(true);
    setBreakSecondsLeft(1800);

    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      const electronAPI = (window as any).electronAPI;
      electronAPI.syncBreak?.(true);
      electronAPI.syncSession?.(accessToken, false, user?.role || 'EMPLOYEE', true, true);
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

    toast('☕ 30-Minute Break started. Screenshots & window tracking are 100% stopped for your privacy.', {
      id: 'timer-break-toast',
      icon: '☕',
      duration: 4000,
    });
  };

  // End Private Break Early or on Expiry
  const endBreak = async () => {
    localStorage.removeItem('desktime_break_until');
    setIsOnBreak(false);
    setBreakSecondsLeft(0);

    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      const electronAPI = (window as any).electronAPI;
      electronAPI.syncBreak?.(false);
      electronAPI.syncSession?.(accessToken, true, user?.role || 'EMPLOYEE', true, false);
      electronAPI.showNotification?.('☕ Steady Rabbit', 'Your 30-minute private break has ended. Work tracking has automatically resumed!');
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

  // Listen for user activity
  useEffect(() => {
    if (!isClockedIn) return;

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
  }, [isClockedIn, currentProject, currentTask]);

  // Main Tracking Interval (1 second ticks)
  useEffect(() => {
    if (!isClockedIn || user?.role === 'ADMIN' || isOnBreak) return;

    const timer = setInterval(() => {
      console.log(`⏱️ Tick: workSeconds=${workSeconds}, idleSeconds=${idleSeconds}, isIdle=${isIdleRef.current}`);
      const timeSinceLastInput = (Date.now() - lastInputTime.current) / 1000;

      if (timeSinceLastInput >= idleThreshold && !isIdleRef.current) {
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
      } else {
        setWorkSeconds((prev) => prev + 1);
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

      if (socket && socket.connected) {
        socket.emit('heartbeat', {
          userId: user?.id,
          status: isIdleRef.current ? 'IDLE' : 'TRACKING',
          currentProject,
          currentTask,
          currentEntryId: activeEntryId,
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [isClockedIn, isOnBreak, currentProject, currentTask, activeEntryId, idleThreshold, trackingInterval, socket, user]);

  // Continuous Desktop Presence Heartbeat (every 15s) so the admin knows the desktop app is active, even when paused or on break
  useEffect(() => {
    if (!user || user.role === 'ADMIN' || !socket) return;

    const emitPresence = () => {
      if (socket.connected) {
        socket.emit('heartbeat', {
          userId: user.id,
          status: isOnBreak ? 'BREAK' : (isClockedIn ? (isIdle ? 'IDLE' : 'TRACKING') : 'IDLE'),
          breakActive: isOnBreak,
          currentProject,
          currentTask,
          currentEntryId: activeEntryId,
        });
      }
    };

    emitPresence();
    const interval = setInterval(emitPresence, 15000);
    return () => clearInterval(interval);
  }, [user, socket, isClockedIn, isIdle, isOnBreak, currentProject, currentTask, activeEntryId]);

  return (
    <TimerContext.Provider
      value={{
        isClockedIn,
        isIdle,
        isOnBreak,
        breakSecondsLeft,
        currentProject,
        currentTask,
        workSeconds,
        coreSeconds,
        passiveSeconds,
        idleSeconds,
        totalSeconds: workSeconds + idleSeconds,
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
