import prisma from '../config/db';
import { resolveAutonomousCategory } from './productivityDictionary';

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

    const duration = Math.max(0, Math.floor((endMs - start.getTime()) / 1000));
    if (entry.isIdle) {
      idleSeconds += duration;
    } else {
      desktimeSeconds += duration;
      if (entry.projectId) {
        projectsSeconds += duration;
      }
      if (entry.isManual) {
        manualActiveSeconds += duration;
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
        coreSeconds += duration;
      } else {
        passiveSeconds += duration;
      }
    }
  }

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

  // Account for any manual/reconciled active entries that don't have per-10s ActivityLogs
  const loggedNonIdleTotal = rawProdSec + rawUnprodSec + rawNeutralSec;
  if (manualActiveSeconds > 0 && desktimeSeconds > loggedNonIdleTotal) {
    rawProdSec += Math.min(manualActiveSeconds, desktimeSeconds - loggedNonIdleTotal);
  }

  // Bound category totals cleanly within active desktimeSeconds
  let productiveSeconds = Math.min(desktimeSeconds, rawProdSec);
  const unproductiveSeconds = Math.min(Math.max(0, desktimeSeconds - productiveSeconds), rawUnprodSec);
  const neutralSeconds = Math.max(0, desktimeSeconds - productiveSeconds - unproductiveSeconds);

  // If employee has active time but zero activity logs (e.g., manual entry only), align gracefully
  if (desktimeSeconds > 0 && activityLogs.length === 0 && manualActiveSeconds === 0) {
    productiveSeconds = desktimeSeconds;
  }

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

  const elapsedSpanSeconds =
    earliestStart && endBoundaryMs ? Math.max(0, Math.floor((endBoundaryMs - earliestStart.getTime()) / 1000)) : 0;

  // Time at work matches DeskTime semantics: span from Arrival -> Left/Now (at least active + idle time)
  const timeAtWorkSeconds = Math.max(elapsedSpanSeconds, desktimeSeconds + idleSeconds);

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
    const scale = totalRawAppsSec > desktimeSeconds && desktimeSeconds > 0 ? desktimeSeconds / totalRawAppsSec : 1;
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
