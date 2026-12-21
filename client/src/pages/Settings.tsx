import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Settings as SettingsIcon, Save, RefreshCw, Eye, Image, Clock, AppWindow, Key, ShieldCheck, User as UserIcon, Lock, Plus, Trash2, Sparkles, Filter, Compass, Zap, Check, Search, Download, CheckCircle2, AlertTriangle, Laptop, Megaphone, Send, Bell } from 'lucide-react';
import toast from 'react-hot-toast';
import { isVersionGte } from '../utils/version';

interface Team {
  id: string;
  name: string;
}

interface AdminUserVersion {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  team: { name: string } | null;
  desktopInstalled: boolean;
  desktopAppVersion?: string | null;
  lastDesktopPing?: string | null;
  desktopStatus?: string | null;
}

interface ProductivityRule {
  id: string;
  teamId: string | null;
  appName: string;
  pattern: string | null;
  category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL';
  team?: { id: string; name: string } | null;
}

interface DiscoveredApp {
  appName: string;
  totalDuration: number;
  activityCount: number;
  hasCustomRule: boolean;
  currentCategory: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL';
  isSmartDictMatch: boolean;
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
  const [discoveredApps, setDiscoveredApps] = useState<DiscoveredApp[]>([]);
  const [activeRulesTab, setActiveRulesTab] = useState<'custom' | 'discovered'>('custom');
  const [discoveredSearch, setDiscoveredSearch] = useState('');
  const [isLoadingDiscovered, setIsLoadingDiscovered] = useState(false);
  const [selectedRuleTeam, setSelectedRuleTeam] = useState<string>('all');
  const [newAppName, setNewAppName] = useState('');
  const [newPattern, setNewPattern] = useState('');
  const [newCategory, setNewCategory] = useState<'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL'>('PRODUCTIVE');
  const [newRuleTeamId, setNewRuleTeamId] = useState<string>('');
  const [isSavingRule, setIsSavingRule] = useState(false);

  const [appUsers, setAppUsers] = useState<AdminUserVersion[]>([]);
  const [latestVersion, setLatestVersion] = useState('1.0.12');
  const [isLoading, setIsLoading] = useState(user?.role === 'ADMIN');
  const [isSaving, setIsSaving] = useState(false);

  // Global Notification Banner & Force Update states (Admin)
  const [bannerIsActive, setBannerIsActive] = useState(false);
  const [bannerTitle, setBannerTitle] = useState('SR TRACK Update Available');
  const [bannerMessage, setBannerMessage] = useState('Your system is running on a previous version of SR TRACK. Click here to update to the latest version.');
  const [bannerActionLabel, setBannerActionLabel] = useState('Click Here to Update');
  const [bannerActionUrl, setBannerActionUrl] = useState('https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe');
  const [bannerSeverity, setBannerSeverity] = useState<'warning' | 'info' | 'success' | 'danger'>('warning');
  const [bannerAudience, setBannerAudience] = useState<'ALL' | 'OUTDATED_DESKTOP'>('OUTDATED_DESKTOP');
  const [bannerTargetVersion, setBannerTargetVersion] = useState('1.0.12');
  const [bannerSendDesktopPopup, setBannerSendDesktopPopup] = useState(true);
  const [isSavingBanner, setIsSavingBanner] = useState(false);
  const [isForcingUpdate, setIsForcingUpdate] = useState(false);

  const formatSecToHours = (sec: number) => {
    if (!sec || sec < 60) return `${sec || 0}s`;
    const mins = Math.floor(sec / 60);
    if (mins < 60) return `${mins}m`;
    const hours = (mins / 60).toFixed(1);
    return `${hours}h`;
  };

  const fetchDiscoveredApps = async () => {
    if (user?.role !== 'ADMIN') return;
    setIsLoadingDiscovered(true);
    try {
      const res = await fetchWithAuth('/api/admin/productivity-rules/discovered');
      if (res.ok) {
        const data = await res.json();
        setDiscoveredApps(data.discovered || []);
      }
    } catch (err) {
      console.error('Failed to load discovered apps', err);
    } finally {
      setIsLoadingDiscovered(false);
    }
  };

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

