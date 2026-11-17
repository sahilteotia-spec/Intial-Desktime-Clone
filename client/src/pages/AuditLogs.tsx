import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { History, ShieldAlert, Globe, Clock, User, ExternalLink, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';

interface AuditLog {
  id: string;
  userId: string | null;
  action: string;
  details: string;
  ipAddress: string | null;
  createdAt: string;
  user: {
    firstName: string;
    lastName: string;
    email: string;
  } | null;
}

interface AttendanceLog {
  id: string;
  userId: string;
  date: string;
  clockIn: string;
  clockOut: string | null;
  status: string;
  locationFlagged: boolean;
  clockInLatitude: number | null;
  clockInLongitude: number | null;
  clockOutLatitude: number | null;
  clockOutLongitude: number | null;
  user: {
    firstName: string;
    lastName: string;
    email: string;
  };
}

export const AuditLogs: React.FC = () => {
  const { fetchWithAuth } = useAuth();
  
  // Tabs: 'security' or 'attendance'
  const [activeTab, setActiveTab] = useState<'security' | 'attendance'>('security');
  
  const [securityLogs, setSecurityLogs] = useState<AuditLog[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const formatDuration = (totalSecs: number) => {
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    const s = totalSecs % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const fetchAuditLogs = async () => {
    setIsLoading(true);
    try {
      const res = await fetchWithAuth('/api/admin/audit-logs');
      if (res.ok) {
        const data = await res.json();
        setSecurityLogs(data.auditLogs);
      }
    } catch (err) {
      console.error('Error fetching audit logs', err);
      toast.error('Failed to load system audits');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAttendanceLogs = async () => {
    setIsLoading(true);
    try {
      const res = await fetchWithAuth('/api/admin/attendance');
      if (res.ok) {
        const data = await res.json();
        setAttendanceLogs(data.attendanceLogs);
      }
    } catch (err) {
      console.error('Error fetching attendance logs', err);
      toast.error('Failed to load attendance geolocation logs');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'security') {
      fetchAuditLogs();
    } else {
      fetchAttendanceLogs();
    }
  }, [activeTab]);

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Audit Trails & Verification
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Read-only immutable history of administrative actions, check-in geolocation points, and security events.
          </p>
        </div>
      </div>

      {/* Tabs Menu */}
      <div className="flex border-b border-gray-200 dark:border-zinc-800">
        <button
          onClick={() => setActiveTab('security')}
          className={`py-3 px-6 text-sm font-bold border-b-2 transition-all cursor-pointer ${
            activeTab === 'security'
              ? 'border-desktime-green text-desktime-green'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-zinc-300'
          }`}
        >
          Security Audit Logs
        </button>
        <button
          onClick={() => setActiveTab('attendance')}
          className={`py-3 px-6 text-sm font-bold border-b-2 transition-all cursor-pointer ${
            activeTab === 'attendance'
              ? 'border-desktime-green text-desktime-green'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-zinc-300'
          }`}
        >
          Daily Attendance & Geolocation Logs
        </button>
      </div>

      {/* Roster Grid */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl shadow-xl border border-gray-100 dark:border-zinc-800 overflow-hidden">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex justify-center items-center py-20 text-gray-500">
              <span className="font-semibold text-sm animate-pulse">Loading logs...</span>
            </div>
          ) : activeTab === 'security' ? (
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50/50 dark:bg-zinc-900/50">
                <tr>
                  <th scope="col" className="px-6 py-4">Actor</th>
                  <th scope="col" className="px-6 py-4">Action Event</th>
                  <th scope="col" className="px-6 py-4">Log Details</th>
                  <th scope="col" className="px-6 py-4">Access IP</th>
                  <th scope="col" className="px-6 py-4">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {securityLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800/20 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                        {log.user ? log.user.firstName[0] : 'S'}
                      </div>
                      <div className="truncate">
                        <p>{log.user ? `${log.user.firstName} ${log.user.lastName}` : 'System Session'}</p>
                        <p className="text-xs font-normal text-gray-400">{log.user ? log.user.email : 'cron'}</p>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        log.action.includes('RESET') || log.action.includes('DELETE')
                          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400'
                          : log.action.includes('CREATE') || log.action.includes('CLOCK')
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                          : 'bg-blue-50 text-blue-600 dark:bg-blue-950/20 dark:text-blue-400'
                      }`}>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {log.action}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-600 dark:text-zinc-300 font-medium max-w-sm truncate">
                      {log.details}
                    </td>
                    <td className="px-6 py-4 font-mono text-xs flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-gray-400" />
                      {log.ipAddress || '127.0.0.1'}
                    </td>
                    <td className="px-6 py-4 text-xs font-semibold">
                      <div className="flex items-center gap-1 text-gray-500">
                        <Clock className="w-3.5 h-3.5 text-gray-400" />
                        <span>{new Date(log.createdAt).toLocaleString()}</span>
                      </div>
                    </td>
                  </tr>
                ))}
                {securityLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      No system audit logs recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50/50 dark:bg-zinc-900/50">
                <tr>
                  <th scope="col" className="px-6 py-4">Employee</th>
                  <th scope="col" className="px-6 py-4">Date</th>
                  <th scope="col" className="px-6 py-4">Clock-In (Coords)</th>
                  <th scope="col" className="px-6 py-4">Clock-Out (Coords)</th>
                  <th scope="col" className="px-6 py-4">Duration (HH:MM:SS)</th>
                  <th scope="col" className="px-6 py-4">Verification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {attendanceLogs.map((log) => {
                  const durationSec = log.clockOut
                    ? Math.floor((new Date(log.clockOut).getTime() - new Date(log.clockIn).getTime()) / 1000)
                    : 0;
                  return (
                    <tr key={log.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800/20 transition-colors">
                      <td className="px-6 py-4 font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                          {log.user.firstName[0]}
                        </div>
                        <div>
                          <p>{log.user.firstName} {log.user.lastName}</p>
                          <p className="text-xs font-normal text-gray-400">{log.user.email}</p>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-gray-600 dark:text-zinc-300 font-medium">
                        {new Date(log.date).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs font-semibold text-gray-800 dark:text-zinc-200">
                            {new Date(log.clockIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </span>
                          {log.clockInLatitude && log.clockInLongitude ? (
                            <a
                              href={`https://www.google.com/maps?q=${log.clockInLatitude},${log.clockInLongitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                            >
                              <span>Map Link ({log.clockInLatitude.toFixed(4)}, {log.clockInLongitude.toFixed(4)})</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-[10px] text-gray-400">No Location</span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs font-semibold text-gray-800 dark:text-zinc-200">
                            {log.clockOut 
                              ? new Date(log.clockOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                              : '-'
                            }
                          </span>
                          {log.clockOut && log.clockOutLatitude && log.clockOutLongitude ? (
                            <a
                              href={`https://www.google.com/maps?q=${log.clockOutLatitude},${log.clockOutLongitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                            >
                              <span>Map Link ({log.clockOutLatitude.toFixed(4)}, {log.clockOutLongitude.toFixed(4)})</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            log.clockOut ? <span className="text-[10px] text-gray-400">No Location</span> : '-'
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 font-mono text-xs text-gray-800 dark:text-zinc-300">
                        {log.clockOut ? formatDuration(durationSec) : 'Active / Tracking'}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          log.locationFlagged
                            ? 'bg-red-50 text-red-600 border-red-500/20 dark:bg-red-950/20 dark:text-red-400'
                            : 'bg-emerald-50 text-emerald-600 border-emerald-500/20 dark:bg-emerald-950/20 dark:text-emerald-400'
                        }`}>
                          {log.locationFlagged ? '⚠️ Remote / Flagged' : '✅ Office Verified'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {attendanceLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      No attendance logs recorded.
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
