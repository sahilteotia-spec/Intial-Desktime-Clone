import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { TimeService } from '../services/time.service';
import { timeTrackingProvider } from '../services/timeProvider';
import { AppError } from '../middleware/errorHandler';
import prisma from '../config/db';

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
      const { attendance, activeEntry } = await TimeService.clockIn(userId);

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
      const attendance = await TimeService.clockOut(userId);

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

      // Try to associate with user's current active time entry
      const activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, endTime: null },
      });

      const logsToSubmit = body.logs.map((log) => ({
        ...log,
        timeEntryId: activeEntry?.id,
      }));

      await timeTrackingProvider.logActivity(userId, logsToSubmit);

      // Keep user state active in Redis on activity submission
      await TimeService.updateActiveState(userId, {});

      res.status(200).json({
        status: 'success',
        message: 'Activities logged successfully',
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

      const screenshot = await timeTrackingProvider.uploadScreenshot(userId, {
        timeEntryId: activeEntry?.id,
        imageUrl,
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

      const attendance = await prisma.attendance.findUnique({
        where: { userId_date: { userId, date: today } },
      });

      const activeEntry = await prisma.timeEntry.findFirst({
        where: { userId, endTime: null },
        include: { project: true, task: true },
      });

      res.status(200).json({
        status: 'success',
        isClockedIn: !!attendance,
        clockInTime: attendance ? attendance.clockIn : null,
        clockOutTime: attendance ? attendance.clockOut : null,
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
}
