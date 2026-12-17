import redis from '../config/redis';
import { buildReportPdfBuffer } from '../controllers/report.controller';
import { EmailService } from './email.service';

export const DEFAULT_WEEKLY_REPORT_EMAIL =
  process.env.WEEKLY_REPORT_EMAIL || 'navya.rastogi@steadyrabbit.in';

const formatDuration = (totalSecs: number) => {
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  return `${h}h ${m}m`;
};

function getISTParts(now = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return {
    weekday: get('weekday'), // 'Mon', 'Tue', ...
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
  };
}

function makeISTDate(year: number, month: number, day: number, endOfDay = false): Date {
  const hh = endOfDay ? '23:59:59.999' : '00:00:00.000';
  const mmStr = String(month).padStart(2, '0');
  const ddStr = String(day).padStart(2, '0');
  return new Date(`${year}-${mmStr}-${ddStr}T${hh}+05:30`);
}

function shiftCalendarDay(year: number, month: number, day: number, deltaDays: number) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Compute the previous completed Monday–Sunday week in Asia/Kolkata.
 */
export function getPreviousCompletedWeekRangeIST(now = new Date()): {
  startDate: Date;
  endDate: Date;
  mondayKey: string;
} {
  const ist = getISTParts(now);
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dow = weekdayMap[ist.weekday] ?? 1;
  const diffToCurrentMonday = dow === 0 ? -6 : 1 - dow;
  const currMon = shiftCalendarDay(ist.year, ist.month, ist.day, diffToCurrentMonday);
  const prevMon = shiftCalendarDay(currMon.year, currMon.month, currMon.day, -7);
  const prevSun = shiftCalendarDay(prevMon.year, prevMon.month, prevMon.day, 6);

  const mondayKey = `${currMon.year}-${String(currMon.month).padStart(2, '0')}-${String(currMon.day).padStart(2, '0')}`;
  return {
    startDate: makeISTDate(prevMon.year, prevMon.month, prevMon.day, false),
    endDate: makeISTDate(prevSun.year, prevSun.month, prevSun.day, true),
    mondayKey,
  };
}

/**
 * Compute the current week (Monday 00:00 IST through today 23:59:59 IST).
 */
export function getCurrentWeekRangeIST(now = new Date()): { startDate: Date; endDate: Date } {
  const ist = getISTParts(now);
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dow = weekdayMap[ist.weekday] ?? 1;
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const currMon = shiftCalendarDay(ist.year, ist.month, ist.day, diffToMonday);
  return {
    startDate: makeISTDate(currMon.year, currMon.month, currMon.day, false),
    endDate: makeISTDate(ist.year, ist.month, ist.day, true),
  };
}

/**
 * Generate the Reports section PDF and email it to the requested recipient(s).
 */
export async function dispatchWeeklyReportPdfEmail(params: {
  toEmail: string | string[];
  startDate: Date;
  endDate: Date;
  isSample?: boolean;
}) {
  const pdf = await buildReportPdfBuffer({
    startDate: params.startDate,
    endDate: params.endDate,
    stream: 'ALL',
  });

  return EmailService.sendWeeklyReportPdfEmail({
    toEmail: params.toEmail,
    startDate: params.startDate,
    endDate: params.endDate,
    pdfBuffer: pdf.buffer,
    filename: pdf.filename,
    totalEmployees: pdf.totalEmployees,
    totalHoursFormatted: formatDuration(pdf.totalHoursSec),
    totalProductiveFormatted: formatDuration(pdf.totalProductiveSec),
    avgEfficiencyPct: pdf.avgEfficiencyPct,
    isSample: params.isSample,
  });
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let checkRunning = false;

/**
 * Automatically send the previous Monday–Sunday Reports PDF every Monday morning (>= 09:00 IST)
 * to navya.rastogi@steadyrabbit.in, guarded by a Redis idempotency lock so each Monday sends once.
 */
export function startWeeklyReportScheduler() {
  if (schedulerTimer) return;

  const checkAndSend = async () => {
    if (checkRunning) return;
    checkRunning = true;
    try {
      const ist = getISTParts(new Date());
      if (ist.weekday !== 'Mon' || ist.hour < 9) {
        return;
      }

      const { startDate, endDate, mondayKey } = getPreviousCompletedWeekRangeIST(new Date());
      const redisKey = `weekly_report_sent:${mondayKey}`;
      const acquired = await redis.set(redisKey, '1', 'EX', 14 * 24 * 3600, 'NX').catch(() => null);
      if (!acquired) {
        return;
      }

      try {
        await dispatchWeeklyReportPdfEmail({
          toEmail: DEFAULT_WEEKLY_REPORT_EMAIL,
          startDate,
          endDate,
          isSample: false,
        });
        console.log(`📅 [WeeklyReportScheduler] Automated Monday report sent to ${DEFAULT_WEEKLY_REPORT_EMAIL} for ${mondayKey}.`);
      } catch (sendErr: any) {
        await redis.del(redisKey).catch(() => {});
        console.error('❌ [WeeklyReportScheduler] Failed to send Monday report:', sendErr?.message || sendErr);
      }
    } finally {
      checkRunning = false;
    }
  };

  setTimeout(() => {
    checkAndSend().catch(() => {});
  }, 15000);
  schedulerTimer = setInterval(() => {
    checkAndSend().catch(() => {});
  }, 60 * 1000);

  console.log(`📅 [WeeklyReportScheduler] Active: sends Reports PDF every Monday >= 09:00 IST to ${DEFAULT_WEEKLY_REPORT_EMAIL}`);
}
