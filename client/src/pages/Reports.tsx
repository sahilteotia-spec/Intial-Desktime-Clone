import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  Calendar,
  Filter,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  User,
  Users,
  Sun,
  Moon,
  Layers,
  CalendarDays,
  UserCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface ShiftMetrics {
  totalTimeSec: number;
  activeTimeSec: number;
  idleTimeSec: number;
  productiveTimeSec: number;
  unproductiveTimeSec: number;
  neutralTimeSec: number;
  productivityScore: number;
}

interface ReportRow {
  userId: string;
  employeeName: string;
  teamName: string;
  totalTimeSec: number;
  activeTimeSec: number;
  coreTimeSec?: number;
  passiveTimeSec?: number;
  idleTimeSec: number;
  productiveTimeSec: number;
  unproductiveTimeSec: number;
  neutralTimeSec: number;
  productivityScore: number;
  coreMetrics?: ShiftMetrics;
  passiveMetrics?: ShiftMetrics;
}

interface DailyAttendanceRow {
  date: string;
  formattedDate: string;
  dayOfWeek: string;
  isWeekend: boolean;
  userId: string;
  employeeName: string;
  teamName: string;
  status: 'Present' | 'Weekend' | 'Absent';
  clockInTime: string;
  clockOutTime: string;
  coreTimeSec: number;
  coreProductiveSec: number;
  coreUnproductiveSec?: number;
  coreIdleSec: number;
  passiveTimeSec: number;
  passiveProductiveSec: number;
  passiveUnproductiveSec?: number;
  passiveIdleSec: number;
  totalTimeSec: number;
  totalProductiveSec: number;
  totalUnproductiveSec?: number;
  totalIdleSec: number;
  productivityScore: number;
}

interface Team {
  id: string;
  name: string;
}

interface Employee {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role?: string;
}

