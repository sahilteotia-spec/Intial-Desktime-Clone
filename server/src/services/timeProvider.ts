import { Attendance, TimeEntry, ActivityLog, Screenshot } from '@prisma/client';
import prisma from '../config/db';

export interface ITimeTrackingProvider {
  clockIn(userId: string, timestamp: Date, latitude?: number, longitude?: number, locationSource?: string): Promise<Attendance>;
  clockOut(userId: string, timestamp: Date, latitude?: number, longitude?: number): Promise<Attendance>;
  logTimeEntry(
    userId: string,
    data: {
      projectId?: string;
      taskId?: string;
      startTime: Date;
      endTime?: Date;
      description?: string;
      activityLevel?: number;
      isIdle?: boolean;
      isManual?: boolean;
    }
  ): Promise<TimeEntry>;
  logActivity(
    userId: string,
    logs: {
      timeEntryId?: string;
      appName: string;
      windowTitle?: string;
      url?: string;
      duration: number;
      category: string;
      timestamp: Date;
    }[]
  ): Promise<void>;
  uploadScreenshot(
    userId: string,
    data: {
      timeEntryId?: string;
      imageUrl: string;
      appName?: string;
      isBlurred: boolean;
      timestamp: Date;
    }
  ): Promise<Screenshot>;
  syncOfflineData(
    userId: string,
    offlineData: {
      clockIn?: Date;
      clockOut?: Date;
      timeEntries: {
        projectId?: string;
        taskId?: string;
        startTime: Date;
        endTime: Date;
        description?: string;
        activityLevel?: number;
        isIdle?: boolean;
        isManual?: boolean;
      }[];
      activityLogs: {
        appName: string;
        windowTitle?: string;
        url?: string;
        duration: number;
        category: string;
        timestamp: Date;
      }[];
    }
  ): Promise<any>;
}

