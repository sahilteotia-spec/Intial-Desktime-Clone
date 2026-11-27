import prisma from '../config/db';
import { resolveAutonomousCategory } from './productivityDictionary';

export interface ShiftMetrics {
  totalTimeSec: number;
  activeTimeSec: number;
  idleTimeSec: number;
  productiveTimeSec: number;
  unproductiveTimeSec: number;
  neutralTimeSec: number;
  productivityScore: number;
}

export interface ReportRow {
  userId: string;
  employeeName: string;
  teamName: string;
  totalTimeSec: number;
  activeTimeSec: number;
  coreTimeSec: number;
  passiveTimeSec: number;
  idleTimeSec: number;
  productiveTimeSec: number;
  unproductiveTimeSec: number;
  neutralTimeSec: number;
  productivityScore: number; // percentage
  coreMetrics: ShiftMetrics;
  passiveMetrics: ShiftMetrics;
}

export interface DailyAttendanceRow {
  date: string; // YYYY-MM-DD
  formattedDate: string; // DD-MMM-YYYY
  dayOfWeek: string; // Mon, Tue, etc.
  isWeekend: boolean;
  userId: string;
  employeeName: string;
  teamName: string;
  status: 'Present' | 'Weekend' | 'Absent';
  clockInTime: string;
  clockOutTime: string;
  coreTimeSec: number;
  coreProductiveSec: number;
  coreUnproductiveSec: number;
  coreIdleSec: number;
  passiveTimeSec: number;
  passiveProductiveSec: number;
  passiveUnproductiveSec: number;
  passiveIdleSec: number;
  totalTimeSec: number;
  totalProductiveSec: number;
  totalUnproductiveSec: number;
  totalIdleSec: number;
  productivityScore: number;
}

function resolveEntryEndTime(entry: any, userObj: any, forDateStr?: string): Date {
  if (entry.endTime) return new Date(entry.endTime);

  const start = new Date(entry.startTime);
  const isToday = new Date().toDateString() === start.toDateString();

  if (isToday) {
    const lastPing = userObj.lastDesktopPing ? new Date(userObj.lastDesktopPing) : null;
    const isPingRecent = lastPing && (Date.now() - lastPing.getTime()) < 5 * 60 * 1000;

    if (isPingRecent) {
      // Actively online / tracking right now
      return new Date();
    }

    // Disconnected / offline: cap at last known ping or last activity log timestamp
    let fallbackEnd = start;
    if (lastPing && lastPing > fallbackEnd) {
      fallbackEnd = lastPing;
    }
    if (entry.activityLogs && entry.activityLogs.length > 0) {
      const lastLog = entry.activityLogs[entry.activityLogs.length - 1];
      const logTime = new Date((lastLog as any).timestamp || (lastLog as any).createdAt || 0);
      if (logTime > fallbackEnd) {
        fallbackEnd = logTime;
      }
    }
    return fallbackEnd;
  } else {
    // Past day entry that was left unclosed
    let fallbackEnd = new Date(start.getTime() + 8 * 3600 * 1000);
    if (userObj.lastDesktopPing) {
      const pingDate = new Date(userObj.lastDesktopPing);
      if (pingDate.toDateString() === start.toDateString() && pingDate > start) {
        fallbackEnd = pingDate;
      }
    }
    if (entry.activityLogs && entry.activityLogs.length > 0) {
      const lastLog = entry.activityLogs[entry.activityLogs.length - 1];
      const logTime = new Date((lastLog as any).timestamp || (lastLog as any).createdAt || 0);
      if (logTime > start && logTime < fallbackEnd) {
        fallbackEnd = logTime;
      }
    }
    return fallbackEnd;
  }
}

