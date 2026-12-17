import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import {
  UserPlus,
  Edit2,
  Trash2,
  Key,
  ToggleLeft,
  ToggleRight,
  Shield,
  User,
  Users,
  Search,
  Check,
  X,
  Camera,
  CameraOff,
  Clock,
  Copy,
  Sparkles,
  CheckCircle2,
  ShieldAlert,
  AlertTriangle,
  Laptop,
  Wifi,
  WifiOff,
  MoreVertical,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface Employee {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  roleId: string;
  team: { id: string; name: string } | null;
  teamId: string | null;
  isActive: boolean;
  isPendingApproval?: boolean;
  avatarUrl: string | null;
  mustChangePassword?: boolean;
  desktopInstalled?: boolean;
  desktopAppVersion?: string | null;
  screenshotsEnabled?: boolean;
  lastDesktopPing?: string | null;
  desktopStatus?: string | null;
  compliance?: {
    code: 'ONLINE' | 'IDLE' | 'APP_STOPPED' | 'APP_TERMINATED' | 'APP_CRASHED' | 'ON_BREAK' | 'APP_MISSING' | 'NEVER_INSTALLED' | 'OFF_DUTY' | 'ADMIN_ACTIVE' | 'ADMIN_EXEMPT';
    label: string;
    severity: 'success' | 'warning' | 'danger' | 'neutral';
    detail: string;
  };
  createdAt: string;
}

interface Role {
  id: string;
  name: string;
}

interface Team {
  id: string;
  name: string;
}

export const Employees: React.FC = () => {
  const { fetchWithAuth, accessToken } = useAuth();
  const { socket } = useSocket();

  const getAuthenticatedImageUrl = (url: string) => {
    if (!url) return '';
    if (!accessToken) return url;
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}token=${encodeURIComponent(accessToken)}`;
  };

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  // Modals States
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [isScreenshotsOpen, setIsScreenshotsOpen] = useState(false);
  const [selectedEmpForScreenshots, setSelectedEmpForScreenshots] = useState<Employee | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [screenshots, setScreenshots] = useState<{ id: string; imageUrl: string; appName?: string | null; isBlurred: boolean; timestamp: string }[]>([]);

  const getTodayLocalDate = (d = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const [screenshotDate, setScreenshotDate] = useState(getTodayLocalDate());
  const [isLoadingScreenshots, setIsLoadingScreenshots] = useState(false);
  const [activeLightboxImage, setActiveLightboxImage] = useState<{ url: string; isBlurred: boolean; appName?: string | null; timestamp?: string } | null>(null);

  const fetchEmployeeScreenshots = async (userId: string, date: string) => {
    setIsLoadingScreenshots(true);
    try {
      const res = await fetchWithAuth(`/api/admin/screenshots?userId=${userId}&date=${date}`);
      if (res.ok) {
        const data = await res.json();
        setScreenshots(data.screenshots);
      }
    } catch (err) {
      console.error('Error fetching screenshots:', err);
      toast.error('Failed to load screenshots');
    } finally {
      setIsLoadingScreenshots(false);
    }
  };

  useEffect(() => {
    if (selectedEmpForScreenshots) {
      fetchEmployeeScreenshots(selectedEmpForScreenshots.id, screenshotDate);
    }
  }, [selectedEmpForScreenshots, screenshotDate]);
  
  // Active Form States
  const [activeEmp, setActiveEmp] = useState<Employee | null>(null);

  // Form input states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [roleId, setRoleId] = useState('');
  const [teamId, setTeamId] = useState('');

  // Password reset input
  const [newPassword, setNewPassword] = useState('');

  // Post-action credential display & in-tab delete popups
  const [createdCreds, setCreatedCreds] = useState<{ email: string; tempPass: string; name: string } | null>(null);
  const [resetCreds, setResetCreds] = useState<{ email: string; tempPass: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletedNotice, setDeletedNotice] = useState<{ name: string; email: string } | null>(null);
  const selfDeletedIdsRef = useRef<Set<string>>(new Set());

  const generateRandomPassword = () => {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let pass = 'Pass@';
    for (let i = 0; i < 4; i++) {
      pass += chars[Math.floor(Math.random() * chars.length)];
    }
    return pass;
  };

  const fetchEmployeesData = async (retryCount = 0, silent = false) => {
    if (!silent) {
      setIsLoading(true);
    }
    try {
      const [usersRes, rolesRes, teamsRes] = await Promise.all([
        fetchWithAuth('/api/admin/users', { cache: 'no-store' }).catch(() => null),
        fetchWithAuth('/api/admin/roles').catch(() => null),
        fetchWithAuth('/api/admin/teams').catch(() => null),
      ]);

      let loadedUsers = false;
      if (usersRes && usersRes.ok) {
        const data = await usersRes.json();
        if (data.users) {
          setEmployees(data.users);
          loadedUsers = true;
        }
      }
      if (rolesRes && rolesRes.ok) {
        const data = await rolesRes.json();
        setRoles(data.roles || []);
        if (data.roles && data.roles.length > 0) setRoleId(data.roles[0].id);
      }
      if (teamsRes && teamsRes.ok) {
        const data = await teamsRes.json();
        setTeams(data.teams || []);
      }

      if (!loadedUsers && retryCount === 0) {
        setTimeout(() => fetchEmployeesData(1, silent), 1200);
      }
    } catch (err) {
      console.error('Error fetching employee list', err);
      if (retryCount === 0) {
        setTimeout(() => fetchEmployeesData(1, silent), 1200);
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchEmployeesData();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const handleEmployeesUpdated = (payload: { type?: string; userId?: string; name?: string; email?: string }) => {
      if (payload?.type === 'deleted' && payload.userId) {
        setEmployees((prev) => prev.filter((e) => e.id !== payload.userId));
        if (!selfDeletedIdsRef.current.has(payload.userId)) {
          setDeletedNotice({
            name: payload.name || 'Employee',
            email: payload.email || '',
          });
        }
      }
      fetchEmployeesData(0, true);
    };
    socket.on('employees_updated', handleEmployeesUpdated);
    return () => {
      socket.off('employees_updated', handleEmployeesUpdated);
    };
  }, [socket]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetchWithAuth('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password: password ? password.trim() : undefined,
          firstName,
          lastName,
          roleId,
          teamId: teamId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Creation failed');

      setCreatedCreds({
        email,
        tempPass: data.tempPassword || password || 'Assigned Password',
        name: `${firstName} ${lastName}`,
      });

      toast.success('Employee created successfully.');
      setIsCreateOpen(false);
      
      // Reset inputs
      setEmail('');
      setPassword('');
      setFirstName('');
      setLastName('');
      if (roles.length > 0) setRoleId(roles[0].id);
      setTeamId('');

      fetchEmployeesData(0, true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to create user');
    }
  };

  const handleEditOpen = (emp: Employee) => {
    setActiveEmp(emp);
    setFirstName(emp.firstName);
    setLastName(emp.lastName);
    setRoleId(emp.roleId);
    setTeamId(emp.teamId || '');
    setIsEditOpen(true);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmp) return;

    try {
      const res = await fetchWithAuth(`/api/admin/users/${activeEmp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName,
          lastName,
          roleId,
          teamId: teamId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Update failed');

      toast.success('Employee details updated.');
      setIsEditOpen(false);
      setActiveEmp(null);
      
      // Reset inputs
      setFirstName('');
      setLastName('');
      setTeamId('');

      fetchEmployeesData(0, true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update user');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmp) return;

    try {
      const res = await fetchWithAuth(`/api/admin/users/${activeEmp.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Reset failed');

      setResetCreds({
        email: activeEmp.email,
        tempPass: newPassword,
        name: `${activeEmp.firstName} ${activeEmp.lastName}`,
      });

      toast.success(`Password reset for ${activeEmp.firstName}.`);
      setIsPasswordOpen(false);
      setNewPassword('');
      setActiveEmp(null);
      fetchEmployeesData(0, true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to reset password');
    }
  };

  const toggleStatus = async (emp: Employee) => {
    try {
      const res = await fetchWithAuth(`/api/admin/users/${emp.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !emp.isActive }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Status toggle failed');

      toast.success(`User is now ${!emp.isActive ? 'active' : 'disabled'}`);
      setEmployees((prev) =>
        prev.map((e) => (e.id === emp.id ? { ...e, isActive: !emp.isActive, isPendingApproval: false } : e))
      );
      fetchEmployeesData(0, true);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    const target = deleteTarget;
    const fullName = `${target.firstName} ${target.lastName}`.trim();
    setIsDeleting(true);
    selfDeletedIdsRef.current.add(target.id);

    try {
      const res = await fetchWithAuth(`/api/admin/users/${target.id}`, {
        method: 'DELETE',
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 404) {
        throw new Error(data.message || 'Deletion failed');
      }

      // Immediately update UI list so the deleted employee vanishes right away
      setEmployees((prev) => prev.filter((e) => e.id !== target.id));
      setDeleteTarget(null);
      setDeletedNotice({ name: fullName, email: target.email });
      toast.success(`${fullName} deleted successfully.`);
      fetchEmployeesData(0, true);
    } catch (err: any) {
      selfDeletedIdsRef.current.delete(target.id);
      toast.error(err.message || 'Failed to delete user');
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleScreenshots = async (emp: Employee) => {
    try {
      const res = await fetchWithAuth(`/api/admin/users/${emp.id}/screenshots`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ screenshotsEnabled: !(emp.screenshotsEnabled !== false) }),
      });
      if (res.ok) {
        const data = await res.json();
        setEmployees((prev) =>
          prev.map((e) => (e.id === emp.id ? { ...e, screenshotsEnabled: data.screenshotsEnabled } : e))
        );
        toast.success(`Screenshots ${data.screenshotsEnabled ? 'enabled' : 'disabled'} for ${emp.firstName}`);
      } else {
        toast.error('Failed to toggle screenshot setting');
      }
    } catch (err) {
      toast.error('Network error updating screenshot setting');
    }
  };

  const pendingApprovals = employees.filter((emp) => emp.isPendingApproval);

  const filteredEmployees = employees.filter((emp) =>
    `${emp.firstName} ${emp.lastName} ${emp.email}`
      .toLowerCase()
      .includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 sm:space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Employees Management
          </h1>
          <p className="text-sm sm:text-base text-gray-500 dark:text-zinc-400 mt-1">
            Administrate user accounts, team structures, security keys and permissions.
          </p>
        </div>
        <button
          onClick={() => setIsCreateOpen(true)}
          className="flex items-center justify-center gap-2 py-3 px-6 rounded-2xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm shadow-md transition-all cursor-pointer w-full sm:w-auto shrink-0"
        >
          <UserPlus className="w-4 h-4" /> Add Employee
        </button>
      </div>

      {/* Pending Self-Signup Approvals */}
      {pendingApprovals.length > 0 && (
        <div className="bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 rounded-3xl p-5 shadow-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-bold text-amber-900 dark:text-amber-200">
                Pending Self-Signup Approvals ({pendingApprovals.length})
              </h2>
            </div>
            <span className="text-xs text-amber-700 dark:text-amber-400">
              External email signups verified via OTP
            </span>
          </div>
          <div className="divide-y divide-amber-200/70 dark:divide-amber-800/30 bg-white/80 dark:bg-zinc-900/70 rounded-2xl px-4">
            {pendingApprovals.map((emp) => (
              <div key={emp.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-sm text-gray-900 dark:text-white">
                    {emp.firstName} {emp.lastName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {emp.email} • Requested {new Date(emp.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleStatus(emp)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    onClick={() => setDeleteTarget(emp)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold transition-all cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search Filter Panel */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl p-4 shadow-xl border border-gray-100 dark:border-zinc-800">
        <div className="relative">
          <Search className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by employee name or email address..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900 text-sm"
          />
        </div>
      </div>

      {/* Grid / Responsive Roster Container */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl shadow-xl border border-gray-100 dark:border-zinc-800 overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-gray-500">
            <span className="font-semibold text-sm">Loading employees roster...</span>
          </div>
        ) : (
          <>
            {/* Mobile & Compact Card Layout */}
            <div className="md:hidden divide-y divide-gray-100 dark:divide-zinc-800">
              {filteredEmployees.map((emp) => (
                <div key={emp.id} className="p-4 space-y-3 hover:bg-gray-50/70 dark:hover:bg-zinc-800/20 transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                        {emp.firstName[0]}
                        {emp.lastName[0]}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-semibold text-sm text-gray-900 dark:text-zinc-100 truncate">
                            {emp.firstName} {emp.lastName}
                          </p>
                          {emp.mustChangePassword && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-900/40">
                              <ShieldAlert className="w-3 h-3" />
                              Setup Pending
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 truncate">{emp.email}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => toggleStatus(emp)}
                        className="text-gray-400 hover:text-desktime-green transition-all cursor-pointer"
                        title={emp.isActive ? 'Disable User' : emp.isPendingApproval ? 'Approve Pending User' : 'Enable User'}
                      >
                        {emp.isActive ? (
                          <ToggleRight className="w-8 h-6 text-desktime-green" />
                        ) : (
                          <ToggleLeft className="w-8 h-6 text-gray-300" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${
                      emp.role === 'ADMIN'
                        ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400'
                        : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                    }`}>
                      <Shield className="w-3 h-3" />
                      {emp.role}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300 font-medium">
                      {emp.team ? emp.team.name : 'No Team'}
                    </span>
                    {emp.compliance && (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${
                        emp.compliance.severity === 'danger'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                          : emp.compliance.severity === 'warning'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400'
                          : emp.compliance.severity === 'success'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : 'bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}>
                        {emp.compliance.label}
                      </span>
                    )}
                    {emp.isPendingApproval && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                        Pending
                      </span>
                    )}
                    <span className="text-[11px] text-gray-400 ml-auto">
                      Joined {new Date(emp.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={() => handleEditOpen(emp)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-200 hover:bg-gray-200 dark:hover:bg-zinc-700 text-xs font-semibold cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-blue-500" /> Edit
                    </button>
                    <button
                      onClick={() => {
                        setSelectedEmpForScreenshots(emp);
                        setIsScreenshotsOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-200 hover:bg-gray-200 dark:hover:bg-zinc-700 text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-desktime-green" /> Screenshots
                    </button>
                    <button
                      onClick={() => {
                        setActiveEmp(emp);
                        setIsPasswordOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-200 hover:bg-gray-200 dark:hover:bg-zinc-700 text-xs font-semibold cursor-pointer"
                    >
                      <Key className="w-3.5 h-3.5 text-amber-500" /> Reset
                    </button>
                    <button
                      onClick={() => setDeleteTarget(emp)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-xs font-semibold cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </div>
              ))}
              {filteredEmployees.length === 0 && (
                <div className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500 text-sm">
                  No employees match your search query.
                </div>
              )}
            </div>

            {/* Desktop Table Layout */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
                <thead className="text-xs text-gray-400 uppercase bg-gray-50/50 dark:bg-zinc-900/50">
                  <tr>
                    <th scope="col" className="px-4 lg:px-6 py-4">Employee</th>
                    <th scope="col" className="px-4 lg:px-6 py-4">Role</th>
                    <th scope="col" className="px-4 lg:px-6 py-4">Department / Team</th>
                    <th scope="col" className="px-4 lg:px-6 py-4">Desktop App</th>
                    <th scope="col" className="px-4 lg:px-6 py-4">Status</th>
                    <th scope="col" className="px-4 lg:px-6 py-4">Joined Date</th>
                    <th scope="col" className="px-4 lg:px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {filteredEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800/20 transition-colors">
                      <td className="px-4 lg:px-6 py-4 font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                          {emp.firstName[0]}
                          {emp.lastName[0]}
                        </div>
                        <div className="truncate max-w-[200px] lg:max-w-[260px]">
                          <div className="flex items-center gap-2">
                            <p className="truncate">{emp.firstName} {emp.lastName}</p>
                            {emp.mustChangePassword && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-900/40 shrink-0"
                                title="Employee must change password upon next login"
                              >
                                <ShieldAlert className="w-3 h-3" />
                                Setup Pending
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-normal text-gray-400 truncate">{emp.email}</p>
                        </div>
                      </td>
                      <td className="px-4 lg:px-6 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          emp.role === 'ADMIN'
                            ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400'
                            : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                        }`}>
                          <Shield className="w-3.5 h-3.5" />
                          {emp.role}
                        </span>
                      </td>
                      <td className="px-4 lg:px-6 py-4 font-medium text-gray-700 dark:text-zinc-300">
                        {emp.team ? emp.team.name : 'No Team'}
                      </td>
                      <td className="px-4 lg:px-6 py-4">
                        {emp.compliance ? (
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {emp.compliance.severity === 'danger' && (
                                <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400 border border-red-500/20">
                                  <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                                  {emp.compliance.label}
                                </span>
                              )}
                              {emp.compliance.severity === 'warning' && (
                                <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-500/20">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  {emp.compliance.label}
                                </span>
                              )}
                              {emp.compliance.severity === 'success' && (
                                <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-500/20">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                  {emp.compliance.label}
                                </span>
                              )}
                              {emp.compliance.severity === 'neutral' && (
                                <span className="inline-flex items-center gap-1.5 w-fit px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300">
                                  <Laptop className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                                  {emp.compliance.label}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-gray-400 dark:text-zinc-500 truncate max-w-[180px]">
                              {emp.compliance.detail}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">Offline</span>
                        )}
                      </td>
                      <td className="px-4 lg:px-6 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => toggleStatus(emp)}
                            className="text-gray-400 hover:text-desktime-green transition-all cursor-pointer"
                            title={emp.isActive ? 'Disable User' : emp.isPendingApproval ? 'Approve Pending User' : 'Enable User'}
                          >
                            {emp.isActive ? (
                              <ToggleRight className="w-9 h-6 text-desktime-green" />
                            ) : (
                              <ToggleLeft className="w-9 h-6 text-gray-300" />
                            )}
                          </button>
                          {emp.isPendingApproval && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                              Pending
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 lg:px-6 py-4 text-xs font-medium">
                        {new Date(emp.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 lg:px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-1 relative">
                          <button
                            onClick={() => handleEditOpen(emp)}
                            className="p-2 text-gray-400 hover:text-blue-500 rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                            title="Edit Details"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>

                          <div className="relative">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId(openMenuId === emp.id ? null : emp.id);
                              }}
                              className={`p-2 rounded-lg transition-all cursor-pointer ${
                                openMenuId === emp.id
                                  ? 'bg-gray-100 text-gray-900 dark:bg-zinc-800 dark:text-white'
                                  : 'text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-zinc-800'
                              }`}
                              title="More Actions"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {openMenuId === emp.id && (
                              <>
                                <div
                                  className="fixed inset-0 z-30"
                                  onClick={() => setOpenMenuId(null)}
                                />
                                <div className="absolute right-0 top-full mt-1 w-52 bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-zinc-800 py-1.5 z-40 text-left">
                                  <button
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setSelectedEmpForScreenshots(emp);
                                      setIsScreenshotsOpen(true);
                                    }}
                                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                  >
                                    <Camera className="w-4 h-4 text-desktime-green" />
                                    <span>View Screenshots</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      toggleScreenshots(emp);
                                    }}
                                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      {emp.screenshotsEnabled !== false ? (
                                        <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                      ) : (
                                        <CameraOff className="w-4 h-4 text-gray-400" />
                                      )}
                                      <span>Screenshots</span>
                                    </div>
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        emp.screenshotsEnabled !== false
                                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                          : 'bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400'
                                      }`}
                                    >
                                      {emp.screenshotsEnabled !== false ? 'ON' : 'OFF'}
                                    </span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setActiveEmp(emp);
                                      setIsPasswordOpen(true);
                                    }}
                                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                  >
                                    <Key className="w-4 h-4 text-amber-500" />
                                    <span>Reset Password</span>
                                  </button>

                                  <div className="h-px bg-gray-100 dark:bg-zinc-800 my-1" />

                                  <button
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setDeleteTarget(emp);
                                    }}
                                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    <span>Delete Employee</span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredEmployees.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                        No employees match your search query.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* CREATE MODAL */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-5 sm:p-6 shadow-2xl border border-gray-100 dark:border-zinc-800 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">Add New Employee</h3>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">First Name</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Last Name</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase">
                    Initial / Temporary Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setPassword(generateRandomPassword())}
                    className="text-xs text-desktime-green hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Auto-generate
                  </button>
                </div>
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Leave blank to auto-generate (e.g. Welcome@1234)"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white font-mono text-sm"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Employee will be required to change this password immediately upon their first login.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Assign Role</label>
                <select
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Assign Team / Department</label>
                <select
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  <option value="">No Team Assigned</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex gap-3 justify-end pt-4">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-500 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm cursor-pointer shadow-md"
                >
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-5 sm:p-6 shadow-2xl border border-gray-100 dark:border-zinc-800 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">Edit Employee Details</h3>
              <button
                onClick={() => {
                  setIsEditOpen(false);
                  setActiveEmp(null);
                }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">First Name</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Last Name</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Role</label>
                <select
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Team / Department</label>
                <select
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  <option value="">No Team Assigned</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>

              {activeEmp?.desktopInstalled && (
                <div className="p-3 bg-gray-50 dark:bg-zinc-800/60 rounded-xl flex items-center justify-between text-xs border border-gray-100 dark:border-zinc-800">
                  <span className="text-gray-500 dark:text-zinc-400 font-medium">Desktop App Version</span>
                  <span className="font-mono font-bold text-gray-800 dark:text-zinc-200">
                    v{activeEmp.desktopAppVersion || '1.0.2'}
                    {activeEmp.desktopAppVersion === '1.0.4' ? (
                      <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-sans font-semibold">✓ Latest</span>
                    ) : (
                      <span className="ml-2 text-amber-600 dark:text-amber-400 font-sans font-semibold">⚠️ Update Pending</span>
                    )}
                  </span>
                </div>
              )}

              <div className="flex gap-3 justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditOpen(false);
                    setActiveEmp(null);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-500 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm cursor-pointer shadow-md"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PASSWORD RESET MODAL */}
      {isPasswordOpen && activeEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-4">
              <div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-white">Reset Employee Password</h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Issuing credentials for <b>{activeEmp.firstName} {activeEmp.lastName}</b>
                </p>
              </div>
              <button
                onClick={() => {
                  setIsPasswordOpen(false);
                  setActiveEmp(null);
                }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase">
                    New Temporary Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewPassword(generateRandomPassword())}
                    className="text-xs text-amber-500 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Auto-generate
                  </button>
                </div>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-amber-500 outline-none dark:text-white font-mono text-sm"
                  placeholder="e.g. Pass@9182"
                />
                <p className="text-[11px] text-gray-400 mt-1.5">
                  The employee will be required to change this password when they next log in.
                </p>
              </div>

              <div className="flex gap-3 justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsPasswordOpen(false);
                    setActiveEmp(null);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-500 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm cursor-pointer shadow-md transition"
                >
                  Reset & Issue Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREDENTIALS SHARE MODAL */}
      {(createdCreds || resetCreds) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-desktime-green flex items-center justify-center flex-shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                  {createdCreds ? 'Employee Account Created' : 'Password Reset Complete'}
                </h3>
                <p className="text-xs text-gray-400">
                  Share these login credentials with <b>{(createdCreds || resetCreds)?.name}</b>
                </p>
              </div>
            </div>

            <div className="bg-gray-50 dark:bg-zinc-950 p-4 rounded-2xl border border-gray-200 dark:border-zinc-800 space-y-2.5 mb-4 font-mono text-sm">
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-400 font-sans uppercase font-bold">Email:</span>
                <span className="text-gray-900 dark:text-white select-all">{(createdCreds || resetCreds)?.email}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-400 font-sans uppercase font-bold">Temporary Password:</span>
                <span className="text-desktime-green font-bold select-all">{(createdCreds || resetCreds)?.tempPass}</span>
              </div>
            </div>

            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-xl p-3 mb-5 text-xs text-amber-800 dark:text-amber-300">
              The employee will be required to create a new personal password immediately upon logging in.
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  const creds = createdCreds || resetCreds;
                  if (creds) {
                    navigator.clipboard.writeText(`SteadyRabbit Login Credentials:\nEmail: ${creds.email}\nTemporary Password: ${creds.tempPass}\n\nNote: You will be asked to choose a new password upon first login.`);
                    toast.success('Credentials copied to clipboard!');
                  }
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700 text-gray-800 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Copy className="w-4 h-4" /> Copy Credentials
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatedCreds(null);
                  setResetCreds(null);
                }}
                className="py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-xs cursor-pointer shadow-md transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION POPUP (IN-TAB) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">Delete Employee?</h3>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {deleteTarget.firstName} {deleteTarget.lastName} ({deleteTarget.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 rounded-xl p-3.5 mb-5 text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
              This will permanently remove <b>{deleteTarget.firstName} {deleteTarget.lastName}</b> and purge all associated attendance logs, time entries, activity logs, and screenshots.
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 sm:justify-end">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50 w-full sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="py-2.5 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm cursor-pointer shadow-md flex items-center justify-center gap-2 disabled:opacity-60 w-full sm:w-auto"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    Delete Employee
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EMPLOYEE DELETED IN-TAB POPUP */}
      {deletedNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-desktime-green flex items-center justify-center flex-shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Employee Deleted</h3>
                <p className="text-xs text-gray-400">Updated live in this workspace</p>
              </div>
            </div>
            <p className="text-sm text-gray-600 dark:text-zinc-300 mb-5">
              <b>{deletedNotice.name}</b>
              {deletedNotice.email ? ` (${deletedNotice.email})` : ''} has been permanently deleted from the employees list.
            </p>
            <button
              type="button"
              onClick={() => setDeletedNotice(null)}
              className="w-full py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm cursor-pointer shadow-md transition"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* SCREENSHOTS GALLERY MODAL */}
      {isScreenshotsOpen && selectedEmpForScreenshots && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-4xl bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800 flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center mb-6 flex-shrink-0">
              <div>
                <h3 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Camera className="w-6 h-6 text-desktime-green" />
                  Desktop Screenshots
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  Viewing activity captures for <b>{selectedEmpForScreenshots.firstName} {selectedEmpForScreenshots.lastName}</b> ({selectedEmpForScreenshots.email})
                </p>
              </div>
              <button
                onClick={() => {
                  setIsScreenshotsOpen(false);
                  setSelectedEmpForScreenshots(null);
                  setScreenshots([]);
                }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Date Filter & Toolbar */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 bg-gray-50 dark:bg-zinc-900/50 p-4 rounded-2xl border border-gray-100 dark:border-zinc-800 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-400 uppercase">Select Day:</span>
                <input
                  type="date"
                  value={screenshotDate}
                  onChange={(e) => setScreenshotDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:ring-2 focus:ring-desktime-green outline-none text-sm dark:text-white"
                />
              </div>
              <div className="text-xs text-gray-400">
                Total Logs: <b className="text-gray-800 dark:text-white">{screenshots.length} captured</b>
              </div>
            </div>

            {/* Gallery Grid (Scrollable) */}
            <div className="flex-1 overflow-y-auto min-h-0 pr-1">
              {isLoadingScreenshots ? (
                <div className="flex flex-col items-center justify-center py-20 text-gray-500 gap-2">
                  <span className="font-semibold text-sm animate-pulse">Loading employee desktop screenshots...</span>
                </div>
              ) : screenshots.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-gray-400 dark:text-zinc-500 gap-2">
                  <Camera className="w-12 h-12 text-gray-300 dark:text-zinc-700" />
                  <p className="font-semibold text-sm">No screenshots recorded for this date.</p>
                  <p className="text-xs text-gray-400 text-center">Make sure the employee is clocked in on the Steady Rabbit Desktop app.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                  {screenshots.map((s) => (
                    <div key={s.id} className="group relative bg-gray-50 dark:bg-zinc-800/40 rounded-2xl overflow-hidden border border-gray-100 dark:border-zinc-800 flex flex-col">
                      {/* Image Frame */}
                      <div className="aspect-video relative overflow-hidden bg-black flex items-center justify-center">
                        {/* App Name Top-Left Floating Badge */}
                        <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900/85 backdrop-blur-md text-white text-xs font-bold shadow-md border border-white/10">
                          <Laptop className="w-3.5 h-3.5 text-desktime-green shrink-0" />
                          <span className="truncate max-w-[150px]">{s.appName || 'Desktop Application'}</span>
                        </div>

                        <img
                          src={getAuthenticatedImageUrl(s.imageUrl)}
                          alt={`Desktop frame captured for ${s.appName || 'App'} at ${new Date(s.timestamp).toLocaleTimeString()}`}
                          className={`w-full h-full object-cover transition-all duration-300 ${
                            s.isBlurred ? 'blur-[6px] hover:blur-[2px]' : 'group-hover:scale-105'
                          }`}
                        />
                        {/* Lightbox / Zoom Overlay */}
                        <div
                          onClick={() => setActiveLightboxImage({ url: s.imageUrl, isBlurred: s.isBlurred, appName: s.appName, timestamp: s.timestamp })}
                          className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-zoom-in"
                        >
                          <span className="px-3 py-1.5 bg-white/90 dark:bg-zinc-900/90 text-gray-900 dark:text-white rounded-xl text-xs font-bold shadow-md">
                            Click to expand
                          </span>
                        </div>
                      </div>
                      
                      {/* Info Footer with App Name & Time */}
                      <div className="p-3 bg-white dark:bg-zinc-900 border-t border-gray-100 dark:border-zinc-800 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-bold text-xs text-gray-900 dark:text-zinc-100 truncate min-w-0">
                            <Laptop className="w-3.5 h-3.5 text-desktime-green shrink-0" />
                            <span className="truncate" title={s.appName || 'Desktop Application'}>
                              {s.appName || 'Desktop Application'}
                            </span>
                          </div>
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded shrink-0 ${
                            s.isBlurred 
                              ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/20 dark:text-amber-400' 
                              : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                          }`}>
                            {s.isBlurred ? 'Blurred (Privacy)' : 'Clear View'}
                          </span>
                        </div>
                        <div className="flex items-center text-xs text-gray-400 dark:text-zinc-500 gap-1">
                          <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span>{new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX / FULL SCREEN IMAGE PREVIEW */}
      {activeLightboxImage && (
        <div 
          onClick={() => setActiveLightboxImage(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md cursor-zoom-out"
        >
          <div className="relative max-w-full max-h-full flex flex-col items-center">
            {/* Header info bar */}
            <div className="mb-3 px-4 py-2 bg-zinc-900/90 border border-zinc-700 text-white rounded-2xl flex items-center gap-3 text-xs font-semibold shadow-lg">
              <span className="flex items-center gap-1.5 text-desktime-green font-bold text-sm">
                <Laptop className="w-4 h-4" />
                {activeLightboxImage.appName || 'Desktop Application'}
              </span>
              <span className="text-zinc-500">•</span>
              <span>{activeLightboxImage.timestamp ? new Date(activeLightboxImage.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}</span>
              <span className="text-zinc-500">•</span>
              <span className={activeLightboxImage.isBlurred ? 'text-amber-400' : 'text-emerald-400'}>
                {activeLightboxImage.isBlurred ? '🔒 Blurred (Privacy Protection)' : 'Standard View'}
              </span>
            </div>

            <button
              onClick={() => setActiveLightboxImage(null)}
              className="absolute -top-12 right-0 p-2 bg-zinc-800 text-white rounded-full hover:bg-zinc-700 cursor-pointer shadow-lg"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={getAuthenticatedImageUrl(activeLightboxImage.url)}
              alt="Expanded viewport"
              className={`max-w-[90vw] max-h-[80vh] object-contain rounded-2xl shadow-2xl border border-zinc-800 ${
                activeLightboxImage.isBlurred ? 'blur-[8px]' : ''
              }`}
            />
            {activeLightboxImage.isBlurred && (
              <span className="mt-3 text-xs bg-amber-500/20 border border-amber-500/30 text-amber-300 px-3 py-1 rounded-full font-semibold">
                🔒 Privacy Protection: Image is blurred to obscure sensitive details and text.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
