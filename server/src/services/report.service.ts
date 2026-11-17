import prisma from '../config/db';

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
}

export class ReportService {
  static async getReportData(filters: {
    startDate: Date;
    endDate: Date;
    teamId?: string;
    userId?: string;
  }): Promise<ReportRow[]> {
    const { startDate, endDate, teamId, userId } = filters;

    // Build user filter - Exclude ADMIN users so only employees are reported on
    const userWhere: any = {
      isActive: true,
      role: {
        name: { not: 'ADMIN' },
      },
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

      const resolveCategory = (appName: string, windowTitle: string = '', fallbackCat: string = 'NEUTRAL') => {
        const text = `${appName} ${windowTitle}`.toLowerCase();
        if (u.teamId) {
          const tr = teamRules.find((r: any) => (r.pattern && text.includes(r.pattern.toLowerCase())) || text.includes(r.appName.toLowerCase()));
          if (tr) return tr.category;
        }
        const gr = globalRules.find((r: any) => (r.pattern && text.includes(r.pattern.toLowerCase())) || text.includes(r.appName.toLowerCase()));
        if (gr) return gr.category;
        return fallbackCat;
      };

      let totalTimeSec = 0;
      let idleTimeSec = 0;
      let coreTimeSec = 0;
      let passiveTimeSec = 0;
      let productiveTimeSec = 0;
      let unproductiveTimeSec = 0;

      for (const entry of u.timeEntries) {
        const start = new Date(entry.startTime);
        let end = entry.endTime ? new Date(entry.endTime) : null;

        if (!end) {
          const isToday = new Date().toDateString() === start.toDateString();
          end = isToday ? new Date() : new Date(start.getTime() + 8 * 3600 * 1000);
        }

        // Cap single entry duration to maximum realistic duration (8 hours) to prevent phantom time
        let durationSec = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
        if (durationSec > 8 * 3600) {
          durationSec = 8 * 3600;
        }

        totalTimeSec += durationSec;

        if (entry.isIdle) {
          idleTimeSec += durationSec;
        } else {
          // Dynamic Core shift (from Admin Settings) vs Passive overtime
          const startHours = start.getHours() + start.getMinutes() / 60;
          const isCoreShift = workStart <= workEnd
            ? (startHours >= workStart && startHours < workEnd)
            : (startHours >= workStart || startHours < workEnd);

          if (isCoreShift) {
            coreTimeSec += durationSec;
          } else {
            passiveTimeSec += durationSec;
          }

          // If not idle, look at app activity categories using team rules
          if (entry.activityLogs.length > 0) {
            for (const log of entry.activityLogs) {
              const cat = resolveCategory(log.appName, log.windowTitle || '', log.category);
              if (cat === 'PRODUCTIVE') {
                productiveTimeSec += log.duration;
              } else if (cat === 'UNPRODUCTIVE') {
                unproductiveTimeSec += log.duration;
              }
            }
          } else {
            // Default split if no activity logs exist
            productiveTimeSec += Math.floor(durationSec * 0.7); // default 70% productive
          }
        }
      }

      // Neutral time is what remains of active time
      const activeTimeSec = Math.max(0, totalTimeSec - idleTimeSec);
      productiveTimeSec = Math.min(activeTimeSec, productiveTimeSec);
      unproductiveTimeSec = Math.min(Math.max(0, activeTimeSec - productiveTimeSec), unproductiveTimeSec);
      const neutralTimeSec = Math.max(0, activeTimeSec - productiveTimeSec - unproductiveTimeSec);

      // Productivity Score: productive time as a percentage of total tracked time
      const productivityScore = totalTimeSec > 0 
        ? Math.round((productiveTimeSec / totalTimeSec) * 100) 
        : 0;

      reportData.push({
        userId: u.id,
        employeeName: `${u.firstName} ${u.lastName}`,
        teamName: u.team ? u.team.name : 'No Team',
        totalTimeSec,
        activeTimeSec,
        coreTimeSec,
        passiveTimeSec,
        idleTimeSec,
        productiveTimeSec,
        unproductiveTimeSec,
        neutralTimeSec,
        productivityScore,
      });
    }

    return reportData;
  }
}
