import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Settings as SettingsIcon, Save, RefreshCw, Eye, Image, Clock, AppWindow } from 'lucide-react';
import toast from 'react-hot-toast';

export const Settings: React.FC = () => {
  const { fetchWithAuth } = useAuth();

  // Settings form states
  const [companyName, setCompanyName] = useState('');
  const [workStartHour, setWorkStartHour] = useState('09:00');
  const [workEndHour, setWorkEndHour] = useState('18:00');
  const [trackingInterval, setTrackingInterval] = useState(10);
  const [idleThreshold, setIdleThreshold] = useState(300);
  const [allowScreenshots, setAllowScreenshots] = useState(true);
  const [screenshotInterval, setScreenshotInterval] = useState(600);
  const [screenshotBlur, setScreenshotBlur] = useState(true);
  const [trackApps, setTrackApps] = useState(true);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchSettings = async () => {
    setIsLoading(true);
    try {
      const res = await fetchWithAuth('/api/admin/settings');
      if (res.ok) {
        const data = await res.json();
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
    } catch (err) {
      console.error('Error fetching global settings', err);
      toast.error('Failed to load tracking parameters');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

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
    <div className="space-y-8 p-1 sm:p-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white font-sans">
            Global Settings
          </h1>
          <p className="text-gray-500 dark:text-zinc-400 mt-1">
            Configure company branding, workday hour structures, tracking resolutions and screenshots blur policies.
          </p>
        </div>
      </div>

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
    </div>
  );
};
