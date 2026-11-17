import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Settings as SettingsIcon, Save, RefreshCw, Eye, Image, Clock, AppWindow, Key, ShieldCheck, User as UserIcon, Lock, Plus, Trash2, Sparkles, Filter } from 'lucide-react';
import toast from 'react-hot-toast';

interface Team {
  id: string;
  name: string;
}

interface ProductivityRule {
  id: string;
  teamId: string | null;
  appName: string;
  pattern: string | null;
  category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL';
  team?: { id: string; name: string } | null;
}

export const Settings: React.FC = () => {
  const { user, fetchWithAuth, changePassword } = useAuth();

  // Password change states
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Settings form states (Admin)
  const [companyName, setCompanyName] = useState('');
  const [workStartHour, setWorkStartHour] = useState('09:00');
  const [workEndHour, setWorkEndHour] = useState('18:00');
  const [trackingInterval, setTrackingInterval] = useState(10);
  const [idleThreshold, setIdleThreshold] = useState(300);
  const [allowScreenshots, setAllowScreenshots] = useState(true);
  const [screenshotInterval, setScreenshotInterval] = useState(600);
  const [screenshotBlur, setScreenshotBlur] = useState(true);
  const [trackApps, setTrackApps] = useState(true);

  // Productivity Rules states (Admin)
  const [teams, setTeams] = useState<Team[]>([]);
  const [rules, setRules] = useState<ProductivityRule[]>([]);
  const [selectedRuleTeam, setSelectedRuleTeam] = useState<string>('all');
  const [newAppName, setNewAppName] = useState('');
  const [newPattern, setNewPattern] = useState('');
  const [newCategory, setNewCategory] = useState<'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL'>('PRODUCTIVE');
  const [newRuleTeamId, setNewRuleTeamId] = useState<string>('');
  const [isSavingRule, setIsSavingRule] = useState(false);

  const [isLoading, setIsLoading] = useState(user?.role === 'ADMIN');
  const [isSaving, setIsSaving] = useState(false);

  const fetchRules = async () => {
    if (user?.role !== 'ADMIN') return;
    try {
      const res = await fetchWithAuth('/api/admin/productivity-rules');
      if (res.ok) {
        const data = await res.json();
        setRules(data.rules || []);
      }
    } catch (err) {
      console.error('Failed to load rules', err);
    }
  };

  const fetchSettings = async () => {
    if (user?.role !== 'ADMIN') {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [settingsRes, teamsRes, rulesRes] = await Promise.all([
        fetchWithAuth('/api/admin/settings'),
        fetchWithAuth('/api/admin/teams'),
        fetchWithAuth('/api/admin/productivity-rules'),
      ]);

      if (settingsRes.ok) {
        const data = await settingsRes.json();
        if (data.settings) {
          const s = data.settings;
          setCompanyName(s.companyName);
          setWorkStartHour(s.workStartHour);
          setWorkEndHour(s.workEndHour);
          setTrackingInterval(s.trackingInterval);
          setIdleThreshold(s.idleThreshold);
          setAllowScreenshots(s.allowScreenshots);
          setScreenshotInterval(s.screenshotInterval);
          setScreenshotBlur(s.screenshotBlur);
          setTrackApps(s.trackApps);
        }
      }

      if (teamsRes.ok) {
        const teamsData = await teamsRes.json();
        setTeams(teamsData.teams || []);
      }

      if (rulesRes.ok) {
        const rulesData = await rulesRes.json();
        setRules(rulesData.rules || []);
      }
    } catch (err) {
      console.error('Error fetching global settings', err);
      toast.error('Failed to load tracking parameters');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, [user?.role]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAppName.trim()) {
      toast.error('Please enter an application or website name');
      return;
    }
    setIsSavingRule(true);
    try {
      const res = await fetchWithAuth('/api/admin/productivity-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamId: newRuleTeamId ? newRuleTeamId : null,
          appName: newAppName.trim(),
          pattern: newPattern.trim() || undefined,
          category: newCategory,
        }),
      });

      if (!res.ok) throw new Error('Failed to save rule');
      toast.success('Productivity rule saved');
      setNewAppName('');
      setNewPattern('');
      fetchRules();
    } catch (err: any) {
      toast.error(err.message || 'Error saving rule');
    } finally {
      setIsSavingRule(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      const res = await fetchWithAuth(`/api/admin/productivity-rules/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete rule');
      toast.success('Rule removed');
      fetchRules();
    } catch (err: any) {
      toast.error(err.message || 'Error deleting rule');
    }
  };

  const handleSeedPresets = async () => {
    try {
      const res = await fetchWithAuth('/api/admin/productivity-rules/seed-presets', {
        method: 'POST',
      });
      if (!res.ok) throw new Error('Failed to initialize presets');
      toast.success('Department and global presets initialized!');
      fetchRules();
    } catch (err: any) {
      toast.error(err.message || 'Error initializing presets');
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Please enter your current password');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match');
      return;
    }

    setIsChangingPassword(true);
    try {
      await changePassword(newPassword, currentPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update password');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const res = await fetchWithAuth('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName,
          workStartHour,
          workEndHour,
          trackingInterval: Number(trackingInterval),
          idleThreshold: Number(idleThreshold),
          allowScreenshots,
          screenshotInterval: Number(screenshotInterval),
          screenshotBlur,
          trackApps,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Saving failed');

      toast.success('Global company settings saved successfully.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update company parameters');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8 p-1 sm:p-4 max-w-5xl">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
          Settings & Preferences
        </h1>
        <p className="text-gray-500 dark:text-zinc-400 mt-1">
          Manage your personal credentials, account security, and organizational configurations.
        </p>
      </div>

      {/* CARD 1: My Profile & Password Security (All Users) */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
        <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-desktime-green" /> Account & Password Security
        </h3>

        {/* Profile Details Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-2xl bg-gray-50 dark:bg-zinc-950/60 border border-gray-100 dark:border-zinc-800/80 mb-6 gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-desktime-green text-white flex items-center justify-center font-bold text-base uppercase shadow-md shadow-desktime-green/20">
              {user?.firstName?.[0]}{user?.lastName?.[0]}
            </div>
            <div>
              <h4 className="font-bold text-gray-900 dark:text-white text-base">
                {user?.firstName} {user?.lastName}
              </h4>
              <p className="text-xs text-gray-400 dark:text-zinc-400">{user?.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-desktime-green border border-emerald-200 dark:border-emerald-900/40">
              {user?.role}
            </span>
            {user?.team && (
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-900/40">
                {user.team.name}
              </span>
            )}
          </div>
        </div>

        {/* Password Change Form */}
        <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-xl">
          <div className="border-t border-gray-100 dark:border-zinc-800/80 pt-4">
            <h4 className="text-sm font-bold text-gray-800 dark:text-zinc-200 mb-1 flex items-center gap-1.5">
              <Key className="w-4 h-4 text-amber-500" /> Change Password
            </h4>
            <p className="text-xs text-gray-400 dark:text-zinc-400 mb-4">
              Enter your current credentials followed by your new password.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
              Current Password
            </label>
            <div className="relative">
              <input
                type="password"
                required
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-desktime-green outline-none"
              />
              <Key className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
                New Password
              </label>
              <div className="relative">
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-desktime-green outline-none"
                />
                <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-desktime-green outline-none"
                />
                <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-start">
            <button
              type="submit"
              disabled={isChangingPassword}
              className="py-2.5 px-5 rounded-xl bg-gray-900 hover:bg-black dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-900 text-white font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2"
            >
              <Key className="w-3.5 h-3.5 text-desktime-green" />
              {isChangingPassword ? 'Updating Password...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>

      {user?.role === 'ADMIN' && (
        <>
          {isLoading ? (
        <div className="flex justify-center items-center py-20 text-gray-500">
          <span className="font-semibold text-sm">Loading config parameters...</span>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-8 max-w-4xl">
          {/* Card: Company Details */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
              <SettingsIcon className="w-5 h-5 text-desktime-green" /> Company Profile
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Company Name
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Card: Work hours */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
              <Clock className="w-5 h-5 text-desktime-green" /> Core Work Hours
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Work Day Starts At
                </label>
                <input
                  type="text"
                  required
                  pattern="^([01]\d|2[0-3]):([0-5]\d)$"
                  placeholder="HH:MM"
                  value={workStartHour}
                  onChange={(e) => setWorkStartHour(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
                <span className="text-[10px] text-gray-400 mt-1 block">Specify in 24h format (e.g. 09:00)</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Work Day Ends At
                </label>
                <input
                  type="text"
                  required
                  pattern="^([01]\d|2[0-3]):([0-5]\d)$"
                  placeholder="HH:MM"
                  value={workEndHour}
                  onChange={(e) => setWorkEndHour(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
                <span className="text-[10px] text-gray-400 mt-1 block">Specify in 24h format (e.g. 18:00)</span>
              </div>
            </div>
          </div>

          {/* Card: Time Tracking Resolution */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-desktime-green" /> Tracking Resolves
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Client Heatbeat Sync Interval (Seconds)
                </label>
                <input
                  type="number"
                  required
                  min={5}
                  value={trackingInterval}
                  onChange={(e) => setTrackingInterval(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                  Inactivity Timeout Threshold (Seconds)
                </label>
                <input
                  type="number"
                  required
                  min={60}
                  value={idleThreshold}
                  onChange={(e) => setIdleThreshold(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white"
                />
                <span className="text-[10px] text-gray-400 mt-1 block">Duration of client input inactivity before entering IDLE status (e.g. 300)</span>
              </div>
            </div>
          </div>

          {/* Card: Screenshots & App tracking policies */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-6 flex items-center gap-2">
              <Image className="w-5 h-5 text-desktime-green" /> Captures & Application Logging
            </h3>

            <div className="space-y-6">
              {/* Allow screenshots */}
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-semibold text-sm text-gray-900 dark:text-zinc-200">Enable Desktop Screen Captures</h4>
                  <p className="text-xs text-gray-400 mt-0.5">Captures desktop snaps at intervals when employee client runs.</p>
                </div>
                <input
                  type="checkbox"
                  checked={allowScreenshots}
                  onChange={(e) => setAllowScreenshots(e.target.checked)}
                  className="w-5 h-5 rounded text-desktime-green focus:ring-desktime-green border-gray-300 dark:border-zinc-800"
                />
              </div>

              {/* Blur screenshots */}
              {allowScreenshots && (
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold text-sm text-gray-900 dark:text-zinc-200">Force Blurred Captures</h4>
                    <p className="text-xs text-gray-400 mt-0.5">Blurs screenshot uploads on the server before storage to preserve employee privacy.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={screenshotBlur}
                    onChange={(e) => setScreenshotBlur(e.target.checked)}
                    className="w-5 h-5 rounded text-desktime-green focus:ring-desktime-green border-gray-300 dark:border-zinc-800"
                  />
                </div>
              )}

              {/* Screenshot Interval */}
              {allowScreenshots && (
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase mb-2">
                    Screenshot Frequency (Seconds)
                  </label>
                  <input
                    type="number"
                    required
                    min={60}
                    value={screenshotInterval}
                    onChange={(e) => setScreenshotInterval(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 bg-transparent focus:ring-2 focus:ring-desktime-green outline-none dark:text-white max-w-xs"
                  />
                </div>
              )}

              <hr className="border-gray-100 dark:border-zinc-800" />

              {/* Track apps */}
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-semibold text-sm text-gray-900 dark:text-zinc-200">Track Processes & Visited Domains</h4>
                  <p className="text-xs text-gray-400 mt-0.5">Allow client agents to capture active window titles, executables and websites.</p>
                </div>
                <input
                  type="checkbox"
                  checked={trackApps}
                  onChange={(e) => setTrackApps(e.target.checked)}
                  className="w-5 h-5 rounded text-desktime-green focus:ring-desktime-green border-gray-300 dark:border-zinc-800"
                />
              </div>
            </div>
          </div>

          {/* Form Actions */}
          <div className="flex justify-end gap-3 pt-4">
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center justify-center py-3 px-6 rounded-2xl bg-desktime-green hover:bg-desktime-darkGreen text-white font-bold text-sm shadow-md transition-all gap-2 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" /> {isSaving ? 'Saving Configurations...' : 'Save Configuration Parameters'}
            </button>
          </div>
        </form>
      )}

      {/* CARD 3: Department-Based Productivity Rules (Admin Only) */}
      {user?.role === 'ADMIN' && (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <AppWindow className="w-5 h-5 text-desktime-green" /> Department Productivity Rules
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                Customize which applications & sites are counted as Productive or Unproductive for each team (e.g. Naukri is Productive for HR, but Unproductive for Tech).
              </p>
            </div>

            <button
              type="button"
              onClick={handleSeedPresets}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300 border border-emerald-500/20 hover:bg-emerald-100 text-xs font-bold transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-emerald-600" /> Initialize Standard Presets
            </button>
          </div>

          {/* Filter by Department */}
          <div className="flex items-center gap-2 flex-wrap pt-2">
            <span className="text-xs font-bold uppercase text-gray-400 dark:text-zinc-500 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> Department:
            </span>
            <button
              type="button"
              onClick={() => setSelectedRuleTeam('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedRuleTeam === 'all'
                  ? 'bg-gray-900 text-white dark:bg-white dark:text-black'
                  : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400 hover:bg-gray-200'
              }`}
            >
              All Rules ({rules.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedRuleTeam('global')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedRuleTeam === 'global'
                  ? 'bg-gray-900 text-white dark:bg-white dark:text-black'
                  : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400 hover:bg-gray-200'
              }`}
            >
              🌐 Global Company Default
            </button>
            {teams.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedRuleTeam(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  selectedRuleTeam === t.id
                    ? 'bg-gray-900 text-white dark:bg-white dark:text-black'
                    : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400 hover:bg-gray-200'
                }`}
              >
                🏢 {t.name}
              </button>
            ))}
          </div>

          {/* Add Rule Form */}
          <form onSubmit={handleAddRule} className="p-4 rounded-2xl bg-gray-50/70 dark:bg-zinc-800/40 border border-gray-200/80 dark:border-zinc-800 flex flex-col md:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Application / Domain Name</label>
              <input
                type="text"
                placeholder="e.g. Naukri, LinkedIn, VS Code, Instagram"
                value={newAppName}
                onChange={(e) => setNewAppName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-desktime-green"
              />
            </div>

            <div className="w-full md:w-44">
              <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Target Department</label>
              <select
                value={newRuleTeamId}
                onChange={(e) => setNewRuleTeamId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-desktime-green"
              >
                <option value="">🌐 Global Default</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>🏢 {t.name}</option>
                ))}
              </select>
            </div>

            <div className="w-full md:w-36">
              <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Productivity</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-desktime-green font-semibold"
              >
                <option value="PRODUCTIVE">🟢 Productive</option>
                <option value="NEUTRAL">🟡 Neutral</option>
                <option value="UNPRODUCTIVE">🔴 Unproductive</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSavingRule}
              className="w-full md:w-auto px-4 py-2 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow transition-all cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" /> Add Rule
            </button>
          </form>

          {/* Rules Table */}
          <div className="overflow-x-auto rounded-2xl border border-gray-100 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 dark:bg-zinc-800/60 text-gray-500 uppercase font-bold">
                <tr>
                  <th className="px-4 py-3">App / Site</th>
                  <th className="px-4 py-3">Applies To</th>
                  <th className="px-4 py-3">Classification</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800 text-gray-800 dark:text-zinc-200">
                {rules
                  .filter((r) => {
                    if (selectedRuleTeam === 'all') return true;
                    if (selectedRuleTeam === 'global') return !r.teamId;
                    return r.teamId === selectedRuleTeam;
                  })
                  .map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50/50 dark:hover:bg-zinc-800/30 transition-colors">
                      <td className="px-4 py-2.5 font-bold">{r.appName}</td>
                      <td className="px-4 py-2.5">
                        {r.team ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300 border border-blue-500/20">
                            🏢 {r.team.name}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300">
                            🌐 Company Global
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            r.category === 'PRODUCTIVE'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : r.category === 'UNPRODUCTIVE'
                              ? 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {r.category === 'PRODUCTIVE' ? '🟢 Productive' : r.category === 'UNPRODUCTIVE' ? '🔴 Unproductive' : '🟡 Neutral'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(r.id)}
                          className="text-gray-400 hover:text-red-500 p-1 rounded transition-colors cursor-pointer"
                          title="Delete rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                {rules.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-6 text-gray-400">
                      No custom rules configured yet. Click "Initialize Standard Presets" above to auto-load recommended defaults!
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
