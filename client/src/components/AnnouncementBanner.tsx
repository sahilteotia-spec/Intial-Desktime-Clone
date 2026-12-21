import React from 'react';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Info, Megaphone, X } from 'lucide-react';
import { useTimerContext, type AnnouncementBanner as BannerData } from '../context/TimerContext';

const SEVERITY_STYLES: Record<
  BannerData['severity'],
  {
    wrapper: string;
    iconBox: string;
    badge: string;
    button: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  warning: {
    wrapper:
      'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-100',
    iconBox: 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300',
    badge: 'bg-amber-200/70 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200',
    button: 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/20',
    Icon: AlertTriangle,
  },
  info: {
    wrapper:
      'bg-blue-50 dark:bg-blue-950/35 border-blue-200 dark:border-blue-800/60 text-blue-950 dark:text-blue-100',
    iconBox: 'bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300',
    badge: 'bg-blue-200/70 dark:bg-blue-900/70 text-blue-900 dark:text-blue-200',
    button: 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20',
    Icon: Info,
  },
  success: {
    wrapper:
      'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100',
    iconBox: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300',
    badge: 'bg-emerald-200/70 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200',
    button: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20',
    Icon: CheckCircle2,
  },
  danger: {
    wrapper:
      'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-800/60 text-red-950 dark:text-red-100',
    iconBox: 'bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300',
    badge: 'bg-red-200/70 dark:bg-red-900/70 text-red-900 dark:text-red-200',
    button: 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/20',
    Icon: Megaphone,
  },
};

export const AnnouncementBanner: React.FC = () => {
  const { activeBanner, dismissBanner, userDesktopVersion, latestDesktopVersion, triggerSelfUpdate } = useTimerContext();

  if (!activeBanner || !activeBanner.isActive) return null;

  const style = SEVERITY_STYLES[activeBanner.severity] || SEVERITY_STYLES.info;
  const Icon = style.Icon;
  const isUpdateAction =
    activeBanner.targetAudience === 'OUTDATED_DESKTOP' ||
    Boolean(activeBanner.actionUrl?.includes('SR-TRACK-Setup.exe')) ||
    Boolean(activeBanner.actionUrl?.includes('SR-TRACK.deb')) ||
    Boolean(activeBanner.actionUrl?.includes('SR-TRACK.AppImage')) ||
    Boolean(activeBanner.actionUrl?.includes('SR-TRACK.dmg'));

  const handleActionClick = () => {
    if (isUpdateAction) {
      triggerSelfUpdate(activeBanner.targetVersion || latestDesktopVersion || undefined, activeBanner.actionUrl);
      return;
    }
    if (activeBanner.actionUrl) {
      window.open(activeBanner.actionUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      className={`mb-4 rounded-2xl border px-4 py-3 shadow-sm transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${style.wrapper}`}
      role="alert"
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className={`p-2 rounded-xl shrink-0 ${style.iconBox}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-sm">{activeBanner.title}</span>
            {activeBanner.targetAudience === 'OUTDATED_DESKTOP' && (
              <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${style.badge}`}>
                v{userDesktopVersion || 'older'} &rarr; v{activeBanner.targetVersion || latestDesktopVersion || 'latest'}
              </span>
            )}
          </div>
          <p className="text-xs opacity-90 mt-0.5 leading-relaxed">{activeBanner.message}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        {(activeBanner.actionLabel || activeBanner.actionUrl) && (
          <button
            type="button"
            onClick={handleActionClick}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow transition-all cursor-pointer ${style.button}`}
          >
            {isUpdateAction ? <Download className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
            {activeBanner.actionLabel || 'Open'}
          </button>
        )}
        <button
          type="button"
          onClick={() => dismissBanner(activeBanner.id)}
          className="p-1.5 rounded-lg opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          title="Dismiss notification"
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
