import prisma from '../config/db';
import redis from '../config/redis';
import { timeTrackingProvider } from './timeProvider';
import { AppError } from '../middleware/errorHandler';

export interface UserActiveState {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  clockInTime: string | null;
  currentProject: { id: string; name: string } | null;
  currentTask: { id: string; name: string } | null;
  currentEntryId: string | null;
  status: 'TRACKING' | 'IDLE' | 'OFFLINE';
  lastHeartbeat: string;
  locationFlagged?: boolean;
  clockInLatitude?: number;
  clockInLongitude?: number;
  clockOutLatitude?: number;
  clockOutLongitude?: number;
  locationSource?: string;
}

export class TimeService {
  static async clockIn(
    userId: string,
    timestamp: Date = new Date(),
    latitude?: number,
    longitude?: number,
    locationSource?: string
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) throw new AppError('User not found', 404);

    const attendance = await timeTrackingProvider.clockIn(userId, timestamp, latitude, longitude, locationSource);

    // Create a default time entry for general work when clocking in
    const defaultProject = await prisma.project.findFirst({ where: { name: 'Internal' } });
    const defaultTask = await prisma.task.findFirst({
      where: { name: 'General Work', projectId: defaultProject?.id },
    });

    const timeEntry = await timeTrackingProvider.logTimeEntry(userId, {
      projectId: defaultProject?.id,
      taskId: defaultTask?.id,
      startTime: timestamp,
    });

    // Update Redis state
    await this.updateActiveState(userId, {
      clockInTime: timestamp.toISOString(),
      currentProject: defaultProject ? { id: defaultProject.id, name: defaultProject.name } : null,
      currentTask: defaultTask ? { id: defaultTask.id, name: defaultTask.name } : null,
      currentEntryId: timeEntry.id,
      status: 'TRACKING',
      locationFlagged: attendance.locationFlagged,
      clockInLatitude: attendance.clockInLatitude || undefined,
      clockInLongitude: attendance.clockInLongitude || undefined,
      locationSource: (attendance as any).locationSource || locationSource || 'ISP_IP',
    });

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'CLOCK_IN',
        details: `Employee clocked in at ${timestamp.toISOString()}`,
      },
    });

    return { attendance, activeEntry: timeEntry };
  }

  static async clockOut(userId: string, timestamp: Date = new Date(), latitude?: number, longitude?: number) {
    const attendance = await timeTrackingProvider.clockOut(userId, timestamp, latitude, longitude);

    // Terminate any running time entries
    await prisma.timeEntry.updateMany({
      where: {
        userId,
        endTime: null,
      },
      data: {
        endTime: timestamp,
      },
    });

    // Remove active state from Redis or set to OFFLINE
    await redis.del(`active_user:${userId}`);

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'CLOCK_OUT',
        details: `Employee clocked out at ${timestamp.toISOString()}`,
      },
    });

    return attendance;
  }

  static async trackTime(
    userId: string,
    data: {
      projectId?: string;
      taskId?: string;
      description?: string;
      isIdle?: boolean;
      activityLevel?: number;
      startTime?: Date;
    }
  ) {
    const now = new Date();
    const startTime = data.startTime || now;

    // Check if there is an active running timer
    const activeEntry = await prisma.timeEntry.findFirst({
      where: { userId, endTime: null },
    });

    // Check if project/task has changed
    const projectChanged = activeEntry?.projectId !== (data.projectId || null) ||
                           activeEntry?.taskId !== (data.taskId || null) ||
                           activeEntry?.isIdle !== (data.isIdle || false);

    let currentEntry = activeEntry;

    if (!activeEntry || projectChanged) {
      // Close active and open new entry
      currentEntry = await timeTrackingProvider.logTimeEntry(userId, {
        projectId: data.projectId,
        taskId: data.taskId,
        startTime,
        description: data.description,
        isIdle: data.isIdle,
        activityLevel: data.activityLevel,
      });
    } else {
      // Update existing entry's activity metrics
      currentEntry = await prisma.timeEntry.update({
        where: { id: activeEntry.id },
        data: {
          activityLevel: data.activityLevel !== undefined 
            ? (activeEntry.activityLevel + data.activityLevel) / 2 
            : activeEntry.activityLevel,
          description: data.description || activeEntry.description,
        },
      });
    }

    // Get details for Redis update
    const project = data.projectId 
      ? await prisma.project.findUnique({ where: { id: data.projectId } }) 
      : null;
    const task = data.taskId 
      ? await prisma.task.findUnique({ where: { id: data.taskId } }) 
      : null;

    await this.updateActiveState(userId, {
      currentProject: project ? { id: project.id, name: project.name } : null,
      currentTask: task ? { id: task.id, name: task.name } : null,
      currentEntryId: currentEntry.id,
      status: data.isIdle ? 'IDLE' : 'TRACKING',
    });

    return currentEntry;
  }

  static async updateActiveState(userId: string, updates: Partial<UserActiveState>) {
    const key = `active_user:${userId}`;
    const raw = await redis.get(key);
    
    let state: UserActiveState;

    if (raw) {
      state = JSON.parse(raw);
      state = { ...state, ...updates, lastHeartbeat: new Date().toISOString() };
    } else {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { role: true },
      });
      if (!user) return;

      const activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, endTime: null },
        include: { project: true, task: true },
      });

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const attendance = await prisma.attendance.findUnique({
        where: { userId_date: { userId, date: today } },
      });

      state = {
        userId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
        clockInTime: attendance ? attendance.clockIn.toISOString() : null,
        currentProject: activeEntry?.project ? { id: activeEntry.project.id, name: activeEntry.project.name } : null,
        currentTask: activeEntry?.task ? { id: activeEntry.task.id, name: activeEntry.task.name } : null,
        currentEntryId: activeEntry?.id || null,
        status: activeEntry ? (activeEntry.isIdle ? 'IDLE' : 'TRACKING') : 'OFFLINE',
        lastHeartbeat: new Date().toISOString(),
        locationFlagged: attendance ? attendance.locationFlagged : false,
        clockInLatitude: attendance?.clockInLatitude || undefined,
        clockInLongitude: attendance?.clockInLongitude || undefined,
        clockOutLatitude: attendance?.clockOutLatitude || undefined,
        clockOutLongitude: attendance?.clockOutLongitude || undefined,
      };

      // Apply initial updates
      state = { ...state, ...updates };
    }

    // Cache in Redis for 60 seconds (requires regular heatbeat from client/socket)
    await redis.set(key, JSON.stringify(state), 'EX', 60);
  }

  static async getOnlineUsers(): Promise<UserActiveState[]> {
    const keys = await redis.keys('active_user:*');
    if (keys.length === 0) return [];

    const rawStates = await redis.mget(...keys);
    return rawStates
      .filter((s): s is string => !!s)
      .map((s) => JSON.parse(s))
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
  }
}