export class ReportService {
  static async getReportData(filters: {
    startDate: Date;
    endDate: Date;
    teamId?: string;
    userId?: string;
  }): Promise<ReportRow[]> {
    const { startDate, endDate, teamId, userId } = filters;

    // Build user filter - Include all active users (both Employees and Admins)
    const userWhere: any = {
      isActive: true,
    };
    if (userId) {
      userWhere.id = userId;
    }
    if (teamId) {
      userWhere.teamId = teamId;
    }

    // Auto-close any orphaned entries from past days to prevent runaway calculations
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    await prisma.timeEntry.updateMany({
      where: {
        startTime: { lt: today },
        endTime: null,
      },
      data: {
        endTime: new Date(today.getTime() - 1000),
      },
    });

    // Fetch users with their time entries and activity logs in the date range
    const users = await prisma.user.findMany({
      where: userWhere,
      include: {
        team: true,
        timeEntries: {
          where: {
            startTime: { gte: startDate, lte: endDate },
          },
          include: {
            activityLogs: true,
          },
        },
      },
    });

    // Fetch all productivity rules and global settings for shift evaluation
    const [allRules, settings] = await Promise.all([
      (prisma as any).teamProductivityRule.findMany(),
      prisma.settings.findUnique({ where: { id: 'global' } }),
    ]);

    const [startH, startM] = (settings?.workStartHour || '09:00').split(':').map(Number);
    const [endH, endM] = (settings?.workEndHour || '20:00').split(':').map(Number);
    const workStart = startH + (startM || 0) / 60;
    const workEnd = endH + (endM || 0) / 60;

    const reportData: ReportRow[] = [];

    for (const u of users) {
      const teamRules = allRules.filter((r: any) => r.teamId === u.teamId);
      const globalRules = allRules.filter((r: any) => !r.teamId);

      const resolveCategory = (appName: string, windowTitle: string = '', fallbackCat?: string) =>
        resolveAutonomousCategory(appName, windowTitle, u.teamId, allRules);

      let coreTotalSec = 0;
      let coreIdleSec = 0;
      let coreProdSec = 0;
      let coreUnprodSec = 0;

      let passiveTotalSec = 0;
      let passiveIdleSec = 0;
      let passiveProdSec = 0;
      let passiveUnprodSec = 0;

      for (const entry of u.timeEntries) {
        const start = new Date(entry.startTime);
        const end = resolveEntryEndTime(entry, u);

        let durationSec = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
        if (durationSec > 8 * 3600) {
          durationSec = 8 * 3600;
        }

        const day = start.getDay();
        const isWeekend = day === 0 || day === 6;
        const startHours = start.getHours() + start.getMinutes() / 60;
        const isCoreShift = !isWeekend && (workStart <= workEnd
          ? (startHours >= workStart && startHours < workEnd)
          : (startHours >= workStart || startHours < workEnd));

        if (isCoreShift) {
          coreTotalSec += durationSec;
          if (entry.isIdle) {
            coreIdleSec += durationSec;
          } else {
            if (entry.activityLogs.length > 0) {
              for (const log of entry.activityLogs) {
                const cat = resolveCategory(log.appName, log.windowTitle || '', log.category);
                if (cat === 'PRODUCTIVE') coreProdSec += log.duration;
                else if (cat === 'UNPRODUCTIVE') coreUnprodSec += log.duration;
              }
            } else {
              coreProdSec += Math.floor(durationSec * 0.7);
            }
          }
        } else {
          passiveTotalSec += durationSec;
          if (entry.isIdle) {
            passiveIdleSec += durationSec;
          } else {
            if (entry.activityLogs.length > 0) {
              for (const log of entry.activityLogs) {
                const cat = resolveCategory(log.appName, log.windowTitle || '', log.category);
                if (cat === 'PRODUCTIVE') passiveProdSec += log.duration;
                else if (cat === 'UNPRODUCTIVE') passiveUnprodSec += log.duration;
              }
            } else {
              passiveProdSec += Math.floor(durationSec * 0.7);
            }
          }
        }
      }

      // Reconcile Core active, prod, unprod, neutral
      const coreActiveSec = Math.max(0, coreTotalSec - coreIdleSec);
      coreProdSec = Math.min(coreActiveSec, coreProdSec);
      coreUnprodSec = Math.min(Math.max(0, coreActiveSec - coreProdSec), coreUnprodSec);
      const coreNeutralSec = Math.max(0, coreActiveSec - coreProdSec - coreUnprodSec);
      const coreScore = coreTotalSec >= 60 ? Math.round((coreProdSec / coreTotalSec) * 100) : 0;

      // Reconcile Passive active, prod, unprod, neutral
      const passiveActiveSec = Math.max(0, passiveTotalSec - passiveIdleSec);
      passiveProdSec = Math.min(passiveActiveSec, passiveProdSec);
      passiveUnprodSec = Math.min(Math.max(0, passiveActiveSec - passiveProdSec), passiveUnprodSec);
      const passiveNeutralSec = Math.max(0, passiveActiveSec - passiveProdSec - passiveUnprodSec);
      const passiveScore = passiveTotalSec >= 60 ? Math.round((passiveProdSec / passiveTotalSec) * 100) : 0;

      // Reconcile Combined
      const totalTimeSec = coreTotalSec + passiveTotalSec;
      const idleTimeSec = coreIdleSec + passiveIdleSec;
      const activeTimeSec = coreActiveSec + passiveActiveSec;
      const productiveTimeSec = coreProdSec + passiveProdSec;
      const unproductiveTimeSec = coreUnprodSec + passiveUnprodSec;
      const neutralTimeSec = coreNeutralSec + passiveNeutralSec;
      const productivityScore = totalTimeSec >= 60 ? Math.round((productiveTimeSec / totalTimeSec) * 100) : 0;

      reportData.push({
        userId: u.id,
        employeeName: `${u.firstName} ${u.lastName}`,
        teamName: u.team ? u.team.name : 'No Team',
        totalTimeSec,
        activeTimeSec,
        coreTimeSec: coreTotalSec,
        passiveTimeSec: passiveTotalSec,
        idleTimeSec,
        productiveTimeSec,
        unproductiveTimeSec,
        neutralTimeSec,
        productivityScore,
        coreMetrics: {
          totalTimeSec: coreTotalSec,
          activeTimeSec: coreActiveSec,
          idleTimeSec: coreIdleSec,
          productiveTimeSec: coreProdSec,
          unproductiveTimeSec: coreUnprodSec,
          neutralTimeSec: coreNeutralSec,
          productivityScore: coreScore,
        },
        passiveMetrics: {
          totalTimeSec: passiveTotalSec,
          activeTimeSec: passiveActiveSec,
          idleTimeSec: passiveIdleSec,
          productiveTimeSec: passiveProdSec,
          unproductiveTimeSec: passiveUnprodSec,
          neutralTimeSec: passiveNeutralSec,
          productivityScore: passiveScore,
        },
      });
    }

    return reportData;
  }

