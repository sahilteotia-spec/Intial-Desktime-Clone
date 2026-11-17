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
} from 'lucide-react';
import toast from 'react-hot-toast';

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

  // Date defaults: start of current week to today
  const getStartOfWeek = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
    return new Date(d.setDate(diff)).toISOString().split('T')[0];
  };

  const getToday = () => {
    return new Date().toISOString().split('T')[0];
  };

  // Filter States (defaults to today; users can filter range if desired)
  const [startDate, setStartDate] = useState(getToday());
  const [endDate, setEndDate] = useState(getToday());
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(isAdmin ? '' : user?.id || '');

  // Dropdown Lists
  const [teams, setTeams] = useState<Team[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);

  // Results
  const [reportData, setReportData] = useState<ReportRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Fetch filter metadata (Admin only)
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
          // Exclude System Administrators from employee reports selection
          setEmployees((data.users || []).filter((u: any) => u.role !== 'ADMIN'));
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

  // Fetch Report Data
  const fetchReport = async () => {
    setIsLoading(true);
    try {
      let url = `/api/reports/data?${getDateRangeQuery()}`;
      if (selectedTeamId) {
        url += `&teamId=${selectedTeamId}`;
      }
      if (selectedUserId) {
        url += `&userId=${selectedUserId}`;
      }

      const res = await fetchWithAuth(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to fetch report');

      setReportData(data.data);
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
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    return `${h}h ${m}m`;
  };

  // Generate Download URL with token appended (since standard tag downloads don't include Auth Headers easily, we authenticate via query parameter or we fetch as blob. 
  // Let's implement full Blob downloads using fetchWithAuth so it's fully secure and uses the exact HTTP Authorization header!)
  const downloadReport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    try {
      let url = `/api/reports/export/${format}?${getDateRangeQuery()}`;
      if (selectedTeamId) {
        url += `&teamId=${selectedTeamId}`;
      }
      if (selectedUserId) {
        url += `&userId=${selectedUserId}`;
      }

      toast.loading(`Preparing ${format.toUpperCase()} export...`, { id: 'download' });

      const res = await fetchWithAuth(url);
      if (!res.ok) throw new Error('Export failed');

      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `desktime-report-${startDate}-to-${endDate}.${format === 'xlsx' ? 'xlsx' : format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);

      toast.success(`${format.toUpperCase()} downloaded successfully!`, { id: 'download' });
    } catch (err) {
      toast.error('Failed to download report', { id: 'download' });
    }
  };

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Reports & Activity Logs
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Query, analyze and export employee productivity data.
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
              <Search className="w-4 h-4" /> Filter Data
            </button>
          </div>
        </div>
      </div>

      {/* Export Formats and Data Grid */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl shadow-xl border border-gray-100 dark:border-zinc-800 overflow-hidden">
        {/* Export header bar */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-6 border-b border-gray-100 dark:border-zinc-800 gap-4 bg-gray-50/50 dark:bg-zinc-900/50">
          <span className="text-sm font-bold text-gray-700 dark:text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
            <Filter className="w-4 h-4 text-desktime-green" /> Grid Results ({reportData.length})
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => downloadReport('csv')}
              className="flex items-center gap-1.5 py-2 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 hover:bg-gray-100 dark:hover:bg-zinc-800 text-xs font-bold text-gray-600 dark:text-zinc-300 transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => downloadReport('xlsx')}
              className="flex items-center gap-1.5 py-2 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 hover:bg-gray-100 dark:hover:bg-zinc-800 text-xs font-bold text-gray-600 dark:text-zinc-300 transition-all cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Excel
            </button>
            <button
              onClick={() => downloadReport('pdf')}
              className="flex items-center gap-1.5 py-2 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 hover:bg-gray-100 dark:hover:bg-zinc-800 text-xs font-bold text-gray-600 dark:text-zinc-300 transition-all cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-rose-500" /> PDF
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500 gap-2">
              <RefreshCw className="w-8 h-8 animate-spin text-desktime-green" />
              <p className="font-medium text-sm">Querying data logs...</p>
            </div>
          ) : (
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50/50 dark:bg-zinc-900/50">
                <tr>
                  <th scope="col" className="px-6 py-4">Employee</th>
                  <th scope="col" className="px-6 py-4">Team</th>
                  <th scope="col" className="px-6 py-4">Total Time</th>
                  <th scope="col" className="px-6 py-4">Active Time</th>
                  <th scope="col" className="px-6 py-4 text-blue-600 dark:text-blue-400">Core Shift</th>
                  <th scope="col" className="px-6 py-4 text-purple-600 dark:text-purple-400">Passive / Overtime</th>
                  <th scope="col" className="px-6 py-4">Idle Time</th>
                  <th scope="col" className="px-6 py-4">Productive Time</th>
                  <th scope="col" className="px-6 py-4">Unproductive Time</th>
                  <th scope="col" className="px-6 py-4">Neutral Time</th>
                  <th scope="col" className="px-6 py-4 text-center">Productivity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {reportData.map((row) => (
                  <tr key={row.userId} className="hover:bg-gray-50 dark:hover:bg-zinc-800/20 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                        {row.employeeName[0]}
                      </div>
                      <span className="truncate">{row.employeeName}</span>
                    </td>
                    <td className="px-6 py-4 text-gray-600 dark:text-zinc-400">{row.teamName}</td>
                    <td className="px-6 py-4 font-mono font-medium text-gray-800 dark:text-zinc-200">
                      {formatDuration(row.totalTimeSec)}
                    </td>
                    <td className="px-6 py-4 font-mono">{formatDuration(row.activeTimeSec)}</td>
                    <td className="px-6 py-4 font-mono text-blue-600 dark:text-blue-400 font-medium">
                      {formatDuration(row.coreTimeSec || 0)}
                    </td>
                    <td className="px-6 py-4 font-mono text-purple-600 dark:text-purple-400 font-medium">
                      {formatDuration(row.passiveTimeSec || 0)}
                    </td>
                    <td className="px-6 py-4 font-mono text-amber-600 dark:text-amber-500">
                      {formatDuration(row.idleTimeSec)}
                    </td>
                    <td className="px-6 py-4 font-mono text-emerald-600 dark:text-emerald-500">
                      {formatDuration(row.productiveTimeSec)}
                    </td>
                    <td className="px-6 py-4 font-mono text-rose-500">
                      {formatDuration(row.unproductiveTimeSec)}
                    </td>
                    <td className="px-6 py-4 font-mono">{formatDuration(row.neutralTimeSec)}</td>
                    <td className="px-6 py-4 text-center">
                      <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${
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
                ))}
                {reportData.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      No report logs found for selected filters and date ranges.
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
