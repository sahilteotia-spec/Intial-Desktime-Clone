import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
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
  avatarUrl: string | null;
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
  const { fetchWithAuth } = useAuth();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  // Modals States
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  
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

  const fetchEmployeesData = async () => {
    setIsLoading(true);
    try {
      const [usersRes, rolesRes, teamsRes] = await Promise.all([
        fetchWithAuth('/api/admin/users'),
        fetchWithAuth('/api/admin/roles'),
        fetchWithAuth('/api/admin/teams'),
      ]);

      if (usersRes.ok) {
        const data = await usersRes.json();
        setEmployees(data.users);
      }
      if (rolesRes.ok) {
        const data = await rolesRes.json();
        setRoles(data.roles);
        if (data.roles.length > 0) setRoleId(data.roles[0].id);
      }
      if (teamsRes.ok) {
        const data = await teamsRes.json();
        setTeams(data.teams);
      }
    } catch (err) {
      console.error('Error fetching employee list', err);
      toast.error('Failed to load lists');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchEmployeesData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetchWithAuth('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          firstName,
          lastName,
          roleId,
          teamId: teamId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Creation failed');

      toast.success('Employee created successfully.');
      setIsCreateOpen(false);
      
      // Reset inputs
      setEmail('');
      setPassword('');
      setFirstName('');
      setLastName('');
      if (roles.length > 0) setRoleId(roles[0].id);
      setTeamId('');

      fetchEmployeesData();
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

      fetchEmployeesData();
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

      toast.success(`Password reset for ${activeEmp.firstName}.`);
      setIsPasswordOpen(false);
      setNewPassword('');
      setActiveEmp(null);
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
      fetchEmployeesData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this employee? This will purge all associated activity logs permanently.')) return;

    try {
      const res = await fetchWithAuth(`/api/admin/users/${id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Deletion failed');

      toast.success('Employee deleted successfully.');
      fetchEmployeesData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete user');
    }
  };

  const filteredEmployees = employees.filter((emp) =>
    `${emp.firstName} ${emp.lastName} ${emp.email}`
      .toLowerCase()
      .includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Employees Management
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Administrate user accounts, team structures, security keys and permissions.
          </p>
        </div>
        <button
          onClick={() => setIsCreateOpen(true)}
          className="flex items-center gap-2 py-3 px-6 rounded-2xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm shadow-md transition-all cursor-pointer"
        >
          <UserPlus className="w-4 h-4" /> Add Employee
        </button>
      </div>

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

      {/* Grid Container */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl shadow-xl border border-gray-100 dark:border-zinc-800 overflow-hidden">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-20 text-gray-500">
              <span className="font-semibold text-sm">Loading employees roster...</span>
            </div>
          ) : (
            <table className="w-full text-sm text-left text-gray-500 dark:text-zinc-400">
              <thead className="text-xs text-gray-400 uppercase bg-gray-50/50 dark:bg-zinc-900/50">
                <tr>
                  <th scope="col" className="px-6 py-4">Employee</th>
                  <th scope="col" className="px-6 py-4">Role</th>
                  <th scope="col" className="px-6 py-4">Department / Team</th>
                  <th scope="col" className="px-6 py-4">Status</th>
                  <th scope="col" className="px-6 py-4">Joined Date</th>
                  <th scope="col" className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800/20 transition-colors">
                    <td className="px-6 py-4 font-semibold text-gray-900 dark:text-zinc-100 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-desktime-green text-white flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                        {emp.firstName[0]}
                        {emp.lastName[0]}
                      </div>
                      <div className="truncate">
                        <p>{emp.firstName} {emp.lastName}</p>
                        <p className="text-xs font-normal text-gray-400">{emp.email}</p>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        emp.role === 'ADMIN'
                          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400'
                          : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                      }`}>
                        <Shield className="w-3.5 h-3.5" />
                        {emp.role}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-medium text-gray-700 dark:text-zinc-300">
                      {emp.team ? emp.team.name : 'No Team'}
                    </td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => toggleStatus(emp)}
                        className="text-gray-400 hover:text-desktime-green transition-all cursor-pointer"
                        title={emp.isActive ? 'Disable User' : 'Enable User'}
                      >
                        {emp.isActive ? (
                          <ToggleRight className="w-9 h-6 text-desktime-green" />
                        ) : (
                          <ToggleLeft className="w-9 h-6 text-gray-300" />
                        )}
                      </button>
                    </td>
                    <td className="px-6 py-4 text-xs font-medium">
                      {new Date(emp.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => {
                            setActiveEmp(emp);
                            setIsPasswordOpen(true);
                          }}
                          className="p-2 text-gray-400 hover:text-amber-500 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                          title="Reset Password"
                        >
                          <Key className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleEditOpen(emp)}
                          className="p-2 text-gray-400 hover:text-blue-500 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                          title="Edit Details"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(emp.id)}
                          className="p-2 text-gray-400 hover:text-rose-500 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                          title="Delete Employee"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-gray-400 dark:text-zinc-500">
                      No employees match your search query.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* CREATE MODAL */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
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
              <div className="grid grid-cols-2 gap-4">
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
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">Initial Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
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
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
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
              <div className="grid grid-cols-2 gap-4">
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
      {isPasswordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">Reset User Password</h3>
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
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">New Password</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  placeholder="At least 6 characters"
                />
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
                  className="py-2.5 px-5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm cursor-pointer shadow-md"
                >
                  Reset Security Key
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
