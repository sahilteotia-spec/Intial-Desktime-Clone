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

export interface WeeklyDayBreakdown {
  date: string;
  dayLabel: string;
  isToday: boolean;
  isFuture: boolean;
  isWeekend: boolean;
  productiveSeconds: number;
  unproductiveSeconds: number;
  neutralSeconds: number;
  idleSeconds: number;
  desktimeSeconds: number;
  timeAtWorkSeconds: number;
  coreSeconds: number;
  passiveSeconds: number;
  projectsSeconds: number;
  arrivalTime: string | null;
  leftTime: string | null;
  effectivenessPct: number;
  productivityPct: number;
}

export interface DesktimeWeeklySummary {
  weekStart: string;
  weekEnd: string;
  daysWorked: number;
  avgWorkSecondsPerDay: number;
  productiveSeconds: number;
  unproductiveSeconds: number;
  neutralSeconds: number;
  desktimeSeconds: number;
  timeAtWorkSeconds: number;
  projectsSeconds: number;
  idleSeconds: number;
  coreSeconds: number;
  passiveSeconds: number;
  effectivenessPct: number;
  productivityPct: number;
  dailyBreakdown: WeeklyDayBreakdown[];
  topApps: Array<{ appName: string; durationSec: number; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' }>;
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

function getMondayDateString(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  dt.setDate(dt.getDate() + diffToMonday);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export const DesktimeSummaryGrid: React.FC<DesktimeSummaryGridProps> = ({
  title = 'Daily Overview',
  userId,
  liveTodayOverride,
}) => {
  const { fetchWithAuth } = useAuth();
  const todayStr = getTodayDateString();
  const currentWeekMondayStr = getMondayDateString(todayStr);
  const [summaryMode, setSummaryMode] = useState<'daily' | 'weekly'>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [fetchedSummary, setFetchedSummary] = useState<DesktimeDailySummary | null>(null);
  const [fetchedWeeklySummary, setFetchedWeeklySummary] = useState<DesktimeWeeklySummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const isToday = selectedDate === todayStr;
  const selectedWeekMondayStr = getMondayDateString(selectedDate);
  const isCurrentWeek = selectedWeekMondayStr === currentWeekMondayStr;

  useEffect(() => {
    let cancelled = false;
    const loadSummary = async () => {
      setIsLoading(true);
      try {
        const params = new URLSearchParams({ date: selectedDate });
        if (userId) params.set('userId', userId);
        const endpoint = summaryMode === 'weekly' ? '/api/time/weekly-summary' : '/api/time/daily-summary';
        const res = await fetchWithAuth(`${endpoint}?${params.toString()}`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (data.summary) {
            if (summaryMode === 'weekly') {
              setFetchedWeeklySummary(data.summary);
            } else {
              setFetchedSummary(data.summary);
            }
          }
        }
      } catch (e) {
        console.warn(`Failed to fetch ${summaryMode} summary`, e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadSummary();
    const shouldPoll = summaryMode === 'weekly' ? isCurrentWeek : isToday;
    const interval = shouldPoll ? setInterval(loadSummary, 20000) : null;
    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
    };
  }, [selectedDate, userId, isToday, isCurrentWeek, summaryMode, fetchWithAuth]);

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

  const weeklyMetrics: DesktimeWeeklySummary = useMemo(() => {
    const weekStart = fetchedWeeklySummary?.weekStart || selectedWeekMondayStr;
    const weekEnd = fetchedWeeklySummary?.weekEnd || shiftDateString(selectedWeekMondayStr, 6);
    const base: DesktimeWeeklySummary = fetchedWeeklySummary || {
      weekStart,
      weekEnd,
      daysWorked: 0,
      avgWorkSecondsPerDay: 0,
      productiveSeconds: 0,
      unproductiveSeconds: 0,
      neutralSeconds: 0,
      desktimeSeconds: 0,
      timeAtWorkSeconds: 0,
      projectsSeconds: 0,
      idleSeconds: 0,
      coreSeconds: 0,
      passiveSeconds: 0,
      effectivenessPct: 0,
      productivityPct: 0,
      dailyBreakdown: [],
      topApps: [],
    };
    if (!isCurrentWeek || !liveTodayOverride || base.dailyBreakdown.length === 0) return base;

    const todayRow = base.dailyBreakdown.find((d) => d.isToday);
    if (!todayRow) return base;

    const extraProd = Math.max(0, (liveTodayOverride.productiveSeconds ?? todayRow.productiveSeconds) - todayRow.productiveSeconds);
    const extraUnprod = Math.max(0, (liveTodayOverride.unproductiveSeconds ?? todayRow.unproductiveSeconds) - todayRow.unproductiveSeconds);
    const extraNeutral = Math.max(0, (liveTodayOverride.neutralSeconds ?? todayRow.neutralSeconds) - todayRow.neutralSeconds);
    const extraActive = Math.max(0, (liveTodayOverride.desktimeSeconds ?? todayRow.desktimeSeconds) - todayRow.desktimeSeconds);
    const extraWork = Math.max(0, (liveTodayOverride.timeAtWorkSeconds ?? todayRow.timeAtWorkSeconds) - todayRow.timeAtWorkSeconds);
    const extraProj = Math.max(0, (liveTodayOverride.projectsSeconds ?? todayRow.projectsSeconds) - todayRow.projectsSeconds);
    const extraCore = Math.max(0, (liveTodayOverride.coreSeconds ?? todayRow.coreSeconds) - todayRow.coreSeconds);
    const extraPassive = Math.max(0, (liveTodayOverride.passiveSeconds ?? todayRow.passiveSeconds) - todayRow.passiveSeconds);

    const productiveSeconds = base.productiveSeconds + extraProd;
    const unproductiveSeconds = base.unproductiveSeconds + extraUnprod;
    const neutralSeconds = base.neutralSeconds + extraNeutral;
    const desktimeSeconds = base.desktimeSeconds + extraActive;
    const timeAtWorkSeconds = base.timeAtWorkSeconds + extraWork;
    const idleSeconds = Math.max(0, timeAtWorkSeconds - desktimeSeconds);
    const projectsSeconds = base.projectsSeconds + extraProj;
    const coreSeconds = base.coreSeconds + extraCore;
    const passiveSeconds = base.passiveSeconds + extraPassive;

    const productivityPct =
      desktimeSeconds > 0 ? Math.min(100, Number(((productiveSeconds / desktimeSeconds) * 100).toFixed(2))) : 0;
    const effectivenessPct =
      timeAtWorkSeconds > 0 ? Math.min(100, Number(((productiveSeconds / timeAtWorkSeconds) * 100).toFixed(2))) : 0;

    return {
      ...base,
      productiveSeconds,
      unproductiveSeconds,
      neutralSeconds,
      desktimeSeconds,
      timeAtWorkSeconds,
      idleSeconds,
      projectsSeconds,
      coreSeconds,
      passiveSeconds,
      avgWorkSecondsPerDay: base.daysWorked > 0 ? Math.round(timeAtWorkSeconds / base.daysWorked) : 0,
      productivityPct,
      effectivenessPct,
    };
  }, [fetchedWeeklySummary, selectedWeekMondayStr, isCurrentWeek, liveTodayOverride]);

  const formattedDateHeading = useMemo(() => {
    if (summaryMode === 'weekly') {
      const startStr = weeklyMetrics.weekStart;
      const endStr = weeklyMetrics.weekEnd;
      const [sy, sm, sd] = startStr.split('-').map(Number);
      const [ey, em, ed] = endStr.split('-').map(Number);
      const sDt = new Date(sy, sm - 1, sd);
      const eDt = new Date(ey, em - 1, ed);
      const startLabel = sDt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const endLabel = eDt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      return `${startLabel} – ${endLabel}`;
    }
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
  }, [summaryMode, selectedDate, weeklyMetrics.weekStart, weeklyMetrics.weekEnd]);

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

  const activeSource = summaryMode === 'weekly' ? weeklyMetrics : metrics;

  const kpiCards = summaryMode === 'weekly'
    ? [
        {
          label: 'Days worked',
          value: `${weeklyMetrics.daysWorked} / 5 days`,
          help: 'Days with recorded attendance or tracked work during this Monday–Sunday week.',
          valueClass: weeklyMetrics.daysWorked > 0 ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-zinc-500',
        },
        {
          label: 'Daily average',
          value: formatShortDuration(weeklyMetrics.avgWorkSecondsPerDay),
          help: 'Average Time at work per active day in this week.',
          valueClass: weeklyMetrics.avgWorkSecondsPerDay > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400 dark:text-zinc-500',
        },
        {
          label: 'Productive time',
          value: formatShortDuration(weeklyMetrics.productiveSeconds),
          help: 'Total active time spent in Productive apps across the whole week.',
          valueClass: 'text-desktime-green dark:text-emerald-400',
        },
        {
          label: 'Active time',
          value: formatShortDuration(weeklyMetrics.desktimeSeconds),
          help: 'Total active desktop tracking time across the week (excluding idle gaps).',
          valueClass: 'text-desktime-green dark:text-emerald-400',
        },
        {
          label: 'Time at work',
          value: formatShortDuration(weeklyMetrics.timeAtWorkSeconds),
          help: 'Total tracked time at work across the week (Active + Idle).',
          valueClass: 'text-desktime-green dark:text-emerald-400',
        },
        {
          label: 'Core shift',
          value: formatShortDuration(weeklyMetrics.coreSeconds),
          help: 'Total active hours worked during standard company shift hours (Mon–Fri).',
          valueClass: 'text-blue-600 dark:text-blue-400',
        },
        {
          label: 'Passive / Overtime',
          value: formatShortDuration(weeklyMetrics.passiveSeconds),
          help: 'Total active hours tracked outside core shift hours across the week.',
          valueClass: (weeklyMetrics.passiveSeconds || 0) > 0 ? 'text-purple-600 dark:text-purple-400' : 'text-gray-500 dark:text-zinc-400',
        },
        {
          label: 'Projects time',
          value: weeklyMetrics.projectsSeconds > 0 ? formatShortDuration(weeklyMetrics.projectsSeconds) : '—',
          help: 'Total time explicitly logged under projects & tasks this week.',
          valueClass: weeklyMetrics.projectsSeconds > 0 ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-zinc-400',
        },
        {
          label: 'Efficiency',
          value: `${weeklyMetrics.effectivenessPct.toFixed(2)}%`,
          help: 'Weekly Productive time divided by weekly Time at work.',
          valueClass: 'text-desktime-green dark:text-emerald-400',
        },
        {
          label: 'Productivity',
          value: `${weeklyMetrics.productivityPct.toFixed(2)}%`,
          help: 'Weekly Productive time divided by weekly Active time.',
          valueClass: 'text-desktime-green dark:text-emerald-400',
        },
      ]
    : [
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
          help: 'Total tracked time at work (Active time + Idle time, excluding offline gaps).',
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
          label: 'Efficiency',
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

  const displayTitle =
    summaryMode === 'weekly' && title.toLowerCase().includes('daily')
      ? title.replace(/daily/i, 'Weekly')
      : title;

  const maxWeeklyDaySeconds = useMemo(() => {
    const maxVal = weeklyMetrics.dailyBreakdown.reduce(
      (max, d) => Math.max(max, d.timeAtWorkSeconds),
      0
    );
    return Math.max(maxVal, 3600);
  }, [weeklyMetrics.dailyBreakdown]);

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
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{displayTitle}</h2>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold border border-purple-200 dark:border-purple-800/60 bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300">
            {summaryMode === 'weekly' ? 'Weekly summary' : 'Daily summary'}
          </span>

          {/* Day / Whole Week Toggle */}
          <div className="inline-flex items-center bg-gray-100 dark:bg-zinc-800/90 p-0.5 rounded-xl border border-gray-200 dark:border-zinc-700/60">
            <button
              type="button"
              onClick={() => setSummaryMode('daily')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                summaryMode === 'daily'
                  ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              Day
            </button>
            <button
              type="button"
              onClick={() => setSummaryMode('weekly')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                summaryMode === 'weekly'
                  ? 'bg-white dark:bg-zinc-900 text-desktime-green dark:text-emerald-400 shadow-sm'
                  : 'text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              Whole Week
            </button>
          </div>
        </div>

        {/* Date / Week Switcher */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl px-2 py-1 shadow-sm">
            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateString(prev, summaryMode === 'weekly' ? -7 : -1))}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer"
              title={summaryMode === 'weekly' ? 'Previous week' : 'Previous day'}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 px-3 text-xs font-semibold text-gray-700 dark:text-zinc-200 min-w-[175px] justify-center">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              <span>{formattedDateHeading}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                setSelectedDate((prev) => {
                  const step = summaryMode === 'weekly' ? 7 : 1;
                  const next = shiftDateString(prev, step);
                  return next <= todayStr ? next : todayStr;
                })
              }
              disabled={summaryMode === 'weekly' ? isCurrentWeek : isToday}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              title={summaryMode === 'weekly' ? 'Next week' : 'Next day'}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {((summaryMode === 'daily' && !isToday) || (summaryMode === 'weekly' && !isCurrentWeek)) && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayStr)}
              className="px-3 py-1.5 rounded-xl bg-desktime-green text-white text-xs font-bold shadow-sm hover:bg-emerald-600 cursor-pointer"
            >
              {summaryMode === 'weekly' ? 'This Week' : 'Today'}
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
              {isLoading && (summaryMode === 'weekly' ? !fetchedWeeklySummary : !fetchedSummary) ? '...' : card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Productivity Bar */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-zinc-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-gray-800 dark:text-zinc-100">
            {summaryMode === 'weekly' ? 'Weekly breakdown (Mon–Sun)' : 'Productivity bar'}
          </h3>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-gray-500 dark:text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500"></span>
              Productive ({formatShortDuration(activeSource.productiveSeconds)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400"></span>
              Neutral ({formatShortDuration(activeSource.neutralSeconds)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500"></span>
              Unproductive ({formatShortDuration(activeSource.unproductiveSeconds)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400"></span>
              Idle ({formatShortDuration(activeSource.idleSeconds)})
            </span>
          </div>
        </div>

        {/* Interactive Timeline / Weekly Breakdown */}
        {summaryMode === 'weekly' ? (
          <div className="grid grid-cols-7 gap-2 sm:gap-3 pt-1">
            {weeklyMetrics.dailyBreakdown.map((day) => {
              const totalH = Math.min(100, Math.round((day.timeAtWorkSeconds / maxWeeklyDaySeconds) * 100));
              const daySum = Math.max(1, day.productiveSeconds + day.neutralSeconds + day.unproductiveSeconds + day.idleSeconds);
              const prodH = Math.round((day.productiveSeconds / daySum) * totalH);
              const neutralH = Math.round((day.neutralSeconds / daySum) * totalH);
              const unprodH = Math.round((day.unproductiveSeconds / daySum) * totalH);
              const idleH = Math.max(0, totalH - prodH - neutralH - unprodH);
              const dayNum = day.date.slice(8);

              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(day.date);
                    setSummaryMode('daily');
                  }}
                  title={`${day.dayLabel} ${day.date} • Work: ${formatShortDuration(day.timeAtWorkSeconds)} • Productive: ${formatShortDuration(day.productiveSeconds)} • Idle: ${formatShortDuration(day.idleSeconds)} (click to inspect day)`}
                  className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border transition-all cursor-pointer ${
                    day.isToday
                      ? 'border-emerald-300 dark:border-emerald-700/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-950/40 hover:border-gray-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="w-full h-24 flex flex-col justify-end rounded-lg bg-gray-100/80 dark:bg-zinc-900 overflow-hidden p-1">
                    {day.timeAtWorkSeconds > 0 ? (
                      <div className="w-full flex flex-col-reverse rounded overflow-hidden" style={{ height: `${Math.max(8, totalH)}%` }}>
                        {prodH > 0 && <div className="w-full bg-emerald-500" style={{ height: `${(day.productiveSeconds / daySum) * 100}%` }} />}
                        {neutralH > 0 && <div className="w-full bg-sky-400" style={{ height: `${(day.neutralSeconds / daySum) * 100}%` }} />}
                        {unprodH > 0 && <div className="w-full bg-rose-500" style={{ height: `${(day.unproductiveSeconds / daySum) * 100}%` }} />}
                        {idleH > 0 && <div className="w-full bg-amber-400" style={{ height: `${(day.idleSeconds / daySum) * 100}%` }} />}
                      </div>
                    ) : (
                      <div className="w-full h-1 rounded bg-gray-200 dark:bg-zinc-800" />
                    )}
                  </div>
                  <div className="text-center">
                    <div className={`text-[11px] font-bold ${day.isToday ? 'text-desktime-green dark:text-emerald-400' : 'text-gray-700 dark:text-zinc-300'}`}>
                      {day.dayLabel} {dayNum}
                    </div>
                    <div className="text-[10px] font-mono text-gray-500 dark:text-zinc-400">
                      {day.timeAtWorkSeconds > 0 ? formatShortDuration(day.timeAtWorkSeconds) : day.isWeekend ? 'Wknd' : '—'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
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
        )}

        {/* Top Used Applications */}
        {activeSource.topApps && activeSource.topApps.length > 0 && (
          <div className="pt-2 border-t border-gray-100 dark:border-zinc-800">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2">
              {summaryMode === 'weekly' ? 'Top Applications (Whole Week)' : 'Top Applications'}
            </p>
            <div className="flex flex-wrap gap-2">
              {activeSource.topApps.slice(0, 8).map((app) => (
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