export class LocalTimeTrackingProvider implements ITimeTrackingProvider {
  private calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c; // Distance in km
  }

  async clockIn(userId: string, timestamp: Date, latitude?: number, longitude?: number, locationSource?: string): Promise<Attendance> {
    const localDate = new Date(timestamp);
    localDate.setHours(0, 0, 0, 0);

    // Get company settings to determine lateness
    const settings = await prisma.settings.findUnique({ where: { id: 'global' } });
    let status = 'PRESENT';
    if (settings) {
      const [startHour, startMin] = settings.workStartHour.split(':').map(Number);
      const clockInHour = timestamp.getHours();
      const clockInMin = timestamp.getMinutes();
      if (clockInHour > startHour || (clockInHour === startHour && clockInMin > startMin)) {
        status = 'LATE';
      }
    }

    // Remote job setup: clock-in itself is never flagged.
    let locationFlagged = false;

    return await prisma.attendance.upsert({
      where: {
        userId_date: {
          userId,
          date: localDate,
        },
      },
      update: {
        clockOut: null,
        clockInLatitude: latitude,
        clockInLongitude: longitude,
        locationSource: locationSource || 'ISP_IP',
        locationFlagged: locationFlagged,
      },
      create: {
        userId,
        date: localDate,
        clockIn: timestamp,
        status,
        clockInLatitude: latitude,
        clockInLongitude: longitude,
        locationSource: locationSource || 'ISP_IP',
        locationFlagged: locationFlagged,
      },
    });
  }

  async clockOut(userId: string, timestamp: Date, latitude?: number, longitude?: number): Promise<Attendance> {
    const localDate = new Date(timestamp);
    localDate.setHours(0, 0, 0, 0);

    // Fetch existing attendance to check distance from clock-in or office
    const attendance = await prisma.attendance.findUnique({
      where: { userId_date: { userId, date: localDate } }
    });

    let locationFlagged = false;
    if (latitude !== undefined && longitude !== undefined && attendance?.clockInLatitude && attendance?.clockInLongitude) {
      const distFromClockIn = this.calculateDistance(latitude, longitude, attendance.clockInLatitude, attendance.clockInLongitude);
      if (distFromClockIn > 0.02) { // 20 meters threshold (0.02 km)
        locationFlagged = true;
      }
    }

    // Close any active open time entries upon clock out
    await prisma.timeEntry.updateMany({
      where: {
        userId,
        endTime: null,
      },
      data: {
        endTime: timestamp,
      },
    });

    return await prisma.attendance.update({
      where: {
        userId_date: {
          userId,
          date: localDate,
        },
      },
      data: {
        clockOut: timestamp,
        clockOutLatitude: latitude,
        clockOutLongitude: longitude,
        locationFlagged: locationFlagged,
      },
    });
  }

  async logTimeEntry(
    userId: string,
    data: {
      projectId?: string;
      taskId?: string;
      startTime: Date;
      endTime?: Date;
      description?: string;
      activityLevel?: number;
      isIdle?: boolean;
      isManual?: boolean;
    }
  ): Promise<TimeEntry> {
    // If there is an active running timer entry without endTime, close it first
    if (!data.endTime && !data.isManual) {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      const now = new Date();

      const openEntries = await prisma.timeEntry.findMany({
        where: {
          userId,
          endTime: null,
        },
      });

      for (const openEntry of openEntries) {
        let closeTime = now;

        // If user was offline/closed before now, only cap if desktopClosedAt occurred AFTER the entry started
        if (
          user?.desktopStatus === 'OFFLINE' &&
          user?.desktopClosedAt &&
          user.desktopClosedAt > openEntry.startTime
        ) {
          closeTime = user.desktopClosedAt;
        } else if (
          user?.lastDesktopPing &&
          user.lastDesktopPing > openEntry.startTime &&
          (now.getTime() - user.lastDesktopPing.getTime()) > 5 * 60 * 1000
        ) {
          closeTime = user.lastDesktopPing;
        }

        // Failsafe: closeTime must never be earlier than startTime
        if (closeTime < openEntry.startTime) {
          closeTime = now;
        }

        await prisma.timeEntry.update({
          where: { id: openEntry.id },
          data: { endTime: closeTime },
        });
      }
    }

    return await prisma.timeEntry.create({
      data: {
        userId,
        projectId: data.projectId || null,
        taskId: data.taskId || null,
        startTime: data.startTime,
        endTime: data.endTime || null,
        description: data.description || null,
        activityLevel: data.activityLevel ?? 0.0,
        isIdle: data.isIdle ?? false,
        isManual: data.isManual ?? false,
      },
    });
  }

  async logActivity(
    userId: string,
    logs: {
      timeEntryId?: string;
      appName: string;
      windowTitle?: string;
      url?: string;
      duration: number;
      category: string;
      timestamp: Date;
    }[]
  ): Promise<void> {
    if (logs.length === 0) return;

    await prisma.activityLog.createMany({
      data: logs.map((log) => ({
        userId,
        timeEntryId: log.timeEntryId || null,
        appName: log.appName,
        windowTitle: log.windowTitle || null,
        url: log.url || null,
        duration: log.duration,
        category: log.category || 'NEUTRAL',
        timestamp: log.timestamp,
      })),
    });
  }

  async uploadScreenshot(
    userId: string,
    data: {
      timeEntryId?: string;
      imageUrl: string;
      appName?: string;
      isBlurred: boolean;
      timestamp: Date;
    }
  ): Promise<Screenshot> {
    return await prisma.screenshot.create({
      data: {
        userId,
        timeEntryId: data.timeEntryId || null,
        imageUrl: data.imageUrl,
        appName: data.appName || null,
        isBlurred: data.isBlurred,
        timestamp: data.timestamp,
      },
    });
  }

  async syncOfflineData(
    userId: string,
    offlineData: {
      clockIn?: Date;
      clockOut?: Date;
      timeEntries: {
        projectId?: string;
        taskId?: string;
        startTime: Date;
        endTime: Date;
        description?: string;
        activityLevel?: number;
        isIdle?: boolean;
        isManual?: boolean;
      }[];
      activityLogs: {
        appName: string;
        windowTitle?: string;
        url?: string;
        duration: number;
        category: string;
        timestamp: Date;
      }[];
    }
  ): Promise<any> {
    return await prisma.$transaction(async (tx) => {
      // 1. Sync clockIn if provided
      if (offlineData.clockIn) {
        const localDate = new Date(offlineData.clockIn);
        localDate.setHours(0, 0, 0, 0);

        const settings = await tx.settings.findUnique({ where: { id: 'global' } });
        let status = 'PRESENT';
        if (settings) {
          const [startHour, startMin] = settings.workStartHour.split(':').map(Number);
          const clockInHour = offlineData.clockIn.getHours();
          const clockInMin = offlineData.clockIn.getMinutes();
          if (clockInHour > startHour || (clockInHour === startHour && clockInMin > startMin)) {
            status = 'LATE';
          }
        }

        await tx.attendance.upsert({
          where: { userId_date: { userId, date: localDate } },
          update: {},
          create: {
            userId,
            date: localDate,
            clockIn: offlineData.clockIn,
            clockOut: offlineData.clockOut || null,
            status,
          },
        });
      }

      // 2. Sync clockOut if provided (and no clockIn)
      if (offlineData.clockOut && !offlineData.clockIn) {
        const localDate = new Date(offlineData.clockOut);
        localDate.setHours(0, 0, 0, 0);

        await tx.attendance.updateMany({
          where: { userId, date: localDate, clockOut: null },
          data: { clockOut: offlineData.clockOut },
        });
      }

      // 3. Create Time Entries
      const createdEntries: TimeEntry[] = [];
      for (const entry of offlineData.timeEntries) {
        const timeEntry = await tx.timeEntry.create({
          data: {
            userId,
            projectId: entry.projectId || null,
            taskId: entry.taskId || null,
            startTime: entry.startTime,
            endTime: entry.endTime,
            description: entry.description || null,
            activityLevel: entry.activityLevel ?? 0.0,
            isIdle: entry.isIdle ?? false,
            isManual: entry.isManual ?? false,
          },
        });
        createdEntries.push(timeEntry);
      }

      // 4. Create Activity Logs
      // Map activity logs to created time entries based on overlapping times
      const activityLogsToInsert = offlineData.activityLogs.map((log) => {
        // Find if there is an overlapping time entry
        const matchingEntry = createdEntries.find(
          (entry) =>
            log.timestamp >= entry.startTime &&
            log.timestamp <= (entry.endTime || new Date())
        );

        return {
          userId,
          timeEntryId: matchingEntry ? matchingEntry.id : null,
          appName: log.appName,
          windowTitle: log.windowTitle || null,
          url: log.url || null,
          duration: log.duration,
          category: log.category || 'NEUTRAL',
          timestamp: log.timestamp,
        };
      });

      if (activityLogsToInsert.length > 0) {
        await tx.activityLog.createMany({
          data: activityLogsToInsert,
        });
      }

      return {
        status: 'success',
        syncedEntries: createdEntries.length,
        syncedActivities: activityLogsToInsert.length,
      };
    });
  }
}

// Factory configuration
const getProvider = (): ITimeTrackingProvider => {
  const providerType = process.env.TRACKING_PROVIDER || 'local';
  if (providerType === 'local') {
    return new LocalTimeTrackingProvider();
  }
  // In the future, we could return a DeskTimeApiProvider or others here.
  return new LocalTimeTrackingProvider();
};

export const timeTrackingProvider = getProvider();
