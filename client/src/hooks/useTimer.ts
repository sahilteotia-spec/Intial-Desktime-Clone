import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import toast from 'react-hot-toast';

export interface ProjectTask {
  id: string;
  name: string;
}

export const useTimer = () => {
  const { user, fetchWithAuth } = useAuth();
  const { socket } = useSocket();

  // Core States
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const [currentProject, setCurrentProject] = useState<ProjectTask | null>(null);
  const [currentTask, setCurrentTask] = useState<ProjectTask | null>(null);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);

  // Time Counters (in seconds)
  const [workSeconds, setWorkSeconds] = useState(0);
  const [idleSeconds, setIdleSeconds] = useState(0);

  // Configuration thresholds (loaded from settings in due course)
  const [idleThreshold, setIdleThreshold] = useState(300); // 5 minutes default
  const [trackingInterval, setTrackingInterval] = useState(10); // 10s default

  // Refs for tracking activity
  const lastInputTime = useRef<number>(Date.now());
  const tickCounter = useRef<number>(0);
  const isIdleRef = useRef<boolean>(false);

  // Sync state with local storage to persist across page refreshes
  useEffect(() => {
    if (!user) return;

    const savedState = localStorage.getItem(`desktime_timer_${user.id}`);
    if (savedState) {
      try {
        const parsed = JSON.parse(savedState);
        // Compare dates. Only restore if state is from today
        const savedDate = new Date(parsed.savedAt).toDateString();
        const todayDate = new Date().toDateString();

        if (savedDate === todayDate) {
          setIsClockedIn(parsed.isClockedIn);
          setWorkSeconds(parsed.workSeconds);
          setIdleSeconds(parsed.idleSeconds);
          setCurrentProject(parsed.currentProject);
          setCurrentTask(parsed.currentTask);
          setActiveEntryId(parsed.activeEntryId);
        }
      } catch (e) {
        console.error('Failed to restore timer state', e);
      }
    }
  }, [user]);

  // Save state regularly
  useEffect(() => {
    if (!user || !isClockedIn) return;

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
          }
        }
      } catch (err) {
        console.warn('Failed to load tracking settings, using defaults.');
      }
    };

    loadSettings();
  }, [user]);

  // Clock In
  const clockIn = async () => {
    try {
      const res = await fetchWithAuth('/api/time/clock-in', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Clock in failed');

      setIsClockedIn(true);
      setWorkSeconds(0);
      setIdleSeconds(0);
      setIsIdle(false);
      isIdleRef.current = false;
      
      if (data.activeEntry) {
        setActiveEntryId(data.activeEntry.id);
        if (data.activeEntry.project) {
          setCurrentProject({ id: data.activeEntry.project.id, name: data.activeEntry.project.name });
        }
        if (data.activeEntry.task) {
          setCurrentTask({ id: data.activeEntry.task.id, name: data.activeEntry.task.name });
        }
      }

      lastInputTime.current = Date.now();

      // Trigger socket notification
      if (socket) {
        socket.emit('status_change', user?.id);
      }

      toast.success('Clocked in successfully. Work tracking started!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to clock in');
    }
  };

  // Clock Out
  const clockOut = async () => {
    try {
      const res = await fetchWithAuth('/api/time/clock-out', { method: 'POST' });
      if (!res.ok) throw new Error('Clock out failed');

      setIsClockedIn(false);
      setCurrentProject(null);
      setCurrentTask(null);
      setActiveEntryId(null);
      
      if (user) {
        localStorage.removeItem(`desktime_timer_${user.id}`);
      }

      if (socket) {
        socket.emit('status_change', user?.id);
      }

      toast.success('Clocked out successfully. Tracking paused.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to clock out');
    }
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
      
      // Update local naming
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
        // Recover from idle
        setIsIdle(false);
        isIdleRef.current = false;
        
        // Notify backend that user is back online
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
    if (!isClockedIn) return;

    const timer = setInterval(() => {
      const timeSinceLastInput = (Date.now() - lastInputTime.current) / 1000;

      // Check for Idle state transition
      if (timeSinceLastInput >= idleThreshold && !isIdleRef.current) {
        setIsIdle(true);
        isIdleRef.current = true;
        toast('You went idle due to inactivity', { icon: '⏳' });

        // Post idle update to backend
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

      // Add time counters
      if (isIdleRef.current) {
        setIdleSeconds((prev) => prev + 1);
      } else {
        setWorkSeconds((prev) => prev + 1);
      }

      // Perform regular tracking post-backs to database (every trackingInterval seconds)
      tickCounter.current += 1;
      if (tickCounter.current >= trackingInterval) {
        tickCounter.current = 0;

        // Post heartbeat updates to database
        fetchWithAuth('/api/time/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: currentProject?.id,
            taskId: currentTask?.id,
            isIdle: isIdleRef.current,
            activityLevel: 75, // Default activity level mockup
          }),
        });
      }

      // Send real-time socket heatbeats (every 5 seconds)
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
  }, [isClockedIn, currentProject, currentTask, activeEntryId, idleThreshold, trackingInterval, socket, user]);

  return {
    isClockedIn,
    isIdle,
    currentProject,
    currentTask,
    workSeconds,
    idleSeconds,
    totalSeconds: workSeconds + idleSeconds,
    clockIn,
    clockOut,
    switchProjectTask,
    setActiveEntryId,
    setCurrentProject,
    setCurrentTask,
    setIsClockedIn,
    setWorkSeconds,
    setIdleSeconds,
  };
};
