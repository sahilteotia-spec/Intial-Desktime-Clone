import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  FolderGit2,
  Plus,
  Edit2,
  Trash2,
  User,
  Users,
  AlertCircle,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface Employee {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface Team {
  id: string;
  name: string;
  description: string | null;
  managerId: string | null;
  manager: { id: string; firstName: string; lastName: string } | null;
  members: { id: string }[];
}

export const Teams: React.FC = () => {
  const { fetchWithAuth } = useAuth();

  const [teams, setTeams] = useState<Team[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modal Control
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [activeTeam, setActiveTeam] = useState<Team | null>(null);

  // Form input states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [managerId, setManagerId] = useState('');

  const fetchTeamsAndEmployees = async () => {
    setIsLoading(true);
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
        setEmployees(data.users);
      }
    } catch (err) {
      console.error('Error fetching teams data', err);
      toast.error('Failed to load department lists');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTeamsAndEmployees();
  }, []);

  const handleOpenCreate = () => {
    setModalMode('create');
    setName('');
    setDescription('');
    setManagerId('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (team: Team) => {
    setModalMode('edit');
    setActiveTeam(team);
    setName(team.name);
    setDescription(team.description || '');
    setManagerId(team.managerId || '');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name,
        description: description || undefined,
        managerId: managerId || null,
      };

      let res;
      if (modalMode === 'create') {
        res = await fetchWithAuth('/api/admin/teams', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        if (!activeTeam) return;
        res = await fetchWithAuth(`/api/admin/teams/${activeTeam.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Operation failed');

      toast.success(`Team ${modalMode === 'create' ? 'created' : 'updated'} successfully.`);
      setIsModalOpen(false);
      setActiveTeam(null);
      setName('');
      setDescription('');
      setManagerId('');
      fetchTeamsAndEmployees();
    } catch (err: any) {
      toast.error(err.message || 'Error executing request');
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this team? Members will not be deleted but they will have no assigned team.')) return;

    try {
      const res = await fetchWithAuth(`/api/admin/teams/${id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Deletion failed');

      toast.success('Team deleted.');
      fetchTeamsAndEmployees();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete team');
    }
  };

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Teams & Departments
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Organize users into company directories, assign team managers and view rosters.
          </p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="flex items-center gap-2 py-3 px-6 rounded-2xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm shadow-md transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Create Team
        </button>
      </div>

      {/* Teams Grid */}
      {isLoading ? (
        <div className="flex justify-center items-center py-20 text-gray-500">
          <span className="font-semibold text-sm">Loading company directories...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {teams.map((t) => (
            <div
              key={t.id}
              className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 text-desktime-green flex items-center justify-center">
                      <FolderGit2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-lg leading-tight">
                        {t.name}
                      </h3>
                      <span className="text-xs text-gray-400">
                        {t.members ? t.members.length : 0} members assigned
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-sm text-gray-500 dark:text-zinc-400 mb-6 min-h-[40px]">
                  {t.description || 'No department details provided.'}
                </p>

                <div className="border-t border-gray-100 dark:border-zinc-800 pt-4 mt-4">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
                    Manager
                  </span>
                  <div className="flex items-center gap-2 mt-2">
                    <User className="w-4 h-4 text-desktime-green" />
                    <span className="text-sm font-semibold text-gray-700 dark:text-zinc-300">
                      {t.manager ? `${t.manager.firstName} ${t.manager.lastName}` : 'No Manager assigned'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-gray-100 dark:border-zinc-800 pt-4 mt-6">
                <button
                  onClick={() => handleOpenEdit(t)}
                  className="p-2 text-gray-400 hover:text-blue-500 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                  title="Edit Team"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDelete(t.id)}
                  className="p-2 text-gray-400 hover:text-rose-500 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                  title="Delete Team"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}

          {teams.length === 0 && (
            <div className="col-span-full bg-white dark:bg-zinc-900 rounded-3xl p-8 text-center text-gray-400 border border-gray-100 dark:border-zinc-800 flex flex-col items-center gap-2">
              <AlertCircle className="w-8 h-8 text-gray-400" />
              <p>No teams established yet. Click "Create Team" to define dynamic departmental groups.</p>
            </div>
          )}
        </div>
      )}

      {/* CREATE/EDIT MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                {modalMode === 'create' ? 'Create Team' : 'Edit Team'}
              </h3>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setActiveTeam(null);
                }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Team Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  placeholder="e.g. Frontend Engineering"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white h-24 resize-none"
                  placeholder="Team roles and specifications..."
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Team Manager
                </label>
                <select
                  value={managerId}
                  onChange={(e) => setManagerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                >
                  <option value="">No Manager Assigned</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-3 justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setActiveTeam(null);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-500 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm cursor-pointer shadow-md"
                >
                  {modalMode === 'create' ? 'Create Team' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
