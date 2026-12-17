import prisma from '../config/db';
import { reconcileActiveCategorySeconds, resolveAutonomousCategory } from './productivityDictionary';

export interface TimeSpan {
  startMs: number;
  endMs: number;
}

/**
 * Merge overlapping time spans so concurrent devices or drifted timestamps never double-count work hours.
 */
export function mergeTimeIntervals(spans: TimeSpan[]): TimeSpan[] {
  const valid = spans
    .filter((s) => Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs > s.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  if (valid.length === 0) return [];

  const merged: TimeSpan[] = [{ startMs: valid[0].startMs, endMs: valid[0].endMs }];
  for (let i = 1; i < valid.length; i++) {
    const last = merged[merged.length - 1];
    if (valid[i].startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, valid[i].endMs);
    } else {
      merged.push({ startMs: valid[i].startMs, endMs: valid[i].endMs });
    }
  }
  return merged;
}

export function sumMergedIntervalsSeconds(spans: TimeSpan[]): number {
  const merged = mergeTimeIntervals(spans);
  const totalMs = merged.reduce((sum, s) => sum + (s.endMs - s.startMs), 0);
  return Math.max(0, Math.floor(totalMs / 1000));
}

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

export interface DailyDesktimeMetrics {
  date: string;
  arrivalTime: string | null;
  leftTime: string | null; // 'ONLINE' when actively connected today, else ISO timestamp or null
  isOnline: boolean;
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
  productivityBar?: ProductivityBarSegment[];
  topApps?: Array<{ appName: string; durationSec: number; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' }>;
}

/**
 * Compute daily metrics for an array of entries/logs for one user without duplicate logic.
 */
export function calculateMetricsFromRecords(params: {
  dayStart: Date;
  isToday: boolean;
  userObj: {
    id: string;
    teamId?: string | null;
    desktopStatus?: string | null;
    lastDesktopPing?: Date | string | null;
  };
  attendance?: { clockIn: Date; clockOut: Date | null } | null;
  entries: Array<{
    id: string;
    projectId?: string | null;
    startTime: Date;
    endTime: Date | null;
    isIdle: boolean;
    isManual?: boolean;
  }>;
  activityLogs: Array<{
    appName: string;
    windowTitle?: string | null;
    duration: number;
    category: string;
    timestamp: Date;
  }>;
  allRules: Array<{ teamId: string | null; appName: string; pattern?: string | null; category: string }>;
  workStartHour?: string;
  workEndHour?: string;
  includeTimeline?: boolean;
}): DailyDesktimeMetrics {
  const {
    dayStart,
    isToday,
    userObj,
    attendance,
    entries,
    activityLogs,
    allRules,
    workStartHour = '09:00',
    workEndHour = '20:00',
    includeTimeline = false,
  } = params;

  const [startH, startM] = workStartHour.split(':').map(Number);
  const [endH, endM] = workEndHour.split(':').map(Number);
  const workStart = startH + (startM || 0) / 60;
  const workEnd = endH + (endM || 0) / 60;

  const lastPingDate = userObj.lastDesktopPing ? new Date(userObj.lastDesktopPing) : null;
  const isOnline = Boolean(
    isToday &&
      userObj.desktopStatus &&
      userObj.desktopStatus !== 'OFFLINE' &&
      lastPingDate &&
      Date.now() - lastPingDate.getTime() < 3 * 60 * 1000
  );

  let desktimeSeconds = 0;
  let idleSeconds = 0;
  let projectsSeconds = 0;
  let coreSeconds = 0;
  let passiveSeconds = 0;
  let manualActiveSeconds = 0;

  const activeSpans: TimeSpan[] = [];
  const idleSpans: TimeSpan[] = [];
  const projectSpans: TimeSpan[] = [];
  const coreActiveSpans: TimeSpan[] = [];
  const manualSpans: TimeSpan[] = [];

  let earliestStart: Date | null = attendance?.clockIn ? new Date(attendance.clockIn) : null;
  let latestEnd: Date | null = attendance?.clockOut ? new Date(attendance.clockOut) : null;

  for (const entry of entries) {
    const start = new Date(entry.startTime);
    if (!earliestStart || start < earliestStart) {
      earliestStart = start;
    }

    let endMs = entry.endTime ? new Date(entry.endTime).getTime() : isToday ? Date.now() : start.getTime();
    if (!entry.endTime && isToday && lastPingDate) {
      const diffMins = (Date.now() - lastPingDate.getTime()) / 60000;
      if (diffMins >= 5) {
        endMs = Math.max(start.getTime(), lastPingDate.getTime());
      }
    }
    if (!isToday && !entry.endTime) {
      endMs = Math.min(dayStart.getTime() + 24 * 3600 * 1000 - 1000, start.getTime() + 8 * 3600 * 1000);
    }
    if (endMs < start.getTime()) {
      endMs = start.getTime();
    }

    if (!latestEnd || endMs > latestEnd.getTime()) {
      latestEnd = new Date(endMs);
    }

    const span: TimeSpan = { startMs: start.getTime(), endMs };
    if (span.endMs <= span.startMs) continue;

    if (entry.isIdle) {
      idleSpans.push(span);
    } else {
      activeSpans.push(span);
      if (entry.projectId) {
        projectSpans.push(span);
      }
      if (entry.isManual) {
        manualSpans.push(span);
      }

      const entryDay = start.getDay();
      const isEntryWeekend = entryDay === 0 || entryDay === 6;
      const startHour = start.getHours() + start.getMinutes() / 60;
      const isCore =
        !isEntryWeekend &&
        (workStart <= workEnd
          ? startHour >= workStart && startHour < workEnd
          : startHour >= workStart || startHour < workEnd);

      if (isCore) {
        coreActiveSpans.push(span);
      }
    }
  }

  desktimeSeconds = sumMergedIntervalsSeconds(activeSpans);
  idleSeconds = sumMergedIntervalsSeconds(idleSpans);
  projectsSeconds = Math.min(desktimeSeconds, sumMergedIntervalsSeconds(projectSpans));
  coreSeconds = Math.min(desktimeSeconds, sumMergedIntervalsSeconds(coreActiveSpans));
  passiveSeconds = Math.max(0, desktimeSeconds - coreSeconds);
  manualActiveSeconds = Math.min(desktimeSeconds, sumMergedIntervalsSeconds(manualSpans));

  let rawProdSec = 0;
  let rawUnprodSec = 0;
  let rawNeutralSec = 0;

  const appTotals = new Map<
    string,
    { appName: string; durationSec: number; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' }
  >();

  // 10-minute timeline buckets keyed by slot index (0..143)
  const slotMap = includeTimeline
    ? new Map<
        number,
        {
          productiveSec: number;
          unproductiveSec: number;
          neutralSec: number;
          idleSec: number;
          appDurations: Map<string, number>;
        }
      >()
    : null;

  for (const log of activityLogs) {
    const isIdleLog = log.appName === 'Idle / Away';
    const dur = Math.max(0, log.duration || 10);

    if (slotMap) {
      const ts = new Date(log.timestamp);
      const minsFromMidnight = ts.getHours() * 60 + ts.getMinutes();
      const slotIdx = Math.floor(minsFromMidnight / 10);
      let bucket = slotMap.get(slotIdx);
      if (!bucket) {
        bucket = { productiveSec: 0, unproductiveSec: 0, neutralSec: 0, idleSec: 0, appDurations: new Map() };
        slotMap.set(slotIdx, bucket);
      }
      if (isIdleLog) {
        bucket.idleSec += dur;
      } else {
        const cat = resolveAutonomousCategory(log.appName, log.windowTitle || '', userObj.teamId || null, allRules);
        if (cat === 'PRODUCTIVE') bucket.productiveSec += dur;
        else if (cat === 'UNPRODUCTIVE') bucket.unproductiveSec += dur;
        else bucket.neutralSec += dur;
        bucket.appDurations.set(log.appName, (bucket.appDurations.get(log.appName) || 0) + dur);
      }
    }

    if (isIdleLog) continue;

    const category = resolveAutonomousCategory(log.appName, log.windowTitle || '', userObj.teamId || null, allRules);
    if (category === 'PRODUCTIVE') {
      rawProdSec += dur;
    } else if (category === 'UNPRODUCTIVE') {
      rawUnprodSec += dur;
    } else {
      rawNeutralSec += dur;
    }

    if (includeTimeline) {
      const existing = appTotals.get(log.appName);
      if (existing) {
        existing.durationSec += dur;
      } else {
        appTotals.set(log.appName, { appName: log.appName, durationSec: dur, category });
      }
    }
  }

  // Reconcile category totals proportionally within active desktimeSeconds so tick-jitter never leaks into Neutral
  const reconciled = reconcileActiveCategorySeconds(desktimeSeconds, rawProdSec, rawUnprodSec, rawNeutralSec);
  const productiveSeconds = reconciled.productiveSec;
  const unproductiveSeconds = reconciled.unproductiveSec;
  const neutralSeconds = reconciled.neutralSec;

  const arrivalTime = earliestStart ? earliestStart.toISOString() : null;
  let leftTime: string | null = null;
  let endBoundaryMs: number | null = null;

  if (isOnline) {
    leftTime = 'ONLINE';
    endBoundaryMs = Date.now();
  } else if (attendance?.clockOut) {
    leftTime = new Date(attendance.clockOut).toISOString();
    endBoundaryMs = new Date(attendance.clockOut).getTime();
  } else if (latestEnd) {
    leftTime = latestEnd.toISOString();
    endBoundaryMs = latestEnd.getTime();
  } else if (isToday && lastPingDate && lastPingDate >= dayStart) {
    leftTime = lastPingDate.toISOString();
    endBoundaryMs = lastPingDate.getTime();
  }

  // Time at work equals total tracked duration (Active + Idle, excluding offline gaps)
  const timeAtWorkSeconds = desktimeSeconds + idleSeconds;

  const productivityPct =
    desktimeSeconds > 0 ? Math.min(100, Number(((productiveSeconds / desktimeSeconds) * 100).toFixed(2))) : 0;
  const effectivenessPct =
    timeAtWorkSeconds > 0 ? Math.min(100, Number(((productiveSeconds / timeAtWorkSeconds) * 100).toFixed(2))) : 0;

  let productivityBar: ProductivityBarSegment[] | undefined;
  if (slotMap) {
    // Also mark idle TimeEntries into slots if ActivityLogs didn't cover them
    for (const entry of entries) {
      if (!entry.isIdle) continue;
      const startTs = new Date(entry.startTime).getTime();
      const endTs = entry.endTime ? new Date(entry.endTime).getTime() : isToday ? Date.now() : startTs;
      const startSlot = Math.floor(((new Date(startTs).getHours() * 60 + new Date(startTs).getMinutes()) || 0) / 10);
      const endSlot = Math.min(143, Math.floor(((new Date(endTs).getHours() * 60 + new Date(endTs).getMinutes()) || 0) / 10));
      for (let s = startSlot; s <= endSlot; s++) {
        const existing = slotMap.get(s);
        if (!existing) {
          slotMap.set(s, { productiveSec: 0, unproductiveSec: 0, neutralSec: 0, idleSec: 600, appDurations: new Map() });
        } else if (existing.productiveSec + existing.unproductiveSec + existing.neutralSec + existing.idleSec === 0) {
          existing.idleSec = 600;
        }
      }
    }

    const sortedSlots = Array.from(slotMap.entries()).sort((a, b) => a[0] - b[0]);
    productivityBar = sortedSlots.map(([slotIdx, b]) => {
      const minuteOfDay = slotIdx * 10;
      const hh = Math.floor(minuteOfDay / 60);
      const mm = minuteOfDay % 60;
      const slotDate = new Date(dayStart);
      slotDate.setHours(hh, mm, 0, 0);

      let category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' | 'IDLE' = 'NEUTRAL';
      if (b.unproductiveSec > b.productiveSec && b.unproductiveSec >= b.neutralSec) {
        category = 'UNPRODUCTIVE';
      } else if (b.productiveSec >= b.neutralSec && b.productiveSec > 0) {
        category = 'PRODUCTIVE';
      } else if (b.idleSec > 0 && b.productiveSec + b.unproductiveSec + b.neutralSec === 0) {
        category = 'IDLE';
      }

      let topApp = category === 'IDLE' ? 'Idle / Away' : 'Active';
      let topDur = -1;
      for (const [name, dur] of b.appDurations.entries()) {
        if (dur > topDur) {
          topDur = dur;
          topApp = name;
        }
      }

      const period = hh >= 12 ? 'PM' : 'AM';
      const displayHour = hh % 12 === 0 ? 12 : hh % 12;
      const slotLabel = `${displayHour}:${mm.toString().padStart(2, '0')} ${period}`;

      return {
        slotStartIso: slotDate.toISOString(),
        slotLabel,
        minuteOfDay,
        durationSec: b.productiveSec + b.unproductiveSec + b.neutralSec + b.idleSec,
        productiveSec: b.productiveSec,
        unproductiveSec: b.unproductiveSec,
        neutralSec: b.neutralSec,
        idleSec: b.idleSec,
        category,
        topApp,
      };
    });
  }

  let topApps: Array<{ appName: string; durationSec: number; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' }> | undefined;
  if (includeTimeline) {
    const rawList = Array.from(appTotals.values()).sort((a, b) => b.durationSec - a.durationSec);
    const totalRawAppsSec = rawList.reduce((acc, item) => acc + item.durationSec, 0);
    const scale = totalRawAppsSec > 0 && desktimeSeconds > 0 ? desktimeSeconds / totalRawAppsSec : 1;
    topApps = rawList
      .slice(0, 12)
      .map((item) => ({
        ...item,
        durationSec: Math.max(0, Math.round(item.durationSec * scale)),
      }))
      .filter((item) => item.durationSec > 0);
  }

  const yyyy = dayStart.getFullYear();
  const mon = String(dayStart.getMonth() + 1).padStart(2, '0');
  const dd = String(dayStart.getDate()).padStart(2, '0');

  return {
    date: `${yyyy}-${mon}-${dd}`,
    arrivalTime,
    leftTime,
    isOnline,
    productiveSeconds,
    unproductiveSeconds,
    neutralSeconds,
    desktimeSeconds,
    timeAtWorkSeconds,
    projectsSeconds,
    idleSeconds,
    coreSeconds,
    passiveSeconds,
    effectivenessPct,
    productivityPct,
    productivityBar,
    topApps,
  };
}

/**
 * Fetch and compute full daily DeskTime metrics (including Productivity Bar) for a single user & date.
 */
export async function getUserDailyDesktimeSummary(userId: string, dateStr?: string): Promise<DailyDesktimeMetrics | null> {
  const dayStart = dateStr ? parseLocalDate(dateStr) : new Date();
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setHours(23, 59, 59, 999);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isToday = dayStart.getTime() === today.getTime();

  const [userObj, attendance, entries, activityLogs, allRules, settings] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, teamId: true, desktopStatus: true, lastDesktopPing: true },
    }),
    prisma.attendance.findUnique({
      where: { userId_date: { userId, date: dayStart } },
    }),
    prisma.timeEntry.findMany({
      where: {
        userId,
        startTime: { gte: dayStart, lte: dayEnd },
      },
      orderBy: { startTime: 'asc' },
    }),
    prisma.activityLog.findMany({
      where: {
        userId,
        timestamp: { gte: dayStart, lte: dayEnd },
      },
      select: {
        appName: true,
        windowTitle: true,
        duration: true,
        category: true,
        timestamp: true,
      },
      orderBy: { timestamp: 'asc' },
    }),
    (prisma as any).teamProductivityRule.findMany(),
    prisma.settings.findUnique({ where: { id: 'global' } }),
  ]);

  if (!userObj) return null;

  return calculateMetricsFromRecords({
    dayStart,
    isToday,
    userObj,
    attendance,
    entries,
    activityLogs,
    allRules,
    workStartHour: settings?.workStartHour || '09:00',
    workEndHour: settings?.workEndHour || '20:00',
    includeTimeline: true,
  });
}

