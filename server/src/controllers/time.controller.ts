import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { TimeService } from '../services/time.service';
import { timeTrackingProvider } from '../services/timeProvider';
import { AppError } from '../middleware/errorHandler';
import prisma from '../config/db';
import redis from '../config/redis';
import { EmailService } from '../services/email.service';
import { resolveAutonomousCategory } from '../services/productivityDictionary';
import { BannerService, getLatestDesktopVersion } from '../services/banner.service';
import { calculateMetricsFromRecords, getUserDailyDesktimeSummary, getUserWeeklyDesktimeSummary } from '../services/desktimeMetrics.service';
import fs from 'fs';

const trackSchema = z.object({
  projectId: z.string().optional(),
  taskId: z.string().optional(),
  description: z.string().optional(),
  isIdle: z.boolean().optional().default(false),
  activityLevel: z.number().min(0).max(100).optional().default(50),
});

const activityLogSchema = z.object({
  appName: z.string().min(1),
  windowTitle: z.string().optional(),
  url: z.string().optional(),
  duration: z.number().int().positive(),
  category: z.enum(['PRODUCTIVE', 'UNPRODUCTIVE', 'NEUTRAL']).optional().default('NEUTRAL'),
  timestamp: z.string().transform((v) => new Date(v)),
});

const logActivitiesSchema = z.object({
  logs: z.array(activityLogSchema),
});

const offlineSyncSchema = z.object({
  clockIn: z.string().optional().transform((v) => (v ? new Date(v) : undefined)),
  clockOut: z.string().optional().transform((v) => (v ? new Date(v) : undefined)),
  timeEntries: z.array(
    z.object({
      projectId: z.string().optional(),
      taskId: z.string().optional(),
      startTime: z.string().transform((v) => new Date(v)),
      endTime: z.string().transform((v) => new Date(v)),
      description: z.string().optional(),
      activityLevel: z.number().min(0).max(100).optional(),
      isIdle: z.boolean().optional(),
      isManual: z.boolean().optional().default(false),
    })
  ),
  activityLogs: z.array(
    z.object({
      appName: z.string(),
      windowTitle: z.string().optional(),
      url: z.string().optional(),
      duration: z.number().int(),
      category: z.enum(['PRODUCTIVE', 'UNPRODUCTIVE', 'NEUTRAL']).optional().default('NEUTRAL'),
      timestamp: z.string().transform((v) => new Date(v)),
    })
  ),
});