  const fetchSettings = async (retryCount = 0) => {
    if (user?.role !== 'ADMIN') {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [settingsRes, teamsRes, rulesRes, discoveredRes, usersRes, bannerRes] = await Promise.all([
        fetchWithAuth('/api/admin/settings').catch(() => null),
        fetchWithAuth('/api/admin/teams').catch(() => null),
        fetchWithAuth('/api/admin/productivity-rules').catch(() => null),
        fetchWithAuth('/api/admin/productivity-rules/discovered').catch(() => null),
        fetchWithAuth('/api/admin/users').catch(() => null),
        fetchWithAuth('/api/admin/banner').catch(() => null),
      ]);

      if (settingsRes && settingsRes.ok) {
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

      if (teamsRes && teamsRes.ok) {
        const teamsData = await teamsRes.json();
        setTeams(teamsData.teams || []);
      }

      if (rulesRes && rulesRes.ok) {
        const rulesData = await rulesRes.json();
        setRules(rulesData.rules || []);
      }

      if (discoveredRes && discoveredRes.ok) {
        const discData = await discoveredRes.json();
        setDiscoveredApps(discData.discovered || []);
      }

      let loadedUsers = false;
      if (usersRes && usersRes.ok) {
        const uData = await usersRes.json();
        if (uData.users) {
          setAppUsers(uData.users || []);
          loadedUsers = true;
        }
      }

      if (bannerRes && bannerRes.ok) {
        const bData = await bannerRes.json();
        if (bData.banner) {
          setBannerIsActive(Boolean(bData.banner.isActive));
          setBannerTitle(bData.banner.title || '');
          setBannerMessage(bData.banner.message || '');
          setBannerActionLabel(bData.banner.actionLabel || '');
          setBannerActionUrl(bData.banner.actionUrl || '');
          setBannerSeverity(bData.banner.severity || 'warning');
          setBannerAudience(bData.banner.targetAudience || 'OUTDATED_DESKTOP');
          setBannerTargetVersion(bData.banner.targetVersion || bData.latestDesktopVersion || latestVersion);
          setBannerSendDesktopPopup(bData.banner.sendDesktopNotification !== false);
        }
      }

      try {
        const vRes = await fetch(`/updates/latest.yml?t=${Date.now()}`, { cache: 'no-store' });
        if (vRes.ok) {
          const txt = await vRes.text();
          const match = txt.match(/version:\s*([0-9.]+)/i);
          if (match && match[1]) {
            setLatestVersion(match[1]);
          }
        }
      } catch (e) {}

      if (!loadedUsers && retryCount === 0) {
        setTimeout(() => fetchSettings(1), 1200);
      }
    } catch (err) {
      console.error('Error fetching global settings', err);
      if (retryCount === 0) {
        setTimeout(() => fetchSettings(1), 1200);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, [user?.role]);

  const applyOutdatedUpdatePreset = () => {
    setBannerTitle(`SR TRACK Update Available (v${latestVersion})`);
    setBannerMessage(`Your system is running on a previous version of SR TRACK. Click here to update to v${latestVersion}.`);
    setBannerActionLabel('Click Here to Update');
    setBannerActionUrl('https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe');
    setBannerSeverity('warning');
    setBannerAudience('OUTDATED_DESKTOP');
    setBannerTargetVersion(latestVersion);
    setBannerSendDesktopPopup(true);
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerTitle.trim() || !bannerMessage.trim()) {
      toast.error('Please enter both a notification title and message.');
      return;
    }
    setIsSavingBanner(true);
    try {
      const res = await fetchWithAuth('/api/admin/banner', {
        method: 'PUT',
        body: JSON.stringify({
          title: bannerTitle.trim(),
          message: bannerMessage.trim(),
          actionLabel: bannerActionLabel.trim() || undefined,
          actionUrl: bannerActionUrl.trim() || undefined,
          severity: bannerSeverity,
          targetAudience: bannerAudience,
          targetVersion: bannerAudience === 'OUTDATED_DESKTOP' ? (bannerTargetVersion.trim() || latestVersion) : undefined,
          sendDesktopNotification: bannerSendDesktopPopup,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to publish notification banner');
      setBannerIsActive(true);
      toast.success('Notification banner published to employees!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to publish banner');
    } finally {
      setIsSavingBanner(false);
    }
  };

  const handleClearBanner = async () => {
    setIsSavingBanner(true);
    try {
      const res = await fetchWithAuth('/api/admin/banner', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to clear banner');
      setBannerIsActive(false);
      toast.success('Active notification banner cleared.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to clear banner');
    } finally {
      setIsSavingBanner(false);
    }
  };

  const handleForceUpdate = async (targetUserId?: string, employeeName?: string) => {
    setIsForcingUpdate(true);
    try {
      const res = await fetchWithAuth('/api/admin/desktop/force-update', {
        method: 'POST',
        body: JSON.stringify({
          userId: targetUserId || null,
          targetVersion: latestVersion,
          alsoBroadcastBanner: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to trigger force update');
      if (data.banner) {
        setBannerIsActive(true);
        setBannerTitle(data.banner.title);
        setBannerMessage(data.banner.message);
        setBannerActionLabel(data.banner.actionLabel || 'Click Here to Update');
        setBannerActionUrl(data.banner.actionUrl || 'https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe');
        setBannerSeverity('warning');
        setBannerAudience('OUTDATED_DESKTOP');
        setBannerTargetVersion(latestVersion);
        setBannerSendDesktopPopup(true);
      }
      toast.success(
        targetUserId
          ? `Force update & notification pushed to ${employeeName || 'employee'} for v${latestVersion}!`
          : `Force update & update banner pushed to all outdated workstations (v${latestVersion})!`
      );
    } catch (err: any) {
      toast.error(err.message || 'Failed to dispatch force update');
    } finally {
      setIsForcingUpdate(false);
    }
  };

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

  const handleClassifyApp = async (
    appName: string,
    category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL',
    teamId: string | null = null
  ) => {
    try {
      const res = await fetchWithAuth('/api/admin/productivity-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appName: appName.trim(),
          category,
          teamId,
        }),
      });

      if (!res.ok) throw new Error('Failed to classify application');
      toast.success(`"${appName}" set to ${category.toLowerCase()}`);
      await Promise.all([fetchRules(), fetchDiscoveredApps()]);
    } catch (err: any) {
      toast.error(err.message || 'Error updating classification');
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

      {/* CARD 3: Productivity Intelligence & Categorization (Admin Only) */}
      {user?.role === 'ADMIN' && (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <AppWindow className="w-5 h-5 text-desktime-green" /> Productivity Intelligence & Rules
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                Autonomous classification engine, department policies, and 1-click classification of discovered software.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={fetchDiscoveredApps}
                disabled={isLoadingDiscovered}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-200 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDiscovered ? 'animate-spin' : ''}`} /> Refresh Apps
              </button>
              <button
                type="button"
                onClick={handleSeedPresets}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300 border border-emerald-500/20 hover:bg-emerald-100 text-xs font-bold transition-all cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" /> Standard Presets
              </button>
            </div>
          </div>

          {/* Autonomous Engine Badge Banner */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50/80 to-teal-50/40 dark:from-emerald-950/20 dark:to-teal-950/10 border border-emerald-500/20 flex items-start gap-3">
            <div className="p-2 rounded-xl bg-emerald-500 text-white shrink-0 mt-0.5">
              <Zap className="w-4 h-4" />
            </div>
            <div className="text-xs">
              <h4 className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                Autonomous Productivity Engine Active
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                  100+ Built-in Apps
                </span>
              </h4>
              <p className="text-emerald-800/80 dark:text-emerald-300/80 mt-1 leading-relaxed">
                Standard engineering, office, collaboration, and design tools (VS Code, GitHub, Teams, Slack, Notion, Jira, Figma, etc.) are automatically classified without manual setup. Unclassified software during tracked work hours defaults to <strong>Productive</strong> so employees are never unfairly penalized. You can customize any rule below or 1-click classify apps from your team's live activity inbox.
              </p>
            </div>
          </div>

          {/* Mode Tabs: Custom Rules vs Discovered Apps */}
          <div className="flex items-center gap-2 border-b border-gray-100 dark:border-zinc-800 pb-3">
            <button
              type="button"
              onClick={() => setActiveRulesTab('custom')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeRulesTab === 'custom'
                  ? 'bg-desktime-green text-white shadow'
                  : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400 hover:bg-gray-200'
              }`}
            >
              <AppWindow className="w-3.5 h-3.5" /> Department Rules ({rules.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveRulesTab('discovered')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeRulesTab === 'discovered'
                  ? 'bg-desktime-green text-white shadow'
                  : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400 hover:bg-gray-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5" /> Discovered Apps Inbox
              {discoveredApps.length > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  activeRulesTab === 'discovered' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                }`}>
                  {discoveredApps.length}
                </span>
              )}
            </button>
          </div>

          {activeRulesTab === 'custom' ? (
            <>
              {/* Filter by Department */}
              <div className="flex items-center gap-2 flex-wrap">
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
                          No custom rules configured yet. Click "Standard Presets" above to auto-load recommended defaults!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            /* Discovered Apps Inbox Tab */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search discovered apps..."
                    value={discoveredSearch}
                    onChange={(e) => setDiscoveredSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-800/40 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-desktime-green"
                  />
                </div>
                <div className="text-xs text-gray-500 dark:text-zinc-400">
                  Showing software active across the team in the last 30 days
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-gray-100 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 dark:bg-zinc-800/60 text-gray-500 uppercase font-bold">
                    <tr>
                      <th className="px-4 py-3">Discovered Software</th>
                      <th className="px-4 py-3">30-Day Usage</th>
                      <th className="px-4 py-3">Log Count</th>
                      <th className="px-4 py-3">System Evaluation</th>
                      <th className="px-4 py-3 text-right">1-Click Categorization</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-zinc-800 text-gray-800 dark:text-zinc-200">
                    {discoveredApps
                      .filter((app) =>
                        app.appName.toLowerCase().includes(discoveredSearch.toLowerCase().trim())
                      )
                      .map((app) => (
                        <tr key={app.appName} className="hover:bg-gray-50/50 dark:hover:bg-zinc-800/30 transition-colors">
                          <td className="px-4 py-3">
                            <div className="font-bold text-gray-900 dark:text-white">{app.appName}</div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-gray-700 dark:text-zinc-300">
                            {formatSecToHours(app.totalDuration)}
                          </td>
                          <td className="px-4 py-3 text-gray-500 dark:text-zinc-400">
                            {app.activityCount} logs
                          </td>
                          <td className="px-4 py-3">
                            {app.hasCustomRule ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                                <Check className="w-3 h-3" /> Custom Rule ({app.currentCategory})
                              </span>
                            ) : app.isSmartDictMatch ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                                <Zap className="w-3 h-3" /> Smart Dictionary ({app.currentCategory})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300">
                                🟢 Productive (Fallback)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleClassifyApp(app.appName, 'PRODUCTIVE')}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                  app.currentCategory === 'PRODUCTIVE' && app.hasCustomRule
                                    ? 'bg-emerald-600 text-white shadow-sm'
                                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300'
                                }`}
                                title="Mark as Productive company-wide"
                              >
                                🟢 Productive
                              </button>
                              <button
                                type="button"
                                onClick={() => handleClassifyApp(app.appName, 'NEUTRAL')}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                  app.currentCategory === 'NEUTRAL' && app.hasCustomRule
                                    ? 'bg-amber-600 text-white shadow-sm'
                                    : 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300'
                                }`}
                                title="Mark as Neutral company-wide"
                              >
                                🟡 Neutral
                              </button>
                              <button
                                type="button"
                                onClick={() => handleClassifyApp(app.appName, 'UNPRODUCTIVE')}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                  app.currentCategory === 'UNPRODUCTIVE' && app.hasCustomRule
                                    ? 'bg-red-600 text-white shadow-sm'
                                    : 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300'
                                }`}
                                title="Mark as Unproductive company-wide"
                              >
                                🔴 Unproductive
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    {discoveredApps.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center py-8 text-gray-400">
                          No software activities discovered yet in the last 30 days. As employees work with SR TRACK, newly used applications will appear here for 1-click classification!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CARD 4: Private Desktop Tracker Telemetry & Version Rollout (Admin Only) */}
      {user?.role === 'ADMIN' && (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Laptop className="w-5 h-5 text-desktime-green" /> Desktop Tracker App Versions & Rollout
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                Private administrative rollout monitor showing installed desktop client versions across employee workstations.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleForceUpdate()}
                disabled={isForcingUpdate}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow transition-all cursor-pointer disabled:opacity-50"
                title="Trigger immediate silent auto-update on v1.0.12+ clients and send an update popup banner to older versions"
              >
                <Zap className="w-3.5 h-3.5" /> {isForcingUpdate ? 'Dispatching...' : 'Force Update All Outdated'}
              </button>
              <a
                href="https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300 border border-emerald-500/20 hover:bg-emerald-100 text-xs font-bold transition-all"
                download
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" /> Windows (.exe)
              </a>
              <a
                href="https://steadyrabbit.duckdns.org/updates/SR-TRACK.deb"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300 border border-sky-500/20 hover:bg-sky-100 text-xs font-bold transition-all"
                download
                title="Ubuntu / Debian Installer (.deb — double-click to install into Applications menu)"
              >
                <Download className="w-3.5 h-3.5 text-sky-600" /> Ubuntu (.deb)
              </a>
              <a
                href="https://github.com/sahilteotia-spec/Intial-Desktime-Clone/releases/download/mac-latest/SR-TRACK.dmg"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-300 border border-violet-500/20 hover:bg-violet-100 text-xs font-bold transition-all"
                download
                title="macOS Universal Installer (.dmg — Intel & Apple Silicon)"
              >
                <Download className="w-3.5 h-3.5 text-violet-600" /> macOS (.dmg)
              </a>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-gray-50 dark:bg-zinc-800/40 border border-gray-100 dark:border-zinc-800">
              <span className="text-xs text-gray-400 block mb-1">Latest Server Release</span>
              <span className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">v{latestVersion}</span>
            </div>
            <div className="p-4 rounded-2xl bg-gray-50 dark:bg-zinc-800/40 border border-gray-100 dark:border-zinc-800">
              <span className="text-xs text-gray-400 block mb-1">Up to Date (v{latestVersion})</span>
              <span className="text-xl font-bold text-gray-800 dark:text-zinc-200">
                {appUsers.filter((u) => u.desktopInstalled && isVersionGte(u.desktopAppVersion, latestVersion)).length} / {appUsers.filter((u) => u.desktopInstalled).length || appUsers.length} Workstations
              </span>
            </div>
            <div className="p-4 rounded-2xl bg-gray-50 dark:bg-zinc-800/40 border border-gray-100 dark:border-zinc-800">
              <span className="text-xs text-gray-400 block mb-1">Background Rollout</span>
              <span className="text-xs font-medium text-gray-500 dark:text-zinc-400 mt-1 block">
                Workstations check every hour &amp; install v{latestVersion} silently without interrupting work.
              </span>
            </div>
          </div>

          {/* Private Employee Version Table */}
          <div className="overflow-hidden rounded-2xl border border-gray-100 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 dark:bg-zinc-800/60 uppercase font-bold text-[10px] text-gray-400 tracking-wider">
                <tr>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Installed Version</th>
                  <th className="py-3 px-4">Rollout Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                {appUsers.map((emp) => {
                  const isLatest = isVersionGte(emp.desktopAppVersion, latestVersion);
                  return (
                    <tr key={emp.id} className="hover:bg-gray-50/50 dark:hover:bg-zinc-800/20">
                      <td className="py-3 px-4 font-medium text-gray-900 dark:text-white">
                        <div>{emp.firstName} {emp.lastName}</div>
                        <div className="text-[10px] text-gray-400 font-normal">{emp.email}</div>
                      </td>
                      <td className="py-3 px-4 text-gray-600 dark:text-zinc-300">
                        {emp.team?.name || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold">
                        {emp.desktopInstalled ? (
                          <span>v{emp.desktopAppVersion || '1.0.2'}</span>
                        ) : (
                          <span className="text-gray-400 font-normal font-sans">Never Installed</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {!emp.desktopInstalled ? (
                          <span className="text-gray-400">Not Installed</span>
                        ) : isLatest ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" /> Up to Date (v{emp.desktopAppVersion || latestVersion})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            <AlertTriangle className="w-3 h-3" /> Update Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {emp.desktopInstalled && !isLatest ? (
                          <button
                            type="button"
                            onClick={() => handleForceUpdate(emp.id, emp.firstName)}
                            disabled={isForcingUpdate}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Zap className="w-3 h-3" /> Push Update
                          </button>
                        ) : (
                          <span className="text-gray-300 dark:text-zinc-700">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CARD 5: Broadcast Notification Banner & Popup (Admin Only) */}
      {user?.role === 'ADMIN' && (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-zinc-800 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-desktime-green" /> Broadcast Notification Banner &amp; Desktop Popup
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                Send a clickable top banner &amp; Windows notification popup to all employees or only workstations on older versions.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${
                  bannerIsActive
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400'
                }`}
              >
                <Bell className="w-3.5 h-3.5" /> {bannerIsActive ? 'Banner Active' : 'No Active Banner'}
              </span>
              <button
                type="button"
                onClick={applyOutdatedUpdatePreset}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300 border border-amber-500/20 text-xs font-bold transition-all cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Preset: Outdated Version Update Alert
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveBanner} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                  Notification Title
                </label>
                <input
                  type="text"
                  value={bannerTitle}
                  onChange={(e) => setBannerTitle(e.target.value)}
                  placeholder="e.g., SR TRACK Update Available"
                  required
                  className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                    Target Audience
                  </label>
                  <select
                    value={bannerAudience}
                    onChange={(e) => setBannerAudience(e.target.value as 'ALL' | 'OUTDATED_DESKTOP')}
                    className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
                  >
                    <option value="OUTDATED_DESKTOP">Outdated Versions Only</option>
                    <option value="ALL">All Employees</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                    Style / Severity
                  </label>
                  <select
                    value={bannerSeverity}
                    onChange={(e) => setBannerSeverity(e.target.value as 'warning' | 'info' | 'success' | 'danger')}
                    className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
                  >
                    <option value="warning">Warning (Amber)</option>
                    <option value="info">Info (Blue)</option>
                    <option value="success">Success (Green)</option>
                    <option value="danger">Urgent (Red)</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                Message Body
              </label>
              <textarea
                rows={2}
                value={bannerMessage}
                onChange={(e) => setBannerMessage(e.target.value)}
                placeholder="e.g., Your system is running on a previous version of SR TRACK. Click here to update."
                required
                className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                  Button Label (Optional)
                </label>
                <input
                  type="text"
                  value={bannerActionLabel}
                  onChange={(e) => setBannerActionLabel(e.target.value)}
                  placeholder="Click Here to Update"
                  className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                  Click URL (Optional)
                </label>
                <input
                  type="text"
                  value={bannerActionUrl}
                  onChange={(e) => setBannerActionUrl(e.target.value)}
                  placeholder="https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe"
                  className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
                />
              </div>

              {bannerAudience === 'OUTDATED_DESKTOP' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-zinc-400 mb-1">
                    Minimum Up-to-Date Version
                  </label>
                  <input
                    type="text"
                    value={bannerTargetVersion}
                    onChange={(e) => setBannerTargetVersion(e.target.value)}
                    placeholder={latestVersion}
                    className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-3 py-2 text-sm font-mono text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-desktime-green"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bannerSendDesktopPopup}
                  onChange={(e) => setBannerSendDesktopPopup(e.target.checked)}
                  className="rounded border-gray-300 text-desktime-green focus:ring-desktime-green"
                />
                Also send native Windows desktop toast popup
              </label>

              <div className="flex items-center gap-2">
                {bannerIsActive && (
                  <button
                    type="button"
                    onClick={handleClearBanner}
                    disabled={isSavingBanner}
                    className="px-4 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                  >
                    Clear Active Banner
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSavingBanner}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-desktime-green hover:bg-desktime-darkGreen text-white text-xs font-bold shadow transition-all cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" /> {isSavingBanner ? 'Sending...' : 'Publish Notification Banner'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
};