function parseLocalDate(dateStr: string): Date {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0);
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? new Date() : d;
}

function formatDateYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

export interface WeeklyDesktimeSummary {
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

/**
 * Fetch and compute Monday–Sunday weekly DeskTime summary for a single user.
 */
export async function getUserWeeklyDesktimeSummary(userId: string, anchorDateStr?: string): Promise<WeeklyDesktimeSummary | null> {
  const anchor = anchorDateStr ? parseLocalDate(anchorDateStr) : new Date();
  anchor.setHours(0, 0, 0, 0);

  const dayOfWeek = anchor.getDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const weekStart = new Date(anchor);
  weekStart.setDate(anchor.getDate() + diffToMonday);
  weekStart.setHours(0, 0, 0, 0);

  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [userObj, attendances, entries, activityLogs, allRules, settings] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, teamId: true, desktopStatus: true, lastDesktopPing: true },
    }),
    prisma.attendance.findMany({
      where: { userId, date: { gte: weekStart, lte: weekEnd } },
    }),
    prisma.timeEntry.findMany({
      where: { userId, startTime: { gte: weekStart, lte: weekEnd } },
      orderBy: { startTime: 'asc' },
    }),
    prisma.activityLog.findMany({
      where: { userId, timestamp: { gte: weekStart, lte: weekEnd } },
      select: {
        appName: true,
        windowTitle: true,
        duration: true,
        category: true,
        timestamp: true,
      },
      orderBy: { timestamp: 'asc' },
    }),
    (prisma as any).teamProductivityRule.findMany(),
    prisma.settings.findUnique({ where: { id: 'global' } }),
  ]);

  if (!userObj) return null;

  const workStartHour = settings?.workStartHour || '09:00';
  const workEndHour = settings?.workEndHour || '20:00';

  const attendanceByDate = new Map<string, { clockIn: Date; clockOut: Date | null }>();
  for (const a of attendances) {
    attendanceByDate.set(formatDateYMD(new Date(a.date)), a);
  }

  const entriesByDate = new Map<string, typeof entries>();
  for (const e of entries) {
    const key = formatDateYMD(new Date(e.startTime));
    const list = entriesByDate.get(key) || [];
    list.push(e);
    entriesByDate.set(key, list);
  }

  const logsByDate = new Map<string, typeof activityLogs>();
  for (const l of activityLogs) {
    const key = formatDateYMD(new Date(l.timestamp));
    const list = logsByDate.get(key) || [];
    list.push(l);
    logsByDate.set(key, list);
  }

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dailyBreakdown: WeeklyDayBreakdown[] = [];

  let productiveSeconds = 0;
  let unproductiveSeconds = 0;
  let neutralSeconds = 0;
  let idleSeconds = 0;
  let desktimeSeconds = 0;
  let timeAtWorkSeconds = 0;
  let coreSeconds = 0;
  let passiveSeconds = 0;
  let projectsSeconds = 0;
  let daysWorked = 0;

  const weeklyAppTotals = new Map<string, { appName: string; durationSec: number; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL' }>();

  for (let offset = 0; offset < 7; offset++) {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + offset);
    d.setHours(0, 0, 0, 0);
    const key = formatDateYMD(d);
    const isToday = d.getTime() === today.getTime();
    const isFuture = d.getTime() > today.getTime();
    const dow = d.getDay();
    const isWeekend = dow === 0 || dow === 6;

    const dayMetrics = calculateMetricsFromRecords({
      dayStart: d,
      isToday,
      userObj,
      attendance: attendanceByDate.get(key) || null,
      entries: entriesByDate.get(key) || [],
      activityLogs: logsByDate.get(key) || [],
      allRules,
      workStartHour,
      workEndHour,
      includeTimeline: true,
    });

    productiveSeconds += dayMetrics.productiveSeconds;
    unproductiveSeconds += dayMetrics.unproductiveSeconds;
    neutralSeconds += dayMetrics.neutralSeconds;
    idleSeconds += dayMetrics.idleSeconds;
    desktimeSeconds += dayMetrics.desktimeSeconds;
    timeAtWorkSeconds += dayMetrics.timeAtWorkSeconds;
    coreSeconds += dayMetrics.coreSeconds;
    passiveSeconds += dayMetrics.passiveSeconds;
    projectsSeconds += dayMetrics.projectsSeconds;

    if (dayMetrics.timeAtWorkSeconds > 0 || dayMetrics.arrivalTime) {
      daysWorked += 1;
    }

    for (const app of dayMetrics.topApps || []) {
      const existing = weeklyAppTotals.get(app.appName);
      if (existing) {
        existing.durationSec += app.durationSec;
      } else {
        weeklyAppTotals.set(app.appName, { ...app });
      }
    }

    dailyBreakdown.push({
      date: key,
      dayLabel: dayNames[dow],
      isToday,
      isFuture,
      isWeekend,
      productiveSeconds: dayMetrics.productiveSeconds,
      unproductiveSeconds: dayMetrics.unproductiveSeconds,
      neutralSeconds: dayMetrics.neutralSeconds,
      idleSeconds: dayMetrics.idleSeconds,
      desktimeSeconds: dayMetrics.desktimeSeconds,
      timeAtWorkSeconds: dayMetrics.timeAtWorkSeconds,
      coreSeconds: dayMetrics.coreSeconds,
      passiveSeconds: dayMetrics.passiveSeconds,
      projectsSeconds: dayMetrics.projectsSeconds,
      arrivalTime: dayMetrics.arrivalTime,
      leftTime: dayMetrics.leftTime,
      effectivenessPct: dayMetrics.effectivenessPct,
      productivityPct: dayMetrics.productivityPct,
    });
  }

  const productivityPct =
    desktimeSeconds > 0 ? Math.min(100, Number(((productiveSeconds / desktimeSeconds) * 100).toFixed(2))) : 0;
  const effectivenessPct =
    timeAtWorkSeconds > 0 ? Math.min(100, Number(((productiveSeconds / timeAtWorkSeconds) * 100).toFixed(2))) : 0;
  const avgWorkSecondsPerDay = daysWorked > 0 ? Math.round(timeAtWorkSeconds / daysWorked) : 0;

  const topApps = Array.from(weeklyAppTotals.values())
    .sort((a, b) => b.durationSec - a.durationSec)
    .slice(0, 12);

  return {
    weekStart: formatDateYMD(weekStart),
    weekEnd: formatDateYMD(weekEnd),
    daysWorked,
    avgWorkSecondsPerDay,
    productiveSeconds,
    unproductiveSeconds,
    neutralSeconds,
    desktimeSeconds,
    timeAtWorkSeconds,
    projectsSeconds,
    idleSeconds,
    coreSeconds,
    passiveSeconds,
    effectivenessPct,
    productivityPct,
    dailyBreakdown,
    topApps,
  };
}