export class TimeController {
  static async clockIn(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const { latitude, longitude, locationSource } = req.body;
      const { attendance, activeEntry } = await TimeService.clockIn(
        userId,
        new Date(),
        latitude !== undefined ? Number(latitude) : undefined,
        longitude !== undefined ? Number(longitude) : undefined,
        locationSource
      );

      res.status(200).json({
        status: 'success',
        message: 'Clocked in successfully',
        attendance,
        activeEntry,
      });
    } catch (err) {
      next(err);
    }
  }

  static async clockOut(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const { latitude, longitude } = req.body;
      const attendance = await TimeService.clockOut(
        userId,
        new Date(),
        latitude !== undefined ? Number(latitude) : undefined,
        longitude !== undefined ? Number(longitude) : undefined
      );

      res.status(200).json({
        status: 'success',
        message: 'Clocked out successfully',
        attendance,
      });
    } catch (err) {
      next(err);
    }
  }

  static async track(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const body = trackSchema.parse(req.body);

      const entry = await TimeService.trackTime(userId, body);

      res.status(200).json({
        status: 'success',
        entry,
      });
    } catch (err) {
      next(err);
    }
  }

  static async logActivities(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const body = logActivitiesSchema.parse(req.body);

      const now = new Date();
      const today = new Date(now);
      today.setHours(0, 0, 0, 0);

      // Auto-close any orphaned unclosed entries from previous days so today's logs start a fresh entry
      await prisma.timeEntry.updateMany({
        where: {
          userId,
          startTime: { lt: today },
          endTime: null,
        },
        data: {
          endTime: new Date(today.getTime() - 1000),
        },
      });

      // Try to associate with user's current running active time entry for today
      let activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, startTime: { gte: today }, endTime: null },
      });

      // Self-Healing Attendance: If employee is actively submitting logs but no active TimeEntry exists
      // (e.g. laptop lid was closed, Wi-Fi dropped, or server closed previous entry), auto-create a new running TimeEntry!
      if (!activeEntry) {
        let attendance = await prisma.attendance.findUnique({
          where: { userId_date: { userId, date: today } },
        });

        // Guard: ignore stale offline logs or drifted client clocks that would rewind before today's last entry
        const maxAllowedTime = new Date(now.getTime() + 5 * 60 * 1000);
        const latestTodayEntry = await prisma.timeEntry.findFirst({
          where: { userId, startTime: { gte: today } },
          orderBy: [{ endTime: 'desc' }, { startTime: 'desc' }],
          select: { startTime: true, endTime: true },
        });
        const latestBoundaryMs = latestTodayEntry
          ? new Date(latestTodayEntry.endTime || latestTodayEntry.startTime).getTime()
          : today.getTime();
        const driftFloorMs = Math.max(today.getTime(), latestBoundaryMs, now.getTime() - 2 * 60 * 1000);
        const validTodayLogTimes = body.logs
          .map((l) => new Date(l.timestamp))
          .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() >= driftFloorMs && d <= maxAllowedTime)
          .sort((a, b) => a.getTime() - b.getTime());
        const firstLogTime = validTodayLogTimes[0] || new Date(Math.max(now.getTime(), latestBoundaryMs));

        if (!attendance) {
          attendance = await prisma.attendance.create({
            data: {
              userId,
              date: today,
              clockIn: firstLogTime,
              status: 'PRESENT',
            },
          });
        } else if (attendance.clockOut) {
          // Employee is back and submitting activities; clear clockOut to resume attendance seamlessly
          await prisma.attendance.update({
            where: { id: attendance.id },
            data: { clockOut: null },
          });
        }

        activeEntry = await prisma.timeEntry.create({
          data: {
            userId,
            startTime: firstLogTime,
            isIdle: (body.logs[0] as any)?.isIdle || false,
          },
        });
      }

      // Fetch user's teamId to apply department-specific productivity rules
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { teamId: true },
      });
      const teamId = user?.teamId || null;

      const rules = await (prisma as any).teamProductivityRule.findMany({
        where: {
          OR: [
            ...(teamId ? [{ teamId }] : []),
            { teamId: null },
          ],
        },
      });

      const logsToSubmit = body.logs.map((log) => ({
        ...log,
        category: resolveAutonomousCategory(log.appName, log.windowTitle, teamId, rules),
        timeEntryId: activeEntry?.id,
      }));

      await timeTrackingProvider.logActivity(userId, logsToSubmit);

      // Keep user state active in Redis on activity submission
      await TimeService.updateActiveState(userId, {});

      // Clear any force kill or crash flags in Redis since the desktop app is actively logging!
      await redis.del(`user_force_killed:${userId}`);
      await redis.del(`user_crash:${userId}`);

      // Update lastDesktopPing, desktopStatus, and desktopAppVersion in PostgreSQL
      const updateData: any = {
        lastDesktopPing: new Date(),
        desktopStatus: 'ONLINE',
        desktopInstalled: true,
      };
      const version = req.body?.appVersion || req.headers['x-app-version'];
      if (version) {
        updateData.desktopAppVersion = String(version);
      }
      prisma.user.update({
        where: { id: userId },
        data: updateData,
      }).catch(() => {});

      res.status(200).json({
        status: 'success',
        message: 'Activities logged successfully',
        loggedCount: logsToSubmit.length,
      });
    } catch (err) {
      next(err);
    }
  }

  static async syncOfflineData(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const body = offlineSyncSchema.parse(req.body);

      const result = await timeTrackingProvider.syncOfflineData(userId, body);

      // Audit log the offline sync action
      await prisma.auditLog.create({
        data: {
          userId,
          action: 'OFFLINE_SYNC',
          details: `Synced ${body.timeEntries.length} offline time entries and ${body.activityLogs.length} logs`,
        },
      });

      res.status(200).json({
        status: 'success',
        message: 'Offline data synchronized successfully',
        result,
      });
    } catch (err) {
      next(err);
    }
  }

  static async uploadScreenshot(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      if (!req.file) {
        throw new AppError('Screenshot file is required', 400);
      }

      // Check if screenshots are allowed in settings
      const settings = await prisma.settings.findUnique({ where: { id: 'global' } });
      if (settings && !settings.allowScreenshots) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
        throw new AppError('Screenshots are disabled by administrator settings', 403);
      }

      // Check if screenshots are disabled for this specific user
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { screenshotsEnabled: true },
      });
      if (user && user.screenshotsEnabled === false) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
        return res.status(200).json({ status: 'skipped', message: 'Screenshots disabled for this user' });
      }

      // Prevent burst duplicates: maximum 1 screenshot upload every 60 seconds per employee
      const cooldownKey = `user_screenshot_rate:${userId}`;
      const isThrottled = await redis.get(cooldownKey);
      if (isThrottled) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
        return res.status(200).json({ status: 'skipped', message: 'Screenshot upload throttled' });
      }
      await redis.set(cooldownKey, '1', 'EX', 60);

      const activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, endTime: null },
      });

      // File path logic: multer will save to public/uploads/screenshots/
      const imageUrl = `/uploads/screenshots/${req.file.filename}`;
      const isBlurred = settings ? settings.screenshotBlur : true;

      let appName = req.body?.appName;
      if (!appName && activeEntry) {
        const latestLog = await prisma.activityLog.findFirst({
          where: { timeEntryId: activeEntry.id },
          orderBy: { timestamp: 'desc' },
        });
        if (latestLog?.appName) {
          appName = latestLog.appName;
        }
      }

      const screenshot = await timeTrackingProvider.uploadScreenshot(userId, {
        timeEntryId: activeEntry?.id,
        imageUrl,
        appName,
        isBlurred,
        timestamp: new Date(),
      });

      res.status(201).json({
        status: 'success',
        message: 'Screenshot uploaded successfully',
        screenshot,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const [attendance, settings, user] = await Promise.all([
        prisma.attendance.findUnique({
          where: { userId_date: { userId, date: today } },
        }),
        prisma.settings.findUnique({
          where: { id: 'global' },
        }),
        prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            teamId: true,
            desktopStatus: true,
            lastDesktopPing: true,
            desktopInstalled: true,
            desktopAppVersion: true,
          },
        }),
      ]);

      const isDesktopActive = Boolean(
        user?.desktopStatus &&
        user.desktopStatus !== 'OFFLINE' &&
        user.lastDesktopPing &&
        (Date.now() - new Date(user.lastDesktopPing).getTime()) < 3 * 60 * 1000
      );

      let activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, endTime: null },
        include: { project: true, task: true },
      });

      // Detect and auto-close orphaned entries (e.g. app terminated via Ctrl+C, killed, or shutdown)
      if (activeEntry) {
        const latestLog = await prisma.activityLog.findFirst({
          where: { timeEntryId: activeEntry.id },
          orderBy: { timestamp: 'desc' },
        });

        const lastActivityTime = latestLog ? latestLog.timestamp.getTime() : activeEntry.startTime.getTime();
        const secondsSinceLastLog = (Date.now() - lastActivityTime) / 1000;

        // If no activity logs for > 15 minutes (900 seconds), client is asleep/away:
        // Close the running TimeEntry at the last active moment so idle/sleep time isn't counted as work,
        // BUT do NOT terminate overall attendance.clockOut and do NOT send false-alarm termination emails.
        if (secondsSinceLastLog > 900) {
          const closedAt = new Date(lastActivityTime + 10000);
          await prisma.timeEntry.update({
            where: { id: activeEntry.id },
            data: { endTime: closedAt },
          });

          activeEntry = null;
        }
      }

      // Compute full DeskTime-style metrics cleanly via shared service
      const [todayEntries, todayActivityLogs, allRules] = await Promise.all([
        prisma.timeEntry.findMany({
          where: { userId, startTime: { gte: today } },
          orderBy: { startTime: 'asc' },
        }),
        prisma.activityLog.findMany({
          where: { userId, timestamp: { gte: today } },
          select: { appName: true, windowTitle: true, duration: true, category: true, timestamp: true },
          orderBy: { timestamp: 'asc' },
        }),
        (prisma as any).teamProductivityRule.findMany(),
      ]);

      const metrics = calculateMetricsFromRecords({
        dayStart: today,
        isToday: true,
        userObj: {
          id: userId,
          teamId: user?.teamId || null,
          desktopStatus: user?.desktopStatus,
          lastDesktopPing: user?.lastDesktopPing,
        },
        attendance: attendance ? { clockIn: attendance.clockIn, clockOut: attendance.clockOut } : null,
        entries: todayEntries,
        activityLogs: todayActivityLogs,
        allRules,
        workStartHour: settings?.workStartHour || '09:00',
        workEndHour: settings?.workEndHour || '20:00',
        includeTimeline: false,
      });

      const [latestDesktopVersion, activeBanner, forceUpdateState] = await Promise.all([
        getLatestDesktopVersion(),
        BannerService.getBannerForUser(Boolean(user?.desktopInstalled), user?.desktopAppVersion || null),
        BannerService.getForceUpdateState(),
      ]);

      res.status(200).json({
        status: 'success',
        isClockedIn: activeEntry !== null && (attendance ? !attendance.clockOut : false),
        desktopStatus: user?.desktopStatus || 'OFFLINE',
        isDesktopActive,
        desktopInstalled: Boolean(user?.desktopInstalled),
        userDesktopVersion: user?.desktopAppVersion || null,
        latestDesktopVersion,
        activeBanner,
        forceUpdateState,
        lastDesktopPing: user?.lastDesktopPing || null,
        clockInTime: attendance ? attendance.clockIn : null,
        clockOutTime: attendance ? attendance.clockOut : null,
        todayWorkSeconds: metrics.desktimeSeconds,
        todayIdleSeconds: metrics.idleSeconds,
        todayCoreSeconds: metrics.coreSeconds,
        todayPassiveSeconds: metrics.passiveSeconds,
        todayTotalSeconds: metrics.desktimeSeconds + metrics.idleSeconds,
        arrivalTime: metrics.arrivalTime,
        leftTime: metrics.leftTime,
        todayProductiveSeconds: metrics.productiveSeconds,
        todayUnproductiveSeconds: metrics.unproductiveSeconds,
        todayNeutralSeconds: metrics.neutralSeconds,
        todayProjectsSeconds: metrics.projectsSeconds,
        todayTimeAtWorkSeconds: metrics.timeAtWorkSeconds,
        todayEffectivenessPct: metrics.effectivenessPct,
        todayProductivityPct: metrics.productivityPct,
        trackingState: activeEntry ? {
          entryId: activeEntry.id,
          project: activeEntry.project ? { id: activeEntry.project.id, name: activeEntry.project.name } : null,
          task: activeEntry.task ? { id: activeEntry.task.id, name: activeEntry.task.name } : null,
          startTime: activeEntry.startTime,
          isIdle: activeEntry.isIdle,
        } : null,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getDailySummary(req: Request, res: Response, next: NextFunction) {
    try {
      const requestedUserId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : req.user!.userId;
      const dateStr = typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined;

      // Only Admins can query another employee's daily metrics breakdown
      if (requestedUserId !== req.user!.userId && req.user!.role !== 'ADMIN') {
        throw new AppError('Access denied to view another user summary', 403);
      }

      const summary = await getUserDailyDesktimeSummary(requestedUserId, dateStr);
      if (!summary) {
        throw new AppError('User not found', 404);
      }

      res.status(200).json({ status: 'success', summary });
    } catch (err) {
      next(err);
    }
  }

  static async getWeeklySummary(req: Request, res: Response, next: NextFunction) {
    try {
      const requestedUserId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : req.user!.userId;
      const dateStr = typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined;

      // Only Admins can query another employee's weekly metrics breakdown
      if (requestedUserId !== req.user!.userId && req.user!.role !== 'ADMIN') {
        throw new AppError('Access denied to view another user summary', 403);
      }

      const summary = await getUserWeeklyDesktimeSummary(requestedUserId, dateStr);
      if (!summary) {
        throw new AppError('User not found', 404);
      }

      res.status(200).json({ status: 'success', summary });
    } catch (err) {
      next(err);
    }
  }

  static async getProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const projects = await prisma.project.findMany({
        where: { status: 'ACTIVE' },
        include: { tasks: { where: { status: 'OPEN' } } },
      });
      res.status(200).json({ status: 'success', projects });
    } catch (err) {
      next(err);
    }
  }

  static async getTrackingSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.userId;
      const user = userId ? await prisma.user.findUnique({
        where: { id: userId },
        select: { screenshotsEnabled: true },
      }) : null;
      const settings = await prisma.settings.findUnique({
        where: { id: 'global' },
      });
      const allowScreenshots = user?.screenshotsEnabled !== undefined && user?.screenshotsEnabled !== null
        ? user.screenshotsEnabled
        : (settings?.allowScreenshots ?? true);
      res.status(200).json({
        status: 'success',
        settings: {
          ...(settings || {}),
          allowScreenshots,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async reportCrash(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.userId;
      const { error, stack, appVersion } = req.body;

      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (user) {
        // Record crash event in redis for 24 hours
        await redis.set(
          `user_crash:${userId}`,
          JSON.stringify({
            error: error || 'Unhandled Process Error',
            stack,
            appVersion: appVersion || '1.0.0',
            timestamp: new Date().toISOString(),
          }),
          'EX',
          86400
        );

        // Throttle email alert to admin (at most 1 email every 15 minutes per employee)
        const cooldownKey = `user_crash_email_cooldown:${userId}`;
        const alreadySent = await redis.get(cooldownKey);
        if (!alreadySent) {
          await redis.set(cooldownKey, '1', 'EX', 900); // 15 minutes cooldown
          EmailService.sendAppCrashAlert({
            employeeName: `${user.firstName} ${user.lastName}`,
            employeeEmail: user.email,
            errorMessage: error || 'Unknown Application Error',
            errorStack: stack,
            incidentTime: new Date(),
          }).catch((e) => console.error('Crash alert delivery error:', e));
        } else {
          console.log(`[TimeController] Crash alert email throttled for user ${userId} (cooldown active).`);
        }
      }

      res.status(200).json({ status: 'success', message: 'Crash reported successfully' });
    } catch (err) {
      next(err);
    }
  }
}