  static async getDailyAttendanceLedger(filters: {
    startDate: Date;
    endDate: Date;
    teamId?: string;
    userId?: string;
  }): Promise<DailyAttendanceRow[]> {
    const { startDate, endDate, teamId, userId } = filters;

    const userWhere: any = {
      isActive: true,
    };
    if (userId) userWhere.id = userId;
    if (teamId) userWhere.teamId = teamId;

    const [users, allAttendances, allRules, settings] = await Promise.all([
      prisma.user.findMany({
        where: userWhere,
        include: {
          team: true,
          timeEntries: {
            where: {
              startTime: { gte: startDate, lte: endDate },
            },
            include: {
              activityLogs: true,
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: {
          date: { gte: startDate, lte: endDate },
          ...(userId ? { userId } : {}),
        },
      }),
      (prisma as any).teamProductivityRule.findMany(),
      prisma.settings.findUnique({ where: { id: 'global' } }),
    ]);

    const [startH, startM] = (settings?.workStartHour || '09:00').split(':').map(Number);
    const [endH, endM] = (settings?.workEndHour || '20:00').split(':').map(Number);
    const workStart = startH + (startM || 0) / 60;
    const workEnd = endH + (endM || 0) / 60;

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const formatTimeOnly = (d: Date | null) => {
      if (!d) return '-';
      const hours = d.getHours();
      const minutes = d.getMinutes();
      const ampm = hours >= 12 ? 'PM' : 'AM';
      const formattedHours = hours % 12 || 12;
      const formattedMinutes = minutes < 10 ? `0${minutes}` : minutes;
      return `${formattedHours}:${formattedMinutes} ${ampm}`;
    };

    const dailyRows: DailyAttendanceRow[] = [];

    const curDate = new Date(startDate);
    curDate.setHours(0, 0, 0, 0);
    const stopDate = new Date(endDate);
    stopDate.setHours(23, 59, 59, 999);

    while (curDate <= stopDate) {
      const year = curDate.getFullYear();
      const month = String(curDate.getMonth() + 1).padStart(2, '0');
      const day = String(curDate.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;
      const formattedDate = `${day}-${monthNames[curDate.getMonth()]}-${year}`;
      const dayOfWeek = dayNames[curDate.getDay()];
      const isWeekend = curDate.getDay() === 0 || curDate.getDay() === 6;

      const dateStart = new Date(curDate);
      dateStart.setHours(0, 0, 0, 0);
      const dateEnd = new Date(curDate);
      dateEnd.setHours(23, 59, 59, 999);

      for (const u of users) {
        const teamRules = allRules.filter((r: any) => r.teamId === u.teamId);
        const globalRules = allRules.filter((r: any) => !r.teamId);

        const resolveCategory = (appName: string, windowTitle: string = '', fallbackCat?: string) =>
          resolveAutonomousCategory(appName, windowTitle, u.teamId, allRules);

        const att = allAttendances.find((a) => {
          if (a.userId !== u.id) return false;
          const aDate = new Date(a.date);
          const aClockIn = a.clockIn ? new Date(a.clockIn) : null;
          if (aDate.toISOString().split('T')[0] === dateStr) return true;
          if (aDate >= dateStart && aDate <= dateEnd) return true;
          if (aClockIn && aClockIn >= dateStart && aClockIn <= dateEnd) return true;
          return Math.abs(aDate.getTime() - dateStart.getTime()) <= 14 * 3600 * 1000;
        });

        const dayEntries = u.timeEntries.filter((e) => {
          const st = new Date(e.startTime);
          return st >= dateStart && st <= dateEnd;
        });

        let coreTotalSec = 0;
        let coreIdleSec = 0;
        let coreProdSec = 0;

        let passiveTotalSec = 0;
        let passiveIdleSec = 0;
        let passiveProdSec = 0;

        for (const entry of dayEntries) {
          const start = new Date(entry.startTime);
          const end = resolveEntryEndTime(entry, u, dateStr);
          let durationSec = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
          if (durationSec > 8 * 3600) durationSec = 8 * 3600;

          const startHours = start.getHours() + start.getMinutes() / 60;
          const isCore = !isWeekend && (workStart <= workEnd
            ? (startHours >= workStart && startHours < workEnd)
            : (startHours >= workStart || startHours < workEnd));

          if (isCore) {
            coreTotalSec += durationSec;
            if (entry.isIdle) {
              coreIdleSec += durationSec;
            } else {
              if (entry.activityLogs.length > 0) {
                for (const log of entry.activityLogs) {
                  const cat = resolveCategory(log.appName, log.windowTitle || '', log.category);
                  if (cat === 'PRODUCTIVE') coreProdSec += log.duration;
                }
              } else {
                coreProdSec += Math.floor(durationSec * 0.7);
              }
            }
          } else {
            passiveTotalSec += durationSec;
            if (entry.isIdle) {
              passiveIdleSec += durationSec;
            } else {
              if (entry.activityLogs.length > 0) {
                for (const log of entry.activityLogs) {
                  const cat = resolveCategory(log.appName, log.windowTitle || '', log.category);
                  if (cat === 'PRODUCTIVE') passiveProdSec += log.duration;
                }
              } else {
                passiveProdSec += Math.floor(durationSec * 0.7);
              }
            }
          }
        }

        const coreActive = Math.max(0, coreTotalSec - coreIdleSec);
        coreProdSec = Math.min(coreActive, coreProdSec);
        const coreUnprodSec = Math.max(0, coreActive - coreProdSec);

        const passiveActive = Math.max(0, passiveTotalSec - passiveIdleSec);
        passiveProdSec = Math.min(passiveActive, passiveProdSec);
        const passiveUnprodSec = Math.max(0, passiveActive - passiveProdSec);

        const totalTimeSec = coreTotalSec + passiveTotalSec;
        const totalIdleSec = coreIdleSec + passiveIdleSec;
        const totalProductiveSec = coreProdSec + passiveProdSec;
        const totalUnproductiveSec = coreUnprodSec + passiveUnprodSec;
        const score = totalTimeSec >= 60 ? Math.round((totalProductiveSec / totalTimeSec) * 100) : 0;

        let status: 'Present' | 'Weekend' | 'Absent' = 'Absent';
        if (att || totalTimeSec > 0) {
          status = 'Present';
        } else if (isWeekend) {
          status = 'Weekend';
        }

        const isToday = dateStr === new Date().toISOString().split('T')[0];
        const lastPing = u.lastDesktopPing ? new Date(u.lastDesktopPing) : null;
        const isCurrentlyActive = isToday && lastPing && (Date.now() - lastPing.getTime()) < 5 * 60 * 1000;

        let calculatedClockOut: string = '-';
        if (att && att.clockOut) {
          calculatedClockOut = formatTimeOnly(new Date(att.clockOut));
        } else if (isCurrentlyActive) {
          // Employee is actively working right now! Do not display intermediate interval as clock-out.
          calculatedClockOut = '-';
        } else {
          // Employee is offline, finished working for the day, or looking at a past day
          let lastActiveTime: Date | null = null;

          if (dayEntries.length > 0) {
            const lastEntry = dayEntries[dayEntries.length - 1];
            const end = resolveEntryEndTime(lastEntry, u, dateStr);
            if (end && end.getTime() > new Date(lastEntry.startTime).getTime()) {
              lastActiveTime = end;
            }
          }

          if (lastPing) {
            const pingDateStr = lastPing.toISOString().split('T')[0];
            if (pingDateStr === dateStr) {
              if (!lastActiveTime || lastPing.getTime() > lastActiveTime.getTime()) {
                lastActiveTime = lastPing;
              }
            }
          }

          if (lastActiveTime && (totalTimeSec > 0 || att)) {
            calculatedClockOut = formatTimeOnly(lastActiveTime);
          }
        }

        dailyRows.push({
          date: dateStr,
          formattedDate,
          dayOfWeek,
          isWeekend,
          userId: u.id,
          employeeName: `${u.firstName} ${u.lastName}`,
          teamName: u.team ? u.team.name : 'No Team',
          status,
          clockInTime: att ? formatTimeOnly(new Date(att.clockIn)) : (dayEntries.length > 0 ? formatTimeOnly(new Date(dayEntries[0].startTime)) : '-'),
          clockOutTime: calculatedClockOut,
          coreTimeSec: coreTotalSec,
          coreProductiveSec: coreProdSec,
          coreUnproductiveSec: coreUnprodSec,
          coreIdleSec,
          passiveTimeSec: passiveTotalSec,
          passiveProductiveSec: passiveProdSec,
          passiveUnproductiveSec: passiveUnprodSec,
          passiveIdleSec,
          totalTimeSec,
          totalProductiveSec,
          totalUnproductiveSec,
          totalIdleSec,
          productivityScore: score,
        });
      }

      curDate.setDate(curDate.getDate() + 1);
    }

    return dailyRows;
  }
}
