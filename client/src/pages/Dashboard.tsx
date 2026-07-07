import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useTimer } from '../hooks/useTimer';
import {
  Play,
  Square,
  Clock,
  Briefcase,
  AlertCircle,
  TrendingUp,
  Activity,
  Users,
  CheckCircle,
  Coffee,
  ExternalLink,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';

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
  avatarUrl: string | null;
  clockInTime: string | null;
  currentProject: { id: string; name: string } | null;
  currentTask: { id: string; name: string } | null;
  status: 'TRACKING' | 'IDLE' | 'OFFLINE';
  lastHeartbeat: string;
}

export const Dashboard: React.FC = () => {
  const { user, fetchWithAuth } = useAuth();
  const { socket } = useSocket();

  const {
    isClockedIn,
    isIdle,
    currentProject,
    currentTask,
    workSeconds,
    idleSeconds,
    totalSeconds,
    clockIn,
    clockOut,
    switchProjectTask,
    setIsClockedIn,
    setWorkSeconds,
    setIdleSeconds,
    setCurrentProject,
    setCurrentTask,
  } = useTimer();

  // Component local states
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [activeUsersList, setActiveUsersList] = useState<ActiveUser[]>([]);
  
  // Daily Summary Stats (loaded from backend report logic)
  const [todayStats, setTodayStats] = useState({
    totalTrackedSec: 0,
    productiveSec: 0,
    unproductiveSec: 0,
    neutralSec: 0,
    idleSec: 0,
    score: 0,
  });

  const [isLoadingStats, setIsLoadingStats] = useState(true);

  // Fetch Projects List
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await fetchWithAuth('/api/time/projects');
        if (res.ok) {
          const data = await res.json();
          setProjects(data.projects);
          if (data.projects.length > 0) {
            setSelectedProjectId(data.projects[0].id);
            if (data.projects[0].tasks.length > 0) {
              setSelectedTaskId(data.projects[0].tasks[0].id);
            }
          }
        }
      } catch (err) {
        console.error('Error fetching projects', err);
      }
    };
    fetchProjects();
  }, []);

  // Fetch Today's stats
  const fetchTodayStats = async () => {
    if (!user) return;
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = tomorrow.toISOString().split('T')[0];

      const res = await fetchWithAuth(
        `/api/reports/data?startDate=${todayStr}T00:00:00.000Z&endDate=${tomorrowStr}T00:00:00.000Z&userId=${user.id}`
      );
      if (res.ok) {
        const result = await res.json();
        if (result.data && result.data.length > 0) {
          const row = result.data[0];
          setTodayStats({
            totalTrackedSec: row.totalTimeSec,
            productiveSec: row.productiveTimeSec,
            unproductiveSec: row.unproductiveTimeSec,
            neutralSec: row.neutralTimeSec,
            idleSec: row.idleTimeSec,
            score: row.productivityScore,
          });
        }
      }
    } catch (err) {
      console.error('Error loading today stats', err);
    } finally {
      setIsLoadingStats(false);
    }
  };

  useEffect(() => {
    fetchTodayStats();
    
    // Refresh stats every 30 seconds
    const interval = setInterval(fetchTodayStats, 30000);
    return () => clearInterval(interval);
  }, [user, isClockedIn]);

  // Load active timer state from DB status on mount (sync useTimer counters)
  useEffect(() => {
    const fetchDBStatus = async () => {
      try {
        const res = await fetchWithAuth('/api/time/status');
        if (res.ok) {
          const data = await res.json();
          setIsClockedIn(data.isClockedIn);
          if (data.isClockedIn && data.clockInTime) {
            // Restore naming
            if (data.trackingState) {
              if (data.trackingState.project) {
                setCurrentProject({ id: data.trackingState.project.id, name: data.trackingState.project.name });
                setSelectedProjectId(data.trackingState.project.id);
              }
              if (data.trackingState.task) {
                setCurrentTask({ id: data.trackingState.task.id, name: data.trackingState.task.name });
                setSelectedTaskId(data.trackingState.task.id);
              }
            }

            // Fetch report stats for today to compute total duration
            const todayStr = new Date().toISOString().split('T')[0];
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            const tomorrowStr = tomorrow.toISOString().split('T')[0];
            
            const statsRes = await fetchWithAuth(
              `/api/reports/data?startDate=${todayStr}T00:00:00.000Z&endDate=${tomorrowStr}T00:00:00.000Z&userId=${user?.id}`
            );
            if (statsRes.ok) {
              const statsData = await statsRes.json();
              if (statsData.data && statsData.data.length > 0) {
                const row = statsData.data[0];
                setWorkSeconds(row.totalTimeSec - row.idleTimeSec);
                setIdleSeconds(row.idleSec);
              } else {
                // If no report row exists yet, calculate approximate elapsed since clockin
                const elapsedSec = Math.floor((Date.now() - new Date(data.clockInTime).getTime()) / 1000);
                setWorkSeconds(elapsedSec);
                setIdleSeconds(0);
              }
            }
          }
        }
      } catch (err) {
        console.error('Error fetching tracking status', err);
      }
    };
    fetchDBStatus();
  }, [user]);

  // Socket setup for admin live updates
  useEffect(() => {
    if (!socket || user?.role !== 'ADMIN') return;

    socket.on('active_users_update', (activeUsers: ActiveUser[]) => {
      setActiveUsersList(activeUsers);
    });

    // Request initial list
    socket.emit('join_admin_room');

    return () => {
      socket.off('active_users_update');
    };
  }, [socket, user]);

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
    if (!isClockedIn) {
      await clockIn();
    }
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

  // Compute live visual stats
  const liveTotalSec = Math.max(todayStats.totalTrackedSec, totalSeconds);
  const liveIdleSec = Math.max(todayStats.idleSec, idleSeconds);
  const liveWorkSec = Math.max(0, liveTotalSec - liveIdleSec);
  const liveProductiveSec = todayStats.productiveSec + (isClockedIn && !isIdle ? 1 : 0); // Increment productive live

  const liveProductivityScore = liveTotalSec > 0 
    ? Math.round((liveProductiveSec / liveTotalSec) * 100) 
    : 0;

  // Recharts Pie Chart Data
  const pieData = [
    { name: 'Productive', value: liveProductiveSec, color: '#3ca95a' },
    { name: 'Neutral', value: todayStats.neutralSec, color: '#82868b' },
    { name: 'Idle', value: liveIdleSec, color: '#ff9f43' },
    { name: 'Unproductive', value: todayStats.unproductiveSec, color: '#ea5455' },
  ].filter((d) => d.value > 0);

  // Default display data if empty
  const displayPieData = pieData.length > 0 ? pieData : [{ name: 'No tracked time', value: 1, color: '#e2e8f0' }];

  const barData = [
    {
      name: currentProject ? currentProject.name : 'General',
      duration: Math.round(liveWorkSec / 60), // in minutes
    },
  ];

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header section */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">
            Welcome back, {user?.firstName}!
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Here is your productivity overview for today.
          </p>
        </div>
        <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 p-2 rounded-2xl shadow-sm border border-gray-100 dark:border-zinc-800">
          <span className="relative flex h-3 w-3">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isClockedIn ? (isIdle ? 'bg-amber-400' : 'bg-emerald-400') : 'bg-rose-400'}`}></span>
            <span className={`relative inline-flex rounded-full h-3 w-3 ${isClockedIn ? (isIdle ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-rose-500'}`}></span>
          </span>
          <span className="text-sm font-semibold text-gray-700 dark:text-zinc-300">
            {isClockedIn ? (isIdle ? 'Idle state active' : 'Tracking active') : 'Clocked out'}
          </span>
        </div>
      </div>

      {/* Main Timer and Statistics Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Playback Control Card */}
        <div className="lg:col-span-1 bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <span className="text-sm font-bold uppercase tracking-wider text-gray-400">
                Workday Status
              </span>
              {isClockedIn && (
                <span className="text-xs bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400 px-3 py-1 rounded-full font-bold">
                  Active Timer
                </span>
              )}
            </div>
            
            <div className="text-center py-6">
              <div className="text-5xl font-mono font-extrabold tracking-tight text-gray-900 dark:text-white">
                {formatTime(isClockedIn ? totalSeconds : liveTotalSec)}
              </div>
              <p className="text-sm font-medium text-gray-500 dark:text-zinc-400 mt-2 flex items-center justify-center gap-1">
                <Clock className="w-4 h-4 text-desktime-green" /> Total tracked today
              </p>
            </div>
          </div>

          <div className="space-y-4 mt-6">
            {isClockedIn && (
              <div className="space-y-3">
                <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase">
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

            <div className="grid grid-cols-1 gap-3">
              {isClockedIn ? (
                <button
                  onClick={clockOut}
                  className="w-full flex items-center justify-center py-4 px-6 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white font-bold transition-all shadow-md hover:shadow-lg gap-2 cursor-pointer"
                >
                  <Square className="w-5 h-5 fill-white" /> Clock Out
                </button>
              ) : (
                <button
                  onClick={clockIn}
                  className="w-full flex items-center justify-center py-4 px-6 rounded-2xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold transition-all shadow-md hover:shadow-lg gap-2 cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-white" /> Clock In / Start
                </button>
              )}
            </div>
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
                  {projects
                    .find((p) => p.id === selectedProjectId)
                    ?.tasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.name}
                      </option>
                    ))}
                  {projects.find((p) => p.id === selectedProjectId)?.tasks.length === 0 && (
                    <option>No tasks available</option>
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

        {/* Dynamic score summary card */}
        <div className="lg:col-span-1 bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
              Productivity Analytics
            </h3>
            <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6">
              Your overall productive score calculated from tracked processes.
            </p>

            <div className="flex items-center justify-center py-4 relative">
              <div className="text-center z-10">
                <span className="text-5xl font-extrabold text-desktime-green">
                  {liveProductivityScore}%
                </span>
                <p className="text-xs uppercase font-bold text-gray-400 tracking-wider mt-1">
                  Productive
                </p>
              </div>
              <div className="absolute w-36 h-36 rounded-full border-[10px] border-gray-100 dark:border-zinc-800 flex items-center justify-center">
                <div className="w-28 h-28 rounded-full border-[10px] border-emerald-500/20"></div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 mt-6">
            <div className="bg-emerald-50 dark:bg-emerald-950/20 p-4 rounded-2xl border border-emerald-100/50 dark:border-emerald-900/10">
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
                Productive
              </span>
              <span className="text-lg font-bold text-gray-900 dark:text-zinc-100 block mt-1">
                {formatTime(liveProductiveSec)}
              </span>
            </div>
            <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-2xl border border-amber-100/50 dark:border-amber-900/10">
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">
                Idle / Break
              </span>
              <span className="text-lg font-bold text-gray-900 dark:text-zinc-100 block mt-1">
                {formatTime(liveIdleSec)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Desktime Productivity Bar */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
        <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
          Time Breakdown
        </h3>
        
        {liveTotalSec > 0 ? (
          <div>
            <div className="h-6 rounded-full overflow-hidden flex animate-grow mb-6">
              <div
                style={{ width: `${(liveProductiveSec / liveTotalSec) * 100}%` }}
                className="bg-desktime-green transition-all"
                title={`Productive: ${formatTime(liveProductiveSec)}`}
              ></div>
              <div
                style={{ width: `${(todayStats.neutralSec / liveTotalSec) * 100}%` }}
                className="bg-desktime-gray transition-all"
                title={`Neutral: ${formatTime(todayStats.neutralSec)}`}
              ></div>
              <div
                style={{ width: `${(liveIdleSec / liveTotalSec) * 100}%` }}
                className="bg-desktime-orange transition-all"
                title={`Idle: ${formatTime(liveIdleSec)}`}
              ></div>
              <div
                style={{ width: `${(todayStats.unproductiveSec / liveTotalSec) * 100}%` }}
                className="bg-desktime-red transition-all"
                title={`Unproductive: ${formatTime(todayStats.unproductiveSec)}`}
              ></div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-full bg-desktime-green"></span>
                <div>
                  <p className="text-xs text-gray-400 font-bold uppercase">Productive</p>
                  <p className="font-bold text-gray-900 dark:text-zinc-200">{formatTime(liveProductiveSec)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-full bg-desktime-gray"></span>
                <div>
                  <p className="text-xs text-gray-400 font-bold uppercase">Neutral</p>
                  <p className="font-bold text-gray-900 dark:text-zinc-200">{formatTime(todayStats.neutralSec)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-full bg-desktime-orange"></span>
                <div>
                  <p className="text-xs text-gray-400 font-bold uppercase">Idle / Desk break</p>
                  <p className="font-bold text-gray-900 dark:text-zinc-200">{formatTime(liveIdleSec)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-full bg-desktime-red"></span>
                <div>
                  <p className="text-xs text-gray-400 font-bold uppercase">Unproductive</p>
                  <p className="font-bold text-gray-900 dark:text-zinc-200">{formatTime(todayStats.unproductiveSec)}</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-6 text-gray-500 dark:text-zinc-400 flex flex-col items-center gap-2">
            <AlertCircle className="w-8 h-8 text-gray-400" />
            <p>No activity tracked yet today. Clock in to initiate work tracking!</p>
          </div>
        )}
      </div>

      {/* Visual Charts Section */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Pie Chart Representation */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6">
            Productivity Share
          </h3>
          <div className="h-64 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={displayPieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {displayPieData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => [`${Math.round(value / 60)} min`]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Projects bar chart */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6">
            Project Allocations (Minutes)
          </h3>
          <div className="h-64">
            {liveTotalSec > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData}>
                  <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.02)' }} />
                  <Bar dataKey="duration" fill="#3ca95a" radius={[10, 10, 0, 0]} barSize={40} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-500">
                Clock in to populate project stats
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Admin Monitoring Panel */}
      {user?.role === 'ADMIN' && (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
          <div className="flex items-center gap-2 mb-6">
            <Users className="w-6 h-6 text-desktime-green" />
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">
              Real-time Active Employees Monitoring
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50 dark:bg-zinc-800/50">
                <tr>
                  <th scope="col" className="px-6 py-3">Employee</th>
                  <th scope="col" className="px-6 py-3">Status</th>
                  <th scope="col" className="px-6 py-3">Current Project</th>
                  <th scope="col" className="px-6 py-3">Current Task</th>
                  <th scope="col" className="px-6 py-3">Clock-In Time</th>
                  <th scope="col" className="px-6 py-3">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {activeUsersList.map((emp) => (
                  <tr key={emp.userId} className="hover:bg-gray-50 dark:hover:bg-zinc-800/30 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-sm uppercase">
                        {emp.firstName[0]}{emp.lastName[0]}
                      </div>
                      <div>
                        <p>{emp.firstName} {emp.lastName}</p>
                        <p className="text-xs font-normal text-gray-400">{emp.email}</p>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                        emp.status === 'TRACKING'
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                          : emp.status === 'IDLE'
                          ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/20 dark:text-amber-400'
                          : 'bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}>
                        <span className={`h-2 w-2 rounded-full ${
                          emp.status === 'TRACKING' ? 'bg-emerald-500' : emp.status === 'IDLE' ? 'bg-amber-500' : 'bg-gray-400'
                        }`}></span>
                        {emp.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-medium text-gray-700 dark:text-zinc-300">
                      {emp.currentProject ? emp.currentProject.name : '-'}
                    </td>
                    <td className="px-6 py-4 text-gray-600 dark:text-zinc-400">
                      {emp.currentTask ? emp.currentTask.name : '-'}
                    </td>
                    <td className="px-6 py-4">
                      {emp.clockInTime ? new Date(emp.clockInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}
                    </td>
                    <td className="px-6 py-4 text-xs font-semibold">
                      {new Date(emp.lastHeartbeat).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                  </tr>
                ))}
                {activeUsersList.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                      No employees are currently active or online.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
