import prisma from '../config/db';

export interface ReportRow {
  userId: string;
  employeeName: string;
  teamName: string;
  totalTimeSec: number;
  activeTimeSec: number;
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

    // Build user filter
    const userWhere: any = { isActive: true };
    if (userId) {
      userWhere.id = userId;
    }
    if (teamId) {
      userWhere.teamId = teamId;
    }

    // Fetch users with their time entries and activity logs in the date range
    const users = await prisma.user.findMany({
      where: userWhere,
      include: {
        team: true,
        timeEntries: {
          where: {
            startTime: { gte: startDate },
            OR: [
              { endTime: null },
              { endTime: { lte: endDate } },
            ],
          },
          include: {
            activityLogs: true,
          },
        },
      },
    });

    const reportData: ReportRow[] = [];

    for (const u of users) {
      let totalTimeSec = 0;
      let idleTimeSec = 0;
      let productiveTimeSec = 0;
      let unproductiveTimeSec = 0;

      for (const entry of u.timeEntries) {
        const start = new Date(entry.startTime);
        const end = entry.endTime ? new Date(entry.endTime) : new Date();
        const durationSec = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));

        totalTimeSec += durationSec;

        if (entry.isIdle) {
          idleTimeSec += durationSec;
        } else {
          // If not idle, look at app activity categories
          if (entry.activityLogs.length > 0) {
            for (const log of entry.activityLogs) {
              if (log.category === 'PRODUCTIVE') {
                productiveTimeSec += log.duration;
              } else if (log.category === 'UNPRODUCTIVE') {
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
