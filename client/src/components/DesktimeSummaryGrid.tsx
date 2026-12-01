import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, HelpCircle, Calendar } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export interface ProductivityBarSegment {
  slotStartIso: string;
  slotLabel: string;
  minuteOfDay: number;
  durationSec: number;
  productiveSec: number;
  unproductiveSec: number;
  neutralSec: number;
  idleSec: number;
  category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' | 'IDLE';
  topApp: string;
}

export interface DesktimeDailySummary {
  date?: string;
  arrivalTime: string | null;
  leftTime: string | null;
  isOnline?: boolean;
  productiveSeconds: number;
  unproductiveSeconds: number;
  neutralSeconds: number;
  desktimeSeconds: number;
  timeAtWorkSeconds: number;
  projectsSeconds: number;
  idleSeconds?: number;
  coreSeconds?: number;
  passiveSeconds?: number;
  effectivenessPct: number;
  productivityPct: number;
  productivityBar?: ProductivityBarSegment[];
  topApps?: Array<{ appName: string; durationSec: number; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' }>;
}

interface DesktimeSummaryGridProps {
  title?: string;
  userId?: string | null;
  liveTodayOverride?: Partial<DesktimeDailySummary>;
}

export function formatShortDuration(totalSeconds?: number | null): string {
  const secs = Math.max(0, Math.floor(totalSeconds || 0));
  if (secs === 0) return '0m';
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${mins}m`;
}

export function formatClockLabel(value?: string | null): string {
  if (!value) return '—';
  if (value === 'ONLINE') return 'ONLINE';
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function getTodayDateString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export const DesktimeSummaryGrid: React.FC<DesktimeSummaryGridProps> = ({
  title = 'Daily Overview',
  userId,
  liveTodayOverride,
}) => {
  const { fetchWithAuth } = useAuth();
  const todayStr = getTodayDateString();
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [fetchedSummary, setFetchedSummary] = useState<DesktimeDailySummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const isToday = selectedDate === todayStr;

  useEffect(() => {
    let cancelled = false;
    const loadDailySummary = async () => {
      setIsLoading(true);
      try {
        const params = new URLSearchParams({ date: selectedDate });
        if (userId) params.set('userId', userId);
        const res = await fetchWithAuth(`/api/time/daily-summary?${params.toString()}`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (data.summary) {
            setFetchedSummary(data.summary);
          }
        }
      } catch (e) {
        console.warn('Failed to fetch daily summary', e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadDailySummary();
    const interval = isToday ? setInterval(loadDailySummary, 20000) : null;
    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
    };
  }, [selectedDate, userId, isToday, fetchWithAuth]);

  const metrics: DesktimeDailySummary = useMemo(() => {
    const base: DesktimeDailySummary = fetchedSummary || {
      arrivalTime: null,
      leftTime: null,
      isOnline: false,
      productiveSeconds: 0,
      unproductiveSeconds: 0,
      neutralSeconds: 0,
      desktimeSeconds: 0,
      timeAtWorkSeconds: 0,
      projectsSeconds: 0,
      idleSeconds: 0,
      effectivenessPct: 0,
      productivityPct: 0,
      productivityBar: [],
      topApps: [],
    };
    if (!isToday || !liveTodayOverride) return base;
    return {
      ...base,
      arrivalTime: liveTodayOverride.arrivalTime ?? base.arrivalTime,
      leftTime: liveTodayOverride.leftTime ?? base.leftTime,
      productiveSeconds: liveTodayOverride.productiveSeconds ?? base.productiveSeconds,
      unproductiveSeconds: liveTodayOverride.unproductiveSeconds ?? base.unproductiveSeconds,
      neutralSeconds: liveTodayOverride.neutralSeconds ?? base.neutralSeconds,
      desktimeSeconds: liveTodayOverride.desktimeSeconds ?? base.desktimeSeconds,
      timeAtWorkSeconds: liveTodayOverride.timeAtWorkSeconds ?? base.timeAtWorkSeconds,
      projectsSeconds: liveTodayOverride.projectsSeconds ?? base.projectsSeconds,
      coreSeconds: liveTodayOverride.coreSeconds ?? base.coreSeconds ?? 0,
      passiveSeconds: liveTodayOverride.passiveSeconds ?? base.passiveSeconds ?? 0,
      effectivenessPct: liveTodayOverride.effectivenessPct ?? base.effectivenessPct,
      productivityPct: liveTodayOverride.productivityPct ?? base.productivityPct,
    };
  }, [fetchedSummary, isToday, liveTodayOverride]);

  const formattedDateHeading = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
  }, [selectedDate]);

  // Build 10-minute slots across visible workday range for the Productivity Bar
  const timelineSlots = useMemo(() => {
    const segs = metrics.productivityBar || [];
    const bySlot = new Map<number, ProductivityBarSegment>();
    let minSlot = 9 * 6; // 9:00 AM
    let maxSlot = 19 * 6; // 7:00 PM

    for (const s of segs) {
      const slotIdx = Math.floor(s.minuteOfDay / 10);
      bySlot.set(slotIdx, s);
      if (slotIdx < minSlot) minSlot = Math.floor(slotIdx / 6) * 6;
      if (slotIdx > maxSlot) maxSlot = Math.min(143, Math.ceil((slotIdx + 1) / 6) * 6);
    }

    const result: Array<{ slotIdx: number; label: string; segment?: ProductivityBarSegment }> = [];
    for (let idx = minSlot; idx <= maxSlot; idx++) {
      const hh = Math.floor((idx * 10) / 60);
      const mm = (idx * 10) % 60;
      const period = hh >= 12 ? 'PM' : 'AM';
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      result.push({
        slotIdx: idx,
        label: `${h12}:${mm.toString().padStart(2, '0')} ${period}`,
        segment: bySlot.get(idx),
      });
    }
    return { result, minSlot, maxSlot };
  }, [metrics.productivityBar]);

  const kpiCards = [
    {
      label: 'Arrival time',
      value: formatClockLabel(metrics.arrivalTime),
      help: 'First clock-in / desktop activity recorded for the day.',
      valueClass: metrics.arrivalTime ? 'text-rose-500 dark:text-rose-400' : 'text-gray-400 dark:text-zinc-500',
    },
    {
      label: 'Left time',
      value: metrics.leftTime === 'ONLINE' ? 'ONLINE' : formatClockLabel(metrics.leftTime),
      help: 'Live ONLINE status if currently connected, or last recorded exit / ping.',
      valueClass:
        metrics.leftTime === 'ONLINE'
          ? 'text-emerald-500 dark:text-emerald-400'
          : metrics.leftTime
          ? 'text-gray-800 dark:text-zinc-200'
          : 'text-gray-400 dark:text-zinc-500',
    },
    {
      label: 'Productive time',
      value: formatShortDuration(metrics.productiveSeconds),
      help: 'Total active time spent in applications classified as Productive.',
      valueClass: 'text-desktime-green dark:text-emerald-400',
    },
    {
      label: 'Active time',
      value: formatShortDuration(metrics.desktimeSeconds),
      help: 'Total active desktop tracking time (excluding idle & away gaps).',
      valueClass: 'text-desktime-green dark:text-emerald-400',
    },
    {
      label: 'Time at work',
      value: formatShortDuration(metrics.timeAtWorkSeconds),
      help: 'Total elapsed workday duration from arrival until left / current time (includes idle).',
      valueClass: 'text-desktime-green dark:text-emerald-400',
    },
    {
      label: 'Core shift',
      value: formatShortDuration(metrics.coreSeconds),
      help: 'Active hours worked during standard company shift hours (Mon–Fri).',
      valueClass: 'text-blue-600 dark:text-blue-400',
    },
    {
      label: 'Passive / Overtime',
      value: formatShortDuration(metrics.passiveSeconds),
      help: 'Active hours tracked outside core shift hours (early, late night, or weekends).',
      valueClass: (metrics.passiveSeconds || 0) > 0 ? 'text-purple-600 dark:text-purple-400' : 'text-gray-500 dark:text-zinc-400',
    },
    {
      label: 'Projects time',
      value: metrics.projectsSeconds > 0 ? formatShortDuration(metrics.projectsSeconds) : '—',
      help: 'Time explicitly logged under selected projects & tasks.',
      valueClass: metrics.projectsSeconds > 0 ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-zinc-400',
    },
    {
      label: 'Effectiveness',
      value: `${metrics.effectivenessPct.toFixed(2)}%`,
      help: 'Productive time divided by total Time at work.',
      valueClass: 'text-desktime-green dark:text-emerald-400',
    },
    {
      label: 'Productivity',
      value: `${metrics.productivityPct.toFixed(2)}%`,
      help: 'Productive time divided by Active time.',
      valueClass: 'text-desktime-green dark:text-emerald-400',
    },
  ];

  const slotColorClass = (cat?: ProductivityBarSegment['category']) => {
    if (cat === 'PRODUCTIVE') return 'bg-emerald-500 hover:bg-emerald-400';
    if (cat === 'UNPRODUCTIVE') return 'bg-rose-500 hover:bg-rose-400';
    if (cat === 'NEUTRAL') return 'bg-sky-400 hover:bg-sky-300';
    if (cat === 'IDLE') return 'bg-amber-400 hover:bg-amber-300';
    return 'bg-gray-100 dark:bg-zinc-800/80';
  };

  return (
    <div className="space-y-4">
      {/* DeskTime Toolbar Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{title}</h2>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold border border-purple-200 dark:border-purple-800/60 bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300">
            Daily summary
          </span>
        </div>

        {/* Date Switcher */}
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl px-2 py-1 shadow-sm">
            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateString(prev, -1))}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Previous day"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 px-3 text-xs font-semibold text-gray-700 dark:text-zinc-200 min-w-[175px] justify-center">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              <span>{formattedDateHeading}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate((prev) => (prev < todayStr ? shiftDateString(prev, 1) : prev))}
              disabled={isToday}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              title="Next day"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {!isToday && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayStr)}
              className="px-3 py-1.5 rounded-xl bg-desktime-green text-white text-xs font-bold shadow-sm hover:bg-emerald-600 cursor-pointer"
            >
              Today
            </button>
          )}
        </div>
      </div>

      {/* 10-Card KPI Grid (5x2 on desktop) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-zinc-900 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-zinc-800 flex flex-col justify-between min-h-[112px] hover:border-gray-200 dark:hover:border-zinc-700 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-500 dark:text-zinc-400">{card.label}</span>
              <span title={card.help} className="text-gray-400 dark:text-zinc-500 cursor-help">
                <HelpCircle className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className={`text-2xl sm:text-3xl font-bold tracking-tight mt-3 ${card.valueClass}`}>
              {isLoading && !fetchedSummary ? '...' : card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Productivity Bar */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-zinc-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-gray-800 dark:text-zinc-100">Productivity bar</h3>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-gray-500 dark:text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500"></span>
              Productive ({formatShortDuration(metrics.productiveSeconds)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400"></span>
              Neutral ({formatShortDuration(metrics.neutralSeconds)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500"></span>
              Unproductive ({formatShortDuration(metrics.unproductiveSeconds)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400"></span>
              Idle ({formatShortDuration(metrics.idleSeconds)})
            </span>
          </div>
        </div>

        {/* Interactive Timeline Slots */}
        <div>
          <div className="flex items-end gap-[2px] h-14 w-full rounded-xl overflow-hidden bg-gray-50 dark:bg-zinc-950/40 p-1.5 border border-gray-100 dark:border-zinc-800">
            {timelineSlots.result.map(({ slotIdx, label, segment }) => {
              const heightPct = segment
                ? Math.min(100, Math.max(30, Math.round((segment.durationSec / 600) * 100)))
                : 18;
              return (
                <div
                  key={slotIdx}
                  style={{ height: `${heightPct}%` }}
                  className={`flex-1 rounded-[2px] transition-all ${slotColorClass(segment?.category)}`}
                  title={
                    segment
                      ? `${label} • ${segment.topApp} (${segment.category}) • ${formatShortDuration(segment.durationSec)}`
                      : `${label} • No logged activity`
                  }
                />
              );
            })}
          </div>

          {/* Hour Markers */}
          <div className="flex justify-between text-[10px] font-mono text-gray-400 dark:text-zinc-500 mt-1.5 px-1">
            {Array.from({ length: Math.floor((timelineSlots.maxSlot - timelineSlots.minSlot) / 6) + 1 }).map((_, i) => {
              const hour24 = Math.floor((timelineSlots.minSlot * 10) / 60) + i;
              if (i % 2 !== 0 && timelineSlots.maxSlot - timelineSlots.minSlot > 48) return <span key={hour24} />;
              const period = hour24 >= 12 ? 'PM' : 'AM';
              const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
              return <span key={hour24}>{h12}{period}</span>;
            })}
          </div>
        </div>

        {/* Top Used Applications */}
        {metrics.topApps && metrics.topApps.length > 0 && (
          <div className="pt-2 border-t border-gray-100 dark:border-zinc-800">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2">Top Applications</p>
            <div className="flex flex-wrap gap-2">
              {metrics.topApps.slice(0, 8).map((app) => (
                <span
                  key={app.appName}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    app.category === 'UNPRODUCTIVE'
                      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800/40'
                      : app.category === 'NEUTRAL'
                      ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:border-sky-800/40'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/40'
                  }`}
                >
                  <span>{app.appName}</span>
                  <span className="opacity-70 font-mono text-[11px]">{formatShortDuration(app.durationSec)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
