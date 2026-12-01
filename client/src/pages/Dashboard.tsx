import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useTimer } from '../hooks/useTimer';
import {
  Clock,
  Briefcase,
  Activity,
  Users,
  Coffee,
  ExternalLink,
  AlertCircle,
  Radio,
  ShieldCheck,
  UserCheck,
  UserX,
  ShieldAlert,
  AlertTriangle,
  Laptop,
  Search,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Moon,
  BarChart2,
  X,
} from 'lucide-react';
import {
  DesktimeSummaryGrid,
  formatClockLabel,
  formatShortDuration,
  type DesktimeDailySummary,
} from '../components/DesktimeSummaryGrid';

interface Project {
  id: string;
  name: string;
  tasks: { id: string; name: string }[];
}

interface ActiveUser {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role?: string;
  avatarUrl: string | null;
  team?: string | null;
  clockInTime: string | null;
  currentProject: { id: string; name: string } | null;
  currentTask: { id: string; name: string } | null;
  status: 'TRACKING' | 'IDLE' | 'OFFLINE';
  lastHeartbeat: string;
  desktopInstalled?: boolean;
  desktopAppVersion?: string | null;
  compliance?: {
    code: 'ONLINE' | 'IDLE' | 'APP_STOPPED' | 'APP_TERMINATED' | 'APP_CRASHED' | 'ON_BREAK' | 'APP_MISSING' | 'NEVER_INSTALLED' | 'OFF_DUTY' | 'ADMIN_ACTIVE' | 'ADMIN_EXEMPT';
    label: string;
    severity: 'success' | 'warning' | 'danger' | 'neutral';
    detail: string;
  };
  locationFlagged?: boolean;
  clockInLatitude?: number;
  clockInLongitude?: number;
  locationSource?: 'GPS_WIFI' | 'ISP_IP' | string;
  todayMetrics?: DesktimeDailySummary;
}

interface SummaryStats {
  total: number;
  workingNow: number;
  idle: number;
  appStoppedOrMissing: number;
  neverInstalled: number;
  offDuty: number;
  teamMetrics?: {
    activeEmployeesCount: number;
    totalProductiveSeconds: number;
    totalDesktimeSeconds: number;
    totalTimeAtWorkSeconds: number;
    totalProjectsSeconds: number;
    avgEffectivenessPct: number;
    avgProductivityPct: number;
  };
}

interface DashboardProps {
  personalView?: boolean;
}