export const Reports: React.FC = () => {
  const { user, fetchWithAuth } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const getToday = (d = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Filter States: Always default start and end date to TODAY only
  const [startDate, setStartDate] = useState(getToday());
  const [endDate, setEndDate] = useState(getToday());
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(isAdmin ? '' : user?.id || '');

  // Tab State
  const [activeStream, setActiveStream] = useState<'ALL' | 'CORE' | 'PASSIVE'>('ALL');

  // Dropdown Lists
  const [teams, setTeams] = useState<Team[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);

  // Results
  const [reportData, setReportData] = useState<ReportRow[]>([]);
  const [dailyData, setDailyData] = useState<DailyAttendanceRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;

    const fetchFiltersMetadata = async () => {
      try {
        const [teamsRes, usersRes] = await Promise.all([
          fetchWithAuth('/api/admin/teams'),
          fetchWithAuth('/api/admin/users'),
        ]);

        if (teamsRes.ok) {
          const data = await teamsRes.json();
          setTeams(data.teams);
        }
        if (usersRes.ok) {
          const data = await usersRes.json();
          setEmployees(data.users || []);
        }
      } catch (err) {
        console.error('Error fetching filters data', err);
      }
    };

    fetchFiltersMetadata();
  }, [user, isAdmin]);

  const getDateRangeQuery = () => {
    const start = new Date(`${startDate}T00:00:00`).toISOString();
    const end = new Date(`${endDate}T23:59:59.999`).toISOString();
    return `startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`;
  };

  const fetchReport = async () => {
    setIsLoading(true);
    try {
      let query = getDateRangeQuery();
      if (selectedTeamId) query += `&teamId=${selectedTeamId}`;
      if (selectedUserId) query += `&userId=${selectedUserId}`;

      const [summaryRes, dailyRes] = await Promise.all([
        fetchWithAuth(`/api/reports/data?${query}`),
        fetchWithAuth(`/api/reports/daily?${query}`),
      ]);

      if (summaryRes.ok) {
        const sData = await summaryRes.json();
        setReportData(sData.data || []);
      }
      if (dailyRes.ok) {
        const dData = await dailyRes.json();
        setDailyData(dData.data || []);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to fetch report data');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, []);

  const formatDuration = (totalSecs: number) => {
    if (totalSecs > 0 && totalSecs < 60) {
      return '< 1m';
    }
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    return `${h}h ${m}m`;
  };

  const downloadReport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    try {
      let url = `/api/reports/export/${format}?${getDateRangeQuery()}`;
      if (selectedTeamId) url += `&teamId=${selectedTeamId}`;
      if (selectedUserId) url += `&userId=${selectedUserId}`;

      toast.loading(`Preparing ${format.toUpperCase()} attendance export...`, { id: 'download' });

      const res = await fetchWithAuth(url);
      if (!res.ok) throw new Error('Export failed');

      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `sr-track-payroll-attendance-${startDate}-to-${endDate}.${format === 'xlsx' ? 'xlsx' : format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);

      toast.success(`${format.toUpperCase()} attendance exported!`, { id: 'download' });
    } catch (err) {
      toast.error('Failed to download attendance export', { id: 'download' });
    }
  };

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Attendance & Productivity Reports
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Itemized daily attendance, core shift & overtime tracking, and payroll export ledgers.
          </p>
        </div>
      </div>

      {/* Query Filters Panel */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-end">
          {/* Start Date */}
          <div>
            <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
              Start Date
            </label>
            <div className="relative">
              <Calendar className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900 text-sm"
              />
            </div>
          </div>

          {/* End Date */}
          <div>
            <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
              End Date
            </label>
            <div className="relative">
              <Calendar className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900 text-sm"
              />
            </div>
          </div>

          {/* Team Filter (Admin only) */}
          {isAdmin ? (
            <div>
              <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                Team
              </label>
              <div className="relative">
                <Users className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
                <select
                  value={selectedTeamId}
                  onChange={(e) => setSelectedTeamId(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900 text-sm"
                >
                  <option value="">All Teams</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="hidden"></div>
          )}

          {/* Employee Filter (Admin only) */}
          {isAdmin ? (
            <div>
              <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                Employee
              </label>
              <div className="relative">
                <User className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900 text-sm"
                >
                  <option value="">All Employees</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="hidden"></div>
          )}

          {/* Search Button */}
          <div className={`${isAdmin ? 'md:col-span-4' : 'md:col-span-2'} flex justify-end gap-3 mt-4 md:mt-0`}>
            <button
              onClick={fetchReport}
              className="flex items-center justify-center py-3 px-6 rounded-xl bg-gray-900 hover:bg-black dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white font-bold text-sm transition-all gap-2 cursor-pointer shadow-md"
            >
              <Search className="w-4 h-4" /> Filter Attendance Data
            </button>
          </div>
        </div>
      </div>

      {/* Main View Cards */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl shadow-xl border border-gray-100 dark:border-zinc-800 overflow-hidden">
        
        {/* Stream Filter Tabs + View Mode Toggle + Download Buttons */}
        <div className="p-6 border-b border-gray-100 dark:border-zinc-800 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 bg-gray-50/50 dark:bg-zinc-900/50">
          
          {/* Shift Stream Selector */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-gray-200/60 dark:bg-zinc-800/80 rounded-2xl">
            <button
              onClick={() => setActiveStream('ALL')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeStream === 'ALL'
                  ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-desktime-green" />
              <span>All Tracked Time</span>
            </button>

            <button
              onClick={() => setActiveStream('CORE')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeStream === 'CORE'
                  ? 'bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-gray-600 dark:text-zinc-400 hover:text-blue-500'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-blue-500" />
              <span>Core Shift</span>
            </button>

            <button
              onClick={() => setActiveStream('PASSIVE')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeStream === 'PASSIVE'
                  ? 'bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-sm'
                  : 'text-gray-600 dark:text-zinc-400 hover:text-purple-500'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-purple-500" />
              <span>Passive Time</span>
            </button>
          </div>

          {/* Right Controls: Export Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => downloadReport('csv')}
              className="flex items-center gap-1.5 py-2 px-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 hover:bg-gray-100 dark:hover:bg-zinc-800 text-xs font-bold text-gray-700 dark:text-zinc-300 transition-all cursor-pointer"
              title="Export Daily Attendance CSV"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => downloadReport('xlsx')}
              className="flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-xs font-bold text-emerald-700 dark:text-emerald-300 transition-all cursor-pointer"
              title="Export Attendance Excel Ledger"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Excel
            </button>
            <button
              onClick={() => downloadReport('pdf')}
              className="flex items-center gap-1.5 py-2 px-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 hover:bg-gray-100 dark:hover:bg-zinc-800 text-xs font-bold text-gray-700 dark:text-zinc-300 transition-all cursor-pointer"
              title="Export PDF Report"
            >
              <FileText className="w-3.5 h-3.5 text-rose-500" /> PDF
            </button>
          </div>
        </div>

        {/* Content Table: Daily Attendance Ledger */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500 gap-2">
              <RefreshCw className="w-8 h-8 animate-spin text-desktime-green" />
              <p className="font-medium text-sm">Querying attendance data...</p>
            </div>
          ) : (
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50/50 dark:bg-zinc-900/50">
                <tr>
                  <th scope="col" className="px-5 py-4">Date</th>
                  <th scope="col" className="px-4 py-4">Day</th>
                  <th scope="col" className="px-5 py-4">Employee</th>
                  <th scope="col" className="px-4 py-4">Status</th>
                  <th scope="col" className="px-4 py-4">Clock In</th>
                  <th scope="col" className="px-4 py-4">Clock Out</th>
                  <th scope="col" className="px-4 py-4 font-bold text-gray-900 dark:text-zinc-100">
                    {activeStream === 'CORE' ? 'Core Hours' : activeStream === 'PASSIVE' ? 'Passive Time' : 'Total Tracked'}
                  </th>
                  <th scope="col" className="px-4 py-4 font-bold text-emerald-600 dark:text-emerald-400">
                    Productive Time
                  </th>
                  <th scope="col" className="px-4 py-4 font-bold text-rose-600 dark:text-rose-400">
                    Unproductive Time
                  </th>
                  <th scope="col" className="px-4 py-4 font-bold text-amber-600 dark:text-amber-500">
                    Idle / Break Time
                  </th>
                  <th scope="col" className="px-4 py-4 text-center">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {dailyData.map((row, idx) => {
                  const displayTotal =
                    activeStream === 'CORE'
                      ? row.coreTimeSec
                      : activeStream === 'PASSIVE'
                      ? row.passiveTimeSec
                      : row.totalTimeSec;

                  const displayProd =
                    activeStream === 'CORE'
                      ? row.coreProductiveSec
                      : activeStream === 'PASSIVE'
                      ? row.passiveProductiveSec
                      : row.totalProductiveSec;

                  const displayUnprod =
                    activeStream === 'CORE'
                      ? (row.coreUnproductiveSec || 0)
                      : activeStream === 'PASSIVE'
                      ? (row.passiveUnproductiveSec || 0)
                      : (row.totalUnproductiveSec || 0);

                  const displayIdle =
                    activeStream === 'CORE'
                      ? row.coreIdleSec
                      : activeStream === 'PASSIVE'
                      ? row.passiveIdleSec
                      : row.totalIdleSec;

                  return (
                    <tr key={`${row.userId}-${row.date}-${idx}`} className="hover:bg-gray-50 dark:hover:bg-zinc-800/20 transition-colors">
                      <td className="px-5 py-3.5 font-mono font-medium text-gray-900 dark:text-zinc-100 whitespace-nowrap">
                        {row.formattedDate}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-gray-500">
                        {row.dayOfWeek}
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-gray-900 dark:text-zinc-100">
                        {row.employeeName}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          row.status === 'Present'
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/40'
                            : row.status === 'Weekend'
                            ? 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400'
                            : 'bg-rose-50 text-rose-600 dark:bg-rose-950/30 dark:text-rose-400 border border-rose-200 dark:border-rose-900/40'
                        }`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-gray-700 dark:text-zinc-300">
                        {row.clockInTime}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-gray-700 dark:text-zinc-300">
                        {row.clockOutTime}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-bold text-gray-900 dark:text-zinc-100">
                        {formatDuration(displayTotal)}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {formatDuration(displayProd)}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-bold text-rose-600 dark:text-rose-400">
                        {formatDuration(displayUnprod)}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-bold text-amber-600 dark:text-amber-500">
                        {formatDuration(displayIdle)}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${
                          row.productivityScore >= 70
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                            : row.productivityScore >= 40
                            ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/20 dark:text-amber-400'
                            : 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400'
                        }`}>
                          {row.productivityScore}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {dailyData.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      No daily records found for selected dates.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

