import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  FolderKanban,
  Plus,
  Edit2,
  Trash2,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  X,
  PlusCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface Task {
  id: string;
  name: string;
  description: string | null;
  status: 'OPEN' | 'COMPLETED';
}

interface Project {
  id: string;
  name: string;
  description: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  tasks: Task[];
}

export const Projects: React.FC = () => {
  const { fetchWithAuth } = useAuth();

  const [projects, setProjects] = useState<Project[]>([]);
  const [expandedProjId, setExpandedProjId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Modals
  const [isProjModalOpen, setIsProjModalOpen] = useState(false);
  const [projModalMode, setProjModalMode] = useState<'create' | 'edit'>('create');
  const [activeProject, setActiveProject] = useState<Project | null>(null);

  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalMode, setTaskModalMode] = useState<'create' | 'edit'>('create');
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  // Form states - Project
  const [projName, setProjName] = useState('');
  const [projDescription, setProjDescription] = useState('');
  const [projStatus, setProjStatus] = useState<'ACTIVE' | 'ARCHIVED'>('ACTIVE');

  // Form states - Task
  const [taskName, setTaskName] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskStatus, setTaskStatus] = useState<'OPEN' | 'COMPLETED'>('OPEN');

  const fetchProjects = async () => {
    setIsLoading(true);
    try {
      const res = await fetchWithAuth('/api/admin/projects');
      if (res.ok) {
        const data = await res.json();
        setProjects(data.projects);
      }
    } catch (err) {
      console.error('Error loading projects', err);
      toast.error('Failed to load projects roster');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  const handleProjSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: projName,
        description: projDescription || undefined,
        status: projStatus,
      };

      let res;
      if (projModalMode === 'create') {
        res = await fetchWithAuth('/api/admin/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        if (!activeProject) return;
        res = await fetchWithAuth(`/api/admin/projects/${activeProject.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Operation failed');

      toast.success(`Project ${projModalMode === 'create' ? 'created' : 'updated'}.`);
      setIsProjModalOpen(false);
      setActiveProject(null);
      setProjName('');
      setProjDescription('');
      setProjStatus('ACTIVE');
      fetchProjects();
    } catch (err: any) {
      toast.error(err.message || 'Error processing project');
    }
  };

  const handleTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;

    try {
      const payload = {
        name: taskName,
        description: taskDescription || undefined,
        status: taskStatus,
      };

      let res;
      if (taskModalMode === 'create') {
        res = await fetchWithAuth(`/api/admin/projects/${activeProject.id}/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        if (!activeTask) return;
        res = await fetchWithAuth(`/api/admin/tasks/${activeTask.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Operation failed');

      toast.success(`Task ${taskModalMode === 'create' ? 'created' : 'updated'}.`);
      setIsTaskModalOpen(false);
      setActiveTask(null);
      setTaskName('');
      setTaskDescription('');
      setTaskStatus('OPEN');
      fetchProjects();
    } catch (err: any) {
      toast.error(err.message || 'Error processing task');
    }
  };

  const toggleTaskStatus = async (task: Task) => {
    try {
      const newStatus = task.status === 'OPEN' ? 'COMPLETED' : 'OPEN';
      const res = await fetchWithAuth(`/api/admin/tasks/${task.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: task.name,
          description: task.description || undefined,
          status: newStatus,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Status toggle failed');

      toast.success(`Task marked as ${newStatus.toLowerCase()}`);
      fetchProjects();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update task status');
    }
  };

  const handleOpenProjCreate = () => {
    setProjModalMode('create');
    setProjName('');
    setProjDescription('');
    setProjStatus('ACTIVE');
    setIsProjModalOpen(true);
  };

  const handleOpenProjEdit = (proj: Project) => {
    setProjModalMode('edit');
    setActiveProject(proj);
    setProjName(proj.name);
    setProjDescription(proj.description || '');
    setProjStatus(proj.status);
    setIsProjModalOpen(true);
  };

  const handleOpenTaskCreate = (proj: Project) => {
    setActiveProject(proj);
    setTaskModalMode('create');
    setTaskName('');
    setTaskDescription('');
    setTaskStatus('OPEN');
    setIsTaskModalOpen(true);
  };

  const handleOpenTaskEdit = (proj: Project, task: Task) => {
    setActiveProject(proj);
    setTaskModalMode('edit');
    setActiveTask(task);
    setTaskName(task.name);
    setTaskDescription(task.description || '');
    setTaskStatus(task.status);
    setIsTaskModalOpen(true);
  };

  const toggleExpandProject = (id: string) => {
    setExpandedProjId(expandedProjId === id ? null : id);
  };

  return (
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Projects & Tasks
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Setup active tracking targets, manage project categories and register tasks.
          </p>
        </div>
        <button
          onClick={handleOpenProjCreate}
          className="flex items-center gap-2 py-3 px-6 rounded-2xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm shadow-md transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Create Project
        </button>
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="flex justify-center items-center py-20 text-gray-500">
          <span className="font-semibold text-sm">Loading project directory...</span>
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((proj) => {
            const isExpanded = expandedProjId === proj.id;
            return (
              <div
                key={proj.id}
                className="bg-white dark:bg-zinc-900 rounded-3xl shadow-lg border border-gray-100 dark:border-zinc-800 overflow-hidden"
              >
                {/* Project Row Header */}
                <div
                  className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-6 gap-4 cursor-pointer hover:bg-gray-50/50 dark:hover:bg-zinc-800/20 transition-all"
                  onClick={() => toggleExpandProject(proj.id)}
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 text-desktime-green flex items-center justify-center flex-shrink-0">
                      <FolderKanban className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-gray-900 dark:text-white text-lg">
                          {proj.name}
                        </h3>
                        <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                          proj.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400'
                            : 'bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-500'
                        }`}>
                          {proj.status}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1 max-w-xl truncate">
                        {proj.description || 'No project description added.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 w-full sm:w-auto justify-end" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => handleOpenTaskCreate(proj)}
                      className="flex items-center gap-1 text-xs font-bold text-desktime-green hover:underline cursor-pointer bg-desktime-lightGreen dark:bg-emerald-950/20 px-3 py-1.5 rounded-xl transition-all"
                    >
                      <PlusCircle className="w-4 h-4" /> Add Task
                    </button>
                    <button
                      onClick={() => handleOpenProjEdit(proj)}
                      className="p-2 text-gray-400 hover:text-blue-500 rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => toggleExpandProject(proj.id)}
                      className="p-2 text-gray-400 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg transition-all"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Nested Task Directory (Expanded) */}
                {isExpanded && (
                  <div className="bg-gray-50/50 dark:bg-zinc-900/50 p-6 border-t border-gray-100 dark:border-zinc-800">
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-4">
                      Tasks list ({proj.tasks.length})
                    </span>

                    <div className="space-y-3">
                      {proj.tasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex items-center justify-between p-4 bg-white dark:bg-zinc-900 rounded-2xl border border-gray-100 dark:border-zinc-800/80 shadow-sm hover:shadow transition-all"
                        >
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => toggleTaskStatus(task)}
                              className="text-gray-400 hover:text-desktime-green transition-colors cursor-pointer"
                            >
                              {task.status === 'COMPLETED' ? (
                                <CheckSquare className="w-5 h-5 text-desktime-green" />
                              ) : (
                                <Square className="w-5 h-5 text-gray-300" />
                              )}
                            </button>
                            <div>
                              <p className={`font-semibold text-sm ${task.status === 'COMPLETED' ? 'line-through text-gray-400' : 'text-gray-900 dark:text-zinc-200'}`}>
                                {task.name}
                              </p>
                              {task.description && (
                                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                                  {task.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleOpenTaskEdit(proj, task)}
                              className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-gray-50 dark:hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
                              title="Edit Task"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}

                      {proj.tasks.length === 0 && (
                        <p className="text-sm text-gray-400 text-center py-4">
                          No tasks have been registered for this project yet.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {projects.length === 0 && (
            <div className="bg-white dark:bg-zinc-900 rounded-3xl p-8 text-center text-gray-400 border border-gray-100 dark:border-zinc-800 flex flex-col items-center gap-2">
              <AlertCircle className="w-8 h-8 text-gray-400" />
              <p>No projects registered in directory. Click "Create Project" to setup a tracking target.</p>
            </div>
          )}
        </div>
      )}

      {/* PROJECT CREATION/EDIT MODAL */}
      {isProjModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                {projModalMode === 'create' ? 'Create Project' : 'Edit Project'}
              </h3>
              <button
                onClick={() => {
                  setIsProjModalOpen(false);
                  setActiveProject(null);
                }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleProjSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  placeholder="e.g. Mobile Application V2"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Description
                </label>
                <textarea
                  value={projDescription}
                  onChange={(e) => setProjDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white h-24 resize-none"
                  placeholder="Clients, project targets or details..."
                />
              </div>

              {projModalMode === 'edit' && (
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                    Status
                  </label>
                  <select
                    value={projStatus}
                    onChange={(e) => setProjStatus(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="ARCHIVED">Archived / Paused</option>
                  </select>
                </div>
              )}

              <div className="flex gap-3 justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsProjModalOpen(false);
                    setActiveProject(null);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-500 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm cursor-pointer shadow-md"
                >
                  {projModalMode === 'create' ? 'Create Project' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TASK CREATION/EDIT MODAL */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                {taskModalMode === 'create' ? 'Create Task' : 'Edit Task'}
              </h3>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1 uppercase font-bold tracking-wider">
                Inside {activeProject?.name}
              </p>
              <button
                onClick={() => {
                  setIsTaskModalOpen(false);
                  setActiveTask(null);
                }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg text-gray-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleTaskSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Task Name
                </label>
                <input
                  type="text"
                  required
                  value={taskName}
                  onChange={(e) => setTaskName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                  placeholder="e.g. Design review"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Description
                </label>
                <textarea
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white h-24 resize-none"
                  placeholder="Task specifications..."
                />
              </div>

              {taskModalMode === 'edit' && (
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                    Status
                  </label>
                  <select
                    value={taskStatus}
                    onChange={(e) => setTaskStatus(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white dark:bg-zinc-900"
                  >
                    <option value="OPEN">Open</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
              )}

              <div className="flex gap-3 justify-end pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setIsTaskModalOpen(false);
                    setActiveTask(null);
                  }}
                  className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-zinc-800 font-bold text-sm text-gray-500 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-5 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm cursor-pointer shadow-md"
                >
                  {taskModalMode === 'create' ? 'Create Task' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