export const Dashboard: React.FC<DashboardProps> = ({ personalView: propPersonalView }) => {
  const { user, fetchWithAuth } = useAuth();
  const { socket } = useSocket();
  const location = useLocation();
  const personalView = propPersonalView ?? location.pathname.includes('/my-dashboard');

  const {
    isDesktopApp,
    isDesktopActive,
    desktopStatus,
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
    totalSeconds,
    arrivalTime,
    leftTime,
    productiveSeconds,
    unproductiveSeconds,
    neutralSeconds,
    projectsSeconds,
    timeAtWorkSeconds,
    effectivenessPct,
    productivityPct,
    switchProjectTask,
    clockIn,
    clockOut,
    startBreak,
    endBreak,
  } = useTimer();

  // Component local states
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [activeUsersList, setActiveUsersList] = useState<ActiveUser[]>([]);
  const [summaryStats, setSummaryStats] = useState<SummaryStats | null>(null);
  const [filterTab, setFilterTab] = useState<'ALL' | 'ACTIVE' | 'TAMPER' | 'NEVER_INSTALLED' | 'OFF_DUTY'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTeamFilter, setSelectedTeamFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(null);
  const inspectorRef = useRef<HTMLDivElement>(null);

  const selectInspectedEmployee = (empId: string | null) => {
    setInspectedUserId(empId);
    if (empId) {
      setTimeout(() => {
        inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 50);
    }
  };

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedTeamFilter, filterTab, pageSize]);
  
  // Keep dropdown selectors in sync with active project/task from context
  useEffect(() => {
    if (currentProject) {
      setSelectedProjectId(currentProject.id);
    }
    if (currentTask) {
      setSelectedTaskId(currentTask.id);
    }
  }, [currentProject, currentTask]);

  // Fetch complete desktop health & live employee roster
  const fetchOnlineUsers = async () => {
    try {
      const res = await fetchWithAuth('/api/admin/online-users');
      if (res.ok) {
        const data = await res.json();
        setActiveUsersList(data.users || []);
        if (data.summary) {
          setSummaryStats(data.summary);
        }
      }
    } catch (e) {
      console.error('Error fetching online users', e);
    }
  };

  useEffect(() => {
    if (user?.role === 'ADMIN' && !personalView) {
      fetchOnlineUsers();
    }
  }, [user?.role, personalView]);

  // Socket setup for admin live updates
  useEffect(() => {
    if (!socket || user?.role !== 'ADMIN' || personalView) return;

    socket.on('active_users_update', () => {
      fetchOnlineUsers();
    });

    // Request initial list
    socket.emit('join_admin_room');

    return () => {
      socket.off('active_users_update');
    };
  }, [socket, user, personalView]);

  // Handle Project Change selector
  const handleProjectSelect = (projId: string) => {
    setSelectedProjectId(projId);
    const proj = projects.find((p) => p.id === projId);
    if (proj && proj.tasks.length > 0) {
      setSelectedTaskId(proj.tasks[0].id);
    } else {
      setSelectedTaskId('');
    }
  };

  const handleStartTracking = async () => {
    if (selectedProjectId && selectedTaskId) {
      await switchProjectTask(selectedProjectId, selectedTaskId);
    }
  };

  const formatTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const formatLastSeen = (dateString?: string) => {
    if (!dateString) return 'Never';
    const d = new Date(dateString);
    const now = new Date();
    const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (d.toDateString() === now.toDateString()) {
      return `Today at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
    return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  };

  // Projects fetch
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await fetchWithAuth('/api/time/projects');
        if (res.ok) {
          const data = await res.json();
          const loadedProjects = Array.isArray(data?.projects) ? data.projects : [];
          setProjects(loadedProjects);
          if (loadedProjects.length > 0) {
            setSelectedProjectId(loadedProjects[0].id);
            if (Array.isArray(loadedProjects[0].tasks) && loadedProjects[0].tasks.length > 0) {
              setSelectedTaskId(loadedProjects[0].tasks[0].id);
            }
          }
        }
      } catch (err) {
        console.error('Error fetching projects', err);
      }
    };
    fetchProjects();
  }, []);

  // Extract unique teams from active users list
  const availableTeams = Array.from(
    new Set(activeUsersList.map((u) => u.team).filter((t): t is string => Boolean(t)))
  ).sort();

  // Filter and search all users (including ADMIN)
  const filteredUsers = activeUsersList
    .filter((emp) => {
      if (filterTab === 'ACTIVE') {
        return (emp.status === 'TRACKING' || emp.status === 'IDLE') && emp.compliance?.code !== 'OFF_DUTY';
      }
      if (filterTab === 'TAMPER') {
        return (
          emp.compliance?.code === 'APP_STOPPED' ||
          emp.compliance?.code === 'APP_MISSING' ||
          emp.compliance?.code === 'APP_TERMINATED'
        );
      }
      if (filterTab === 'NEVER_INSTALLED') {
        return emp.compliance?.code === 'NEVER_INSTALLED';
      }
      if (filterTab === 'OFF_DUTY') {
        return emp.compliance?.code === 'OFF_DUTY' || emp.status === 'OFFLINE';
      }
      return true;
    })
    .filter((emp) => {
      if (selectedTeamFilter !== 'ALL') {
        return emp.team === selectedTeamFilter;
      }
      return true;
    })
    .filter((emp) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const name = `${emp.firstName} ${emp.lastName}`.toLowerCase();
      const email = emp.email.toLowerCase();
      const team = (emp.team || '').toLowerCase();
      const project = (typeof emp.currentProject === 'object' && emp.currentProject?.name ? emp.currentProject.name : '').toLowerCase();
      const task = (typeof emp.currentTask === 'object' && emp.currentTask?.name ? emp.currentTask.name : '').toLowerCase();
      return (
        name.includes(q) ||
        email.includes(q) ||
        team.includes(q) ||
        project.includes(q) ||
        task.includes(q)
      );
    });

  const totalFiltered = filteredUsers.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedUsers = filteredUsers.slice(startIndex, startIndex + pageSize);

  // Health macro bar metrics
  const totalRoster = summaryStats?.total || activeUsersList.length || 1;
  const activeCount = (summaryStats?.workingNow ?? 0) + (summaryStats?.idle ?? 0);
  const stoppedCount = summaryStats?.appStoppedOrMissing ?? 0;
  const neverInstalledCount = summaryStats?.neverInstalled ?? 0;
  const offDutyCount = summaryStats?.offDuty ?? 0;

  const activePct = Math.round((activeCount / totalRoster) * 100);
  const stoppedPct = Math.round((stoppedCount / totalRoster) * 100);
  const neverInstalledPct = Math.round((neverInstalledCount / totalRoster) * 100);
  const offDutyPct = Math.max(0, 100 - activePct - stoppedPct - neverInstalledPct);

  const liveTodayMetricsOverride: Partial<DesktimeDailySummary> = {
    arrivalTime,
    leftTime,
    productiveSeconds,
    unproductiveSeconds,
    neutralSeconds,
    desktimeSeconds: workSeconds,
    timeAtWorkSeconds: Math.max(timeAtWorkSeconds, totalSeconds),
    projectsSeconds,
    coreSeconds,
    passiveSeconds,
    effectivenessPct,
    productivityPct,
  };

  const inspectedEmployee = inspectedUserId
    ? activeUsersList.find((u) => u.userId === inspectedUserId) || null
    : null;

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header section */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">
            Welcome back, {user?.firstName}!
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            {user?.role === 'ADMIN' && !personalView
              ? 'Company Attendance & Team Overview'
              : 'Here is your personal workday productivity overview for today.'}
          </p>
        </div>
        {user?.role === 'ADMIN' && !personalView ? (
          <div className="flex items-center gap-2 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 px-4 py-2 rounded-2xl text-sm font-semibold shadow-sm">
            <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>Admin Supervisor Mode</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 p-2 rounded-2xl shadow-sm border border-gray-100 dark:border-zinc-800">
            <span className="relative flex h-3 w-3">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                !isDesktopApp && !isDesktopActive
                  ? 'hidden'
                  : isOnBreak
                  ? 'bg-amber-400'
                  : isClockedIn
                  ? (isIdle ? 'bg-amber-400' : 'bg-emerald-400')
                  : 'bg-rose-400'
              }`}></span>
              <span className={`relative inline-flex rounded-full h-3 w-3 ${
                !isDesktopApp && !isDesktopActive
                  ? 'bg-zinc-400'
                  : isOnBreak
                  ? 'bg-amber-500'
                  : isClockedIn
                  ? (isIdle ? 'bg-amber-500' : 'bg-emerald-500')
                  : 'bg-rose-500'
              }`}></span>
            </span>
            <span className="text-sm font-semibold text-gray-700 dark:text-zinc-300">
              {!isDesktopApp && !isDesktopActive
                ? '⚪ Desktop App Offline'
                : isOnBreak
                ? '☕ On Private Break (30m)'
                : isClockedIn
                ? (isIdle ? 'Idle state active' : 'Tracking active')
                : 'Paused / Off-duty'}
            </span>
          </div>
        )}
      </div>

      {/* Admin KPI Overview vs Employee Personal Workday Cards */}
      {user?.role === 'ADMIN' && !personalView ? (
        <div className="space-y-6">
          {/* Admin Live Workday Timer + Team Productivity Strip */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-5 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-800 flex items-center justify-center text-desktime-green">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block">
                    Your Live Timer
                  </span>
                  <span className="text-2xl font-mono font-extrabold text-gray-900 dark:text-white">
                    {formatTime(totalSeconds)}
                  </span>
                </div>
              </div>

              <div className="h-8 w-px bg-gray-100 dark:bg-zinc-800 hidden sm:block" />

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`px-2.5 py-1 rounded-full font-bold flex items-center gap-1.5 ${
                    !isDesktopApp && !isDesktopActive
                      ? 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                      : isOnBreak
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      : isClockedIn
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400'
                      : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      !isDesktopApp && !isDesktopActive
                        ? 'bg-zinc-400'
                        : isOnBreak
                        ? 'bg-amber-500'
                        : isClockedIn
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-gray-400'
                    }`}
                  />
                  {!isDesktopApp && !isDesktopActive
                    ? 'Desktop Offline'
                    : isOnBreak
                    ? 'On 30m Break'
                    : isClockedIn
                    ? isIdle
                      ? 'Idle'
                      : 'Tracking Active'
                    : 'Paused'}
                </span>

                {(isDesktopApp || isDesktopActive) && !isOnBreak && (
                  <>
                    {isClockedIn ? (
                      <button
                        type="button"
                        onClick={() => clockOut()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer transition-all"
                      >
                        <Pause className="w-3.5 h-3.5 fill-current" /> Pause
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => clockIn()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-desktime-green hover:bg-emerald-600 text-white font-bold cursor-pointer transition-all"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Resume
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startBreak()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 font-bold cursor-pointer transition-all"
                    >
                      <Coffee className="w-3.5 h-3.5" /> 30m Break
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Quick Team Aggregate DeskTime Metrics */}
            {summaryStats?.teamMetrics && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-zinc-800/50 border border-gray-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase text-gray-400 block">Team Productive</span>
                  <span className="font-bold text-sm text-desktime-green">
                    {formatShortDuration(summaryStats.teamMetrics.totalProductiveSeconds)}
                  </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-zinc-800/50 border border-gray-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase text-gray-400 block">Team Active</span>
                  <span className="font-bold text-sm text-gray-900 dark:text-white">
                    {formatShortDuration(summaryStats.teamMetrics.totalDesktimeSeconds)}
                  </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-zinc-800/50 border border-gray-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase text-gray-400 block">Team At Work</span>
                  <span className="font-bold text-sm text-gray-900 dark:text-white">
                    {formatShortDuration(summaryStats.teamMetrics.totalTimeAtWorkSeconds)}
                  </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-zinc-800/50 border border-gray-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase text-gray-400 block">Avg Effectiveness</span>
                  <span className="font-bold text-sm text-desktime-green">
                    {summaryStats.teamMetrics.avgEffectivenessPct.toFixed(1)}%
                  </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-zinc-800/50 border border-gray-100 dark:border-zinc-800">
                  <span className="text-[10px] font-bold uppercase text-gray-400 block">Avg Productivity</span>
                  <span className="font-bold text-sm text-desktime-green">
                    {summaryStats.teamMetrics.avgProductivityPct.toFixed(1)}%
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Card 1: Active Working */}
          <div
            onClick={() => setFilterTab('ACTIVE')}
            className={`bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border cursor-pointer transition-all ${
              filterTab === 'ACTIVE' ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-gray-100 dark:border-zinc-800 hover:border-gray-300'
            } flex items-center justify-between`}
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Working Now</p>
              <h3 className="text-3xl font-extrabold text-gray-900 dark:text-white mt-2">
                {summaryStats?.workingNow ?? activeUsersList.filter((u) => u.compliance?.code === 'ONLINE').length}
              </h3>
              <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Active attendance
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <UserCheck className="w-6 h-6" />
            </div>
          </div>

          {/* Card 2: On Break / Idle */}
          <div
            onClick={() => setFilterTab('ACTIVE')}
            className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex items-center justify-between cursor-pointer hover:border-gray-300 transition-all"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">On Break / Idle</p>
              <h3 className="text-3xl font-extrabold text-gray-900 dark:text-white mt-2">
                {summaryStats?.idle ?? activeUsersList.filter((u) => u.compliance?.code === 'IDLE').length}
              </h3>
              <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1 font-semibold">
                <Coffee className="w-3.5 h-3.5" />
                Inactivity detected
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Coffee className="w-6 h-6" />
            </div>
          </div>

          {/* Card 3: App Stopped / Missing Alert */}
          <div
            onClick={() => setFilterTab('TAMPER')}
            className={`bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border cursor-pointer transition-all ${
              (summaryStats?.appStoppedOrMissing || 0) > 0
                ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/20'
                : 'border-gray-100 dark:border-zinc-800'
            } ${filterTab === 'TAMPER' ? 'ring-2 ring-rose-500/40 border-rose-500' : 'hover:border-rose-400'} flex items-center justify-between`}
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-rose-500 dark:text-rose-400">
                App Stopped / Missing
              </p>
              <h3 className="text-3xl font-extrabold text-rose-600 dark:text-rose-400 mt-2">
                {summaryStats?.appStoppedOrMissing ?? activeUsersList.filter((u) => u.compliance?.severity === 'danger').length}
              </h3>
              <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5" />
                Closed during shift / Absent
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-6 h-6" />
            </div>
          </div>

          {/* Card 4: Off-Duty / Shift Done */}
          <div
            onClick={() => setFilterTab('OFF_DUTY')}
            className={`bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border cursor-pointer transition-all ${
              filterTab === 'OFF_DUTY' ? 'border-gray-400 ring-2 ring-gray-400/20' : 'border-gray-100 dark:border-zinc-800 hover:border-gray-300'
            } flex items-center justify-between`}
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Off-duty / Normal</p>
              <h3 className="text-3xl font-extrabold text-gray-900 dark:text-white mt-2">
                {summaryStats?.offDuty ?? activeUsersList.filter((u) => u.compliance?.code === 'OFF_DUTY').length}
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Shift completed / Normal
              </p>
            </div>
              <div className="w-12 h-12 rounded-2xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700 flex items-center justify-center text-gray-500 dark:text-zinc-400">
              <UserX className="w-6 h-6" />
            </div>
          </div>
          </div>

          {/* DeskTime Daily Metrics & Productivity Bar (Inspected Employee or Admin's Own DeskTime) */}
          <div ref={inspectorRef} className="bg-gray-50/70 dark:bg-zinc-900/50 rounded-3xl p-5 border border-gray-200/70 dark:border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-500 dark:text-zinc-400">
                {inspectedEmployee
                  ? `Viewing live metrics breakdown for ${inspectedEmployee.firstName} ${inspectedEmployee.lastName}`
                  : 'Viewing your own daily summary — click any employee row below to inspect their metrics & Productivity bar'}
              </span>
              {inspectedEmployee && (
                <button
                  type="button"
                  onClick={() => setInspectedUserId(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 text-xs font-bold text-gray-600 dark:text-zinc-300 hover:bg-gray-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Back to My Summary
                </button>
              )}
            </div>
            <DesktimeSummaryGrid
              title={
                inspectedEmployee
                  ? `${inspectedEmployee.firstName} ${inspectedEmployee.lastName}'s Daily Overview`
                  : 'My Daily Overview'
              }
              userId={inspectedEmployee ? inspectedEmployee.userId : null}
              liveTodayOverride={inspectedEmployee ? inspectedEmployee.todayMetrics : liveTodayMetricsOverride}
            />
          </div>
        </div>
      ) : (
        /* Employee Workday Cards + Complete My DeskTime Grid */
        <div className="space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Playback Control Card */}
        <div className="lg:col-span-1 bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <span className="text-sm font-bold uppercase tracking-wider text-gray-400">
                Workday Status
              </span>
              {!isDesktopApp && !isDesktopActive ? (
                <span className="text-xs bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 px-3 py-1 rounded-full font-bold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                  Desktop Offline
                </span>
              ) : isClockedIn ? (
                <span className="text-xs bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400 px-3 py-1 rounded-full font-bold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Active
                </span>
              ) : (
                <span className="text-xs bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
                  Paused
                </span>
              )}
            </div>
            
            <div className="text-center py-6 select-none cursor-default">
              <div className="text-5xl font-mono font-extrabold tracking-tight text-gray-900 dark:text-white select-none cursor-default">
                {formatTime(totalSeconds)}
              </div>
              <p className="text-sm font-medium text-gray-500 dark:text-zinc-400 mt-2 flex items-center justify-center gap-1 select-none cursor-default">
                <Clock className="w-4 h-4 text-desktime-green" /> Total tracked today
              </p>
            </div>
          </div>

          <div className="space-y-4 mt-6">
            {isClockedIn && (
              <div className="space-y-3">
                <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase select-none">
                  Current Activity
                </label>
                <div className="flex gap-2 text-sm bg-gray-50 dark:bg-zinc-800/50 p-3 rounded-xl border border-gray-100 dark:border-zinc-800">
                  <Briefcase className="w-5 h-5 text-desktime-green flex-shrink-0" />
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-zinc-200">
                      {currentProject ? currentProject.name : 'Internal'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {currentTask ? currentTask.name : 'General Work'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {isOnBreak ? (
              <div className="bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 text-center space-y-2">
                <div className="flex items-center justify-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs uppercase tracking-wider">
                  <Coffee className="w-4 h-4" />
                  <span>Private 30-Minute Break</span>
                </div>
                <div className="text-3xl font-black font-mono text-amber-900 dark:text-amber-100 tracking-wider">
                  {Math.floor(breakSecondsLeft / 60).toString().padStart(2, '0')}:{(breakSecondsLeft % 60).toString().padStart(2, '0')}
                </div>
                <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">
                  Screenshots & window tracking are 100% stopped for complete personal privacy.
                </p>
                <button
                  onClick={() => endBreak()}
                  className="w-full mt-2 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-all cursor-pointer shadow-sm"
                >
                  End Break Early & Resume Tracking
                </button>
              </div>
            ) : !isDesktopApp && !isDesktopActive ? (
              <div className="flex flex-col gap-2 p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 text-center">
                <p className="text-xs font-bold text-zinc-700 dark:text-zinc-200">
                  ⚪ Desktop App is offline
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Time tracking is recorded exclusively by the <strong>SR TRACK</strong> desktop application. Launch and sign in to the app on your computer to track work automatically.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {isClockedIn ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        onClick={() => clockOut()}
                        className="flex items-center justify-center py-3.5 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white font-bold text-xs gap-2 shadow-lg shadow-amber-500/25 transition-all cursor-pointer"
                      >
                        <Pause className="w-4 h-4 fill-current" />
                        <span>Stop / Pause</span>
                      </button>
                      <button
                        onClick={() => startBreak()}
                        className="flex items-center justify-center py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-xs gap-2 shadow-lg shadow-indigo-600/25 transition-all cursor-pointer"
                      >
                        <Coffee className="w-4 h-4" />
                        <span>☕ Short Break (30m)</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-center text-gray-400 dark:text-zinc-500 select-none">
                      Work tracking active • Take 30m break for total personal privacy
                    </p>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        onClick={() => clockIn()}
                        className="flex items-center justify-center py-3.5 px-4 rounded-2xl bg-desktime-green hover:bg-emerald-600 active:bg-emerald-700 text-white font-bold text-xs gap-2 shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>Resume / Start</span>
                      </button>
                      <button
                        onClick={() => startBreak()}
                        className="flex items-center justify-center py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-xs gap-2 shadow-lg shadow-indigo-600/25 transition-all cursor-pointer"
                      >
                        <Coffee className="w-4 h-4" />
                        <span>☕ Short Break (30m)</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-center text-gray-400 dark:text-zinc-500 select-none">
                      Timer paused • Tracked hours saved. Click to resume or take a 30m break.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Project Selector Card */}
        <div className="lg:col-span-1 bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
              Switch Project & Task
            </h3>
            <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6">
              Track times against specific clients or development objectives.
            </p>
            
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase mb-2">
                  Select Project
                </label>
                <select
                  value={selectedProjectId}
                  onChange={(e) => handleProjectSelect(e.target.value)}
                  className="w-full py-3 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.name}
                    </option>
                  ))}
                  {projects.length === 0 && <option>No active projects</option>}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase mb-2">
                  Select Task
                </label>
                <select
                  value={selectedTaskId}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="w-full py-3 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  {(projects.find((p) => p.id === selectedProjectId)?.tasks || []).map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.name}
                    </option>
                  ))}
                  {(!projects.find((p) => p.id === selectedProjectId)?.tasks || projects.find((p) => p.id === selectedProjectId)?.tasks.length === 0) && (
                    <option value="">No tasks available</option>
                  )}
                </select>
              </div>
            </div>
          </div>

          <button
            onClick={handleStartTracking}
            disabled={projects.length === 0}
            className="w-full py-4 px-6 rounded-2xl bg-gray-900 hover:bg-black dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white font-bold transition-all mt-6 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Apply Activity Switch
          </button>
        </div>

        {/* Today's Attendance & Time Summary Card */}
        <div className="lg:col-span-1 bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                Today's Summary
              </h3>
              <span className="text-xs px-2.5 py-1 rounded-full bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 font-semibold">
                {new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
              </span>
            </div>
            <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6">
              Live breakdown of your active working hours and break durations.
            </p>

            <div className="space-y-3">
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/20">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs uppercase font-bold text-emerald-600 dark:text-emerald-400 tracking-wider block">
                      Total Active Time
                    </span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      Overall productive focus
                    </span>
                  </div>
                </div>
                <span className="text-lg font-extrabold font-mono text-gray-900 dark:text-zinc-100">
                  {formatTime(workSeconds)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-2xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/20 flex flex-col justify-between">
                  <div className="flex items-center gap-2 mb-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span className="text-[11px] uppercase font-bold text-blue-600 dark:text-blue-400 tracking-wider">
                      Core Shift
                    </span>
                  </div>
                  <span className="text-base font-extrabold font-mono text-gray-900 dark:text-zinc-100">
                    {formatTime(coreSeconds)}
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-purple-50/60 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/20 flex flex-col justify-between">
                  <div className="flex items-center gap-2 mb-1.5">
                    <Moon className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <span className="text-[11px] uppercase font-bold text-purple-600 dark:text-purple-400 tracking-wider">
                      Passive / Overtime
                    </span>
                  </div>
                  <span className="text-base font-extrabold font-mono text-gray-900 dark:text-zinc-100">
                    {formatTime(passiveSeconds)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/20">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
                    <Coffee className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs uppercase font-bold text-amber-600 dark:text-amber-400 tracking-wider block">
                      Break / Idle Time
                    </span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      Inactivity & pauses
                    </span>
                  </div>
                </div>
                <span className="text-lg font-extrabold font-mono text-gray-900 dark:text-zinc-100">
                  {formatTime(idleSeconds)}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-gray-100 dark:border-zinc-800 flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-zinc-400">
            <span>Current Project</span>
            <span className="font-bold text-gray-900 dark:text-zinc-200">
              {currentProject ? currentProject.name : 'Internal'}
            </span>
          </div>
        </div>
      </div>

        {/* 10-Card Daily Summary & Productivity Bar for Employee */}
        <DesktimeSummaryGrid title="My Daily Overview" liveTodayOverride={liveTodayMetricsOverride} />
      </div>
      )}

      {/* Admin Monitoring Panel */}
      {user?.role === 'ADMIN' && !personalView && (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 space-y-6">
          {/* Header & Macro Health Bar */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-6 h-6 text-desktime-green" />
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                    Real-time Employees & Desktop App Health
                  </h3>
                </div>
                <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                  Live desktop client telemetry & compliance watchdog for all active employees.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300">
                  {totalRoster} Monitored Employees
                </span>
              </div>
            </div>

            {/* Macro Health Ratio Stacked Bar */}
            <div className="bg-gray-50 dark:bg-zinc-800/40 p-3.5 rounded-2xl border border-gray-100 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs font-semibold mb-2 text-gray-600 dark:text-zinc-300">
                <span>Fleet Compliance Overview</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                  {activePct}% {summaryStats?.workingNow ? 'Active on Shift' : (activeCount > 0 ? 'App Connected (Off-Duty / Away)' : 'Fleet Idle / Off-Duty')}
                </span>
              </div>
              <div className="h-3 w-full bg-gray-200 dark:bg-zinc-700 rounded-full overflow-hidden flex">
                <div
                  style={{ width: `${activePct}%` }}
                  className="bg-emerald-500 transition-all duration-500"
                  title={`Active: ${activeCount} (${activePct}%)`}
                />
                <div
                  style={{ width: `${stoppedPct}%` }}
                  className="bg-red-500 transition-all duration-500"
                  title={`App Stopped: ${stoppedCount} (${stoppedPct}%)`}
                />
                <div
                  style={{ width: `${neverInstalledPct}%` }}
                  className="bg-amber-500 transition-all duration-500"
                  title={`Never Installed: ${neverInstalledCount} (${neverInstalledPct}%)`}
                />
                <div
                  style={{ width: `${offDutyPct}%` }}
                  className="bg-gray-300 dark:bg-zinc-600 transition-all duration-500"
                  title={`Off-Duty: ${offDutyCount} (${offDutyPct}%)`}
                />
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 mt-2.5 text-[11px] font-medium text-gray-500 dark:text-zinc-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  Active: <strong className="text-gray-800 dark:text-zinc-200">{activeCount}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500"></span>
                  Stopped / Missing: <strong className="text-gray-800 dark:text-zinc-200">{stoppedCount}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                  Never Installed: <strong className="text-gray-800 dark:text-zinc-200">{neverInstalledCount}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-gray-400"></span>
                  Off-Duty: <strong className="text-gray-800 dark:text-zinc-200">{offDutyCount}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Quick Triage Banner if Tampered/Stopped Apps detected */}
          {stoppedCount > 0 && filterTab !== 'TAMPER' && (
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-fade-in">
              <div className="flex items-center gap-2.5">
                <span className="flex h-3 w-3 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                </span>
                <div>
                  <span className="text-xs font-bold text-red-900 dark:text-red-300">
                    {stoppedCount} Employee{stoppedCount > 1 ? 's' : ''} Closed Desktop App During Shift
                  </span>
                  <p className="text-[11px] text-red-700 dark:text-red-400">
                    Watchdog detected app exit or missing heartbeat during designated working hours.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setFilterTab('TAMPER')}
                className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Triage {stoppedCount} Flagged
              </button>
            </div>
          )}

          {/* Controls: Search, Team Filter, Status Tabs, Page Size */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pt-2">
            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-gray-100 dark:bg-zinc-800/60 rounded-2xl text-xs font-semibold">
              <button
                onClick={() => setFilterTab('ALL')}
                className={`px-3 py-1.5 rounded-xl transition-all ${
                  filterTab === 'ALL'
                    ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white'
                }`}
              >
                All ({summaryStats?.total ?? activeUsersList.length})
              </button>
              <button
                onClick={() => setFilterTab('ACTIVE')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                  filterTab === 'ACTIVE'
                    ? 'bg-white dark:bg-zinc-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-gray-500 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                Active ({activeCount})
              </button>
              <button
                onClick={() => setFilterTab('TAMPER')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                  filterTab === 'TAMPER'
                    ? 'bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 shadow-sm'
                    : 'text-gray-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
                App Stopped ({stoppedCount})
              </button>
              <button
                onClick={() => setFilterTab('NEVER_INSTALLED')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                  filterTab === 'NEVER_INSTALLED'
                    ? 'bg-white dark:bg-zinc-900 text-amber-600 dark:text-amber-400 shadow-sm'
                    : 'text-gray-500 hover:text-amber-600 dark:text-zinc-400 dark:hover:text-amber-400'
                }`}
              >
                <AlertTriangle className="w-3 h-3 text-amber-500" />
                Never Installed ({neverInstalledCount})
              </button>
              <button
                onClick={() => setFilterTab('OFF_DUTY')}
                className={`px-3 py-1.5 rounded-xl transition-all ${
                  filterTab === 'OFF_DUTY'
                    ? 'bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-300 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white'
                }`}
              >
                Off-Duty ({offDutyCount})
              </button>
            </div>

            {/* Search & Team Filter & Page Size */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Search Box */}
              <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, email, project..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/40 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green transition-all"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200"
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Team Selector */}
              {availableTeams.length > 0 && (
                <div className="relative">
                  <select
                    value={selectedTeamFilter}
                    onChange={(e) => setSelectedTeamFilter(e.target.value)}
                    className="pl-3 pr-7 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/40 text-gray-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-desktime-green transition-all cursor-pointer"
                  >
                    <option value="ALL">All Teams</option>
                    {availableTeams.map((teamName) => (
                      <option key={teamName} value={teamName}>
                        {teamName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Rows Per Page */}
              <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400">
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/40 text-gray-700 dark:text-zinc-200 focus:outline-none cursor-pointer"
                >
                  <option value={10}>10 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>
            </div>
          </div>

          {/* Paginated Employee Table */}
          <div className="overflow-x-auto rounded-2xl border border-gray-100 dark:border-zinc-800">
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50/80 dark:bg-zinc-800/50">
                <tr>
                  <th scope="col" className="px-5 py-3">Employee</th>
                  <th scope="col" className="px-5 py-3">Desktop App Health</th>
                  <th scope="col" className="px-5 py-3">Arrival / Left</th>
                  <th scope="col" className="px-5 py-3">Productive / Active</th>
                  <th scope="col" className="px-5 py-3">Eff. / Prod.</th>
                  <th scope="col" className="px-5 py-3">Current Project / Task</th>
                  <th scope="col" className="px-5 py-3">Last Contact</th>
                  <th scope="col" className="px-5 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {paginatedUsers.map((emp) => {
                  const comp = emp.compliance;
                  const isTampered =
                    comp?.code === 'APP_STOPPED' || comp?.code === 'APP_MISSING';
                  const isNeverInstalled = comp?.code === 'NEVER_INSTALLED';
                  const isActive = emp.status === 'TRACKING';
                  const isSelected = inspectedUserId === emp.userId;
                  const m = emp.todayMetrics;

                  return (
                    <tr
                      key={emp.userId}
                      onClick={() => selectInspectedEmployee(isSelected ? null : emp.userId)}
                      className={`transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-inset ring-emerald-500/40'
                          : isTampered
                          ? 'bg-red-50/40 dark:bg-red-950/10 hover:bg-red-50 dark:hover:bg-red-950/20'
                          : 'hover:bg-gray-50 dark:hover:bg-zinc-800/30'
                      }`}
                    >
                      {/* Employee Details */}
                      <td className="px-5 py-3.5 font-semibold text-gray-900 dark:text-zinc-100">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs uppercase text-white shadow-sm shrink-0 ${
                              isTampered
                                ? 'bg-red-500'
                                : isNeverInstalled
                                ? 'bg-amber-500'
                                : isActive
                                ? 'bg-desktime-green'
                                : 'bg-gray-400'
                            }`}
                          >
                            {emp.firstName?.[0] || 'U'}
                            {emp.lastName?.[0] || ''}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="leading-tight truncate">
                                {emp.firstName} {emp.lastName}
                              </p>
                              {emp.team && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300 shrink-0">
                                  {emp.team}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-normal text-gray-400 leading-tight mt-0.5 truncate">
                              {emp.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Desktop App Health Column */}
                      <td className="px-5 py-3.5">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {/* Compliance Badge */}
                            {comp?.severity === 'danger' && (
                              <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400 border border-red-500/20 animate-pulse">
                                <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                                {comp.label}
                              </span>
                            )}
                            {comp?.severity === 'warning' && (
                              <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-500/20">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                {comp.label}
                              </span>
                            )}
                            {comp?.severity === 'success' && (
                              <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-500/20">
                                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                {comp.label}
                              </span>
                            )}
                            {comp?.severity === 'neutral' && (
                              <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300">
                                <Laptop className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                                {comp.label}
                              </span>
                            )}
                          </div>

                          {/* Detail explanation */}
                          <span
                            className={`text-[11px] font-medium leading-tight ${
                              isTampered
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : isNeverInstalled
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-gray-400 dark:text-zinc-500'
                            }`}
                          >
                            {comp?.detail || 'No telemetry reported'}
                          </span>
                        </div>
                      </td>

                      {/* Arrival / Left */}
                      <td className="px-5 py-3.5 text-xs">
                        <div className="font-semibold text-gray-800 dark:text-zinc-200">
                          {formatClockLabel(m?.arrivalTime || emp.clockInTime)}
                        </div>
                        <div
                          className={`text-[11px] font-bold mt-0.5 ${
                            m?.leftTime === 'ONLINE'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-gray-400 dark:text-zinc-500'
                          }`}
                        >
                          {m?.leftTime === 'ONLINE' ? 'ONLINE' : formatClockLabel(m?.leftTime)}
                        </div>
                      </td>

                      {/* Productive / Active */}
                      <td className="px-5 py-3.5 text-xs">
                        <div className="font-bold text-desktime-green">
                          {formatShortDuration(m?.productiveSeconds)}
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-zinc-400 mt-0.5">
                          Active: {formatShortDuration(m?.desktimeSeconds)} · Work: {formatShortDuration(m?.timeAtWorkSeconds)}
                        </div>
                      </td>

                      {/* Effectiveness / Productivity */}
                      <td className="px-5 py-3.5 text-xs font-mono">
                        <div className="font-bold text-gray-800 dark:text-zinc-200">
                          {(m?.effectivenessPct ?? 0).toFixed(1)}%
                        </div>
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {(m?.productivityPct ?? 0).toFixed(1)}% prod
                        </div>
                      </td>

                      {/* Current Project / Task */}
                      <td className="px-5 py-3.5">
                        {emp.currentProject ? (
                          <div>
                            <p className="font-semibold text-gray-800 dark:text-zinc-200 text-xs">
                              {typeof emp.currentProject === 'object' ? emp.currentProject.name : emp.currentProject}
                            </p>
                            {emp.currentTask && (
                              <p className="text-[11px] text-gray-400 dark:text-zinc-400 mt-0.5">
                                {typeof emp.currentTask === 'object' ? emp.currentTask.name : emp.currentTask}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-400 text-xs">-</span>
                        )}
                      </td>

                      {/* Last Contact */}
                      <td className="px-5 py-3.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          {isActive && (
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                          )}
                          <span
                            className={`font-semibold ${
                              isTampered
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-gray-600 dark:text-zinc-300'
                            }`}
                          >
                            {formatLastSeen(emp.lastHeartbeat)}
                          </span>
                        </div>
                      </td>

                      {/* Details Trigger */}
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectInspectedEmployee(isSelected ? null : emp.userId);
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-desktime-green text-white shadow-sm'
                              : 'bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200'
                          }`}
                        >
                          <BarChart2 className="w-3.5 h-3.5" /> {isSelected ? 'Viewing' : 'View'}
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {paginatedUsers.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      <div className="max-w-sm mx-auto flex flex-col items-center">
                        <Users className="w-8 h-8 text-gray-300 dark:text-zinc-600 mb-2" />
                        <p className="font-semibold text-gray-700 dark:text-zinc-300 text-sm">
                          No employees match your filter criteria
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          Try adjusting search terms, team filter, or status tab.
                        </p>
                        {(searchQuery || selectedTeamFilter !== 'ALL' || filterTab !== 'ALL') && (
                          <button
                            onClick={() => {
                              setSearchQuery('');
                              setSelectedTeamFilter('ALL');
                              setFilterTab('ALL');
                            }}
                            className="mt-3 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-bold text-gray-700 dark:text-zinc-200 transition-all cursor-pointer"
                          >
                            Reset all filters
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {totalFiltered > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs text-gray-500 dark:text-zinc-400">
              <div>
                Showing <strong className="text-gray-900 dark:text-white">{startIndex + 1}</strong> to{' '}
                <strong className="text-gray-900 dark:text-white">
                  {Math.min(startIndex + pageSize, totalFiltered)}
                </strong>{' '}
                of <strong className="text-gray-900 dark:text-white">{totalFiltered}</strong> employees
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1 border transition-all ${
                    currentPage <= 1
                      ? 'border-gray-200 dark:border-zinc-800 text-gray-300 dark:text-zinc-600 cursor-not-allowed'
                      : 'border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 cursor-pointer'
                  }`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Previous
                </button>

                <span className="px-3 py-1 font-semibold text-gray-700 dark:text-zinc-300">
                  Page {currentPage} of {totalPages}
                </span>

                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1 border transition-all ${
                    currentPage >= totalPages
                      ? 'border-gray-200 dark:border-zinc-800 text-gray-300 dark:text-zinc-600 cursor-not-allowed'
                      : 'border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 cursor-pointer'
                  }`}
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
