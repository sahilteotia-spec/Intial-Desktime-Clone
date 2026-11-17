import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { TimeService } from '../services/time.service';
import { timeTrackingProvider } from '../services/timeProvider';
import { AppError } from '../middleware/errorHandler';
import prisma from '../config/db';
import redis from '../config/redis';
import { EmailService } from '../services/email.service';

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

      // Try to associate with user's current active time entry or latest entry
      let activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, endTime: null },
      });
      if (!activeEntry) {
        activeEntry = await prisma.timeEntry.findFirst({
          where: { userId },
          orderBy: { startTime: 'desc' },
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

      // Match rules: Team-specific rule -> Global rule -> Fallback category
      const resolveCategory = (appName: string, windowTitle: string = '', fallbackCat: string = 'NEUTRAL') => {
        const text = `${appName} ${windowTitle}`.toLowerCase();

        // 1. Team-specific rule
        if (teamId) {
          const teamRule = rules.find((r: any) => r.teamId === teamId && (
            (r.pattern && text.includes(r.pattern.toLowerCase())) ||
            text.includes(r.appName.toLowerCase())
          ));
          if (teamRule) return teamRule.category;
        }

        // 2. Global rule
        const globalRule = rules.find((r: any) => !r.teamId && (
          (r.pattern && text.includes(r.pattern.toLowerCase())) ||
          text.includes(r.appName.toLowerCase())
        ));
        if (globalRule) return globalRule.category;

        return fallbackCat || 'NEUTRAL';
      };

      const logsToSubmit = body.logs.map((log) => ({
        ...log,
        category: resolveCategory(log.appName, log.windowTitle, log.category),
        timeEntryId: activeEntry?.id,
      }));

      await timeTrackingProvider.logActivity(userId, logsToSubmit);

      // Keep user state active in Redis on activity submission
      await TimeService.updateActiveState(userId, {});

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
        throw new AppError('Screenshots are disabled by administrator settings', 403);
      }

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

      const [attendance, settings] = await Promise.all([
        prisma.attendance.findUnique({
          where: { userId_date: { userId, date: today } },
        }),
        prisma.settings.findUnique({
          where: { id: 'global' },
        }),
      ]);

      const [startH, startM] = (settings?.workStartHour || '09:00').split(':').map(Number);
      const [endH, endM] = (settings?.workEndHour || '20:00').split(':').map(Number);
      const workStart = startH + (startM || 0) / 60;
      const workEnd = endH + (endM || 0) / 60;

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

        // If no activity logs for > 15 minutes (900 seconds), client was killed/closed
        if (secondsSinceLastLog > 900) {
          const closedAt = new Date(lastActivityTime + 10000);
          await prisma.timeEntry.update({
            where: { id: activeEntry.id },
            data: { endTime: closedAt },
          });
          if (attendance && !attendance.clockOut) {
            await prisma.attendance.update({
              where: { id: attendance.id },
              data: { clockOut: closedAt },
            });
          }

          // Trigger email alert to admin if termination occurred during weekday shift hours
          try {
            const user = await prisma.user.findUnique({ where: { id: userId } });
            const settings = await prisma.settings.findUnique({ where: { id: 'global' } });
            const now = new Date();
            const day = now.getDay();
            const isWeekend = day === 0 || day === 6;
            const currentHours = now.getHours() + now.getMinutes() / 60;
            const [startH, startM] = (settings?.workStartHour || '09:00').split(':').map(Number);
            const [endH, endM] = (settings?.workEndHour || '20:00').split(':').map(Number);
            const inShift = !isWeekend && (currentHours >= (startH + startM / 60) && currentHours <= (endH + endM / 60));

            if (user && inShift) {
              const alertKey = `alert_sent:${userId}:${closedAt.toISOString().slice(0, 16)}`;
              const alreadyAlerted = await redis.get(alertKey);
              if (!alreadyAlerted) {
                await redis.set(alertKey, 'true', 'EX', 7200); // 2h debounce
                EmailService.sendAppTerminationAlert({
                  employeeName: `${user.firstName} ${user.lastName}`,
                  employeeEmail: user.email,
                  incidentTime: closedAt,
                  lastApp: latestLog?.appName || undefined,
                  lastWindowTitle: latestLog?.windowTitle || undefined,
                  durationOfflineMinutes: Math.floor(secondsSinceLastLog / 60),
                }).catch(e => console.error('Alert email delivery error:', e));
              }
            }
          } catch (e) {
            console.error('Failed to trigger termination email alert:', e);
          }

          activeEntry = null;
        }
      }

      // Calculate today's total accumulated work time and idle time from DB
      const todayEntries = await prisma.timeEntry.findMany({
        where: {
          userId,
          startTime: { gte: today },
        },
      });

      let todayWorkSeconds = 0;
      let todayIdleSeconds = 0;
      let todayCoreSeconds = 0;
      let todayPassiveSeconds = 0;
      for (const entry of todayEntries) {
        const end = entry.endTime ? entry.endTime.getTime() : Date.now();
        const duration = Math.max(0, Math.floor((end - entry.startTime.getTime()) / 1000));
        if (entry.isIdle) {
          todayIdleSeconds += duration;
        } else {
          todayWorkSeconds += duration;

          const entryDay = entry.startTime.getDay();
          const isEntryWeekend = entryDay === 0 || entryDay === 6;
          const startHour = entry.startTime.getHours() + entry.startTime.getMinutes() / 60;
          const isCore = !isEntryWeekend && (workStart <= workEnd
            ? (startHour >= workStart && startHour < workEnd)
            : (startHour >= workStart || startHour < workEnd));

          if (isCore) {
            todayCoreSeconds += duration;
          } else {
            todayPassiveSeconds += duration;
          }
        }
      }

      res.status(200).json({
        status: 'success',
        isClockedIn: activeEntry !== null && (attendance ? !attendance.clockOut : false),
        clockInTime: attendance ? attendance.clockIn : null,
        clockOutTime: attendance ? attendance.clockOut : null,
        todayWorkSeconds,
        todayIdleSeconds,
        todayCoreSeconds,
        todayPassiveSeconds,
        todayTotalSeconds: todayWorkSeconds + todayIdleSeconds,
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
      const settings = await prisma.settings.findUnique({
        where: { id: 'global' },
      });
      res.status(200).json({ status: 'success', settings });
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
