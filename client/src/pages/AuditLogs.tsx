import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { History, ShieldAlert, Globe, Clock, User } from 'lucide-react';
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

export const AuditLogs: React.FC = () => {
  const { fetchWithAuth } = useAuth();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchAuditLogs = async () => {
    setIsLoading(true);
    try {
      const res = await fetchWithAuth('/api/admin/audit-logs');
      if (res.ok) {
        const data = await res.json();
        setLogs(data.auditLogs);
      }
    } catch (err) {
      console.error('Error fetching audit logs', err);
      toast.error('Failed to load system audits');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAuditLogs();
  }, []);

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Audit Trails & Security Logs
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Read-only immutable history of administrative actions and access checkpoints.
          </p>
        </div>
      </div>

      {/* Roster Grid */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl shadow-xl border border-gray-100 dark:border-zinc-800 overflow-hidden">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex justify-center items-center py-20 text-gray-500">
              <span className="font-semibold text-sm">Loading security logs...</span>
            </div>
          ) : (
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
                {logs.map((log) => (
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
                    <td className="px-6 py-4 font-mono text-xs flex items-center gap-1.5 mt-2.5">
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
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      No system audit logs recorded.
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
