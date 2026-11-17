import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/db';
import redis from '../config/redis';
import { AuthService } from '../services/auth.service';
import { TimeService } from '../services/time.service';
import { AppError } from '../middleware/errorHandler';

// Schemas
const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  roleId: z.string(),
  teamId: z.string().optional(),
});

const updateUserSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  roleId: z.string().optional(),
  teamId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(6),
});

const teamSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  managerId: z.string().nullable().optional(),
});

const projectSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
});

const taskSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  status: z.enum(['OPEN', 'COMPLETED']).optional(),
});

const settingsSchema = z.object({
  companyName: z.string().min(1),
  workStartHour: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Format must be HH:MM'),
  workEndHour: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Format must be HH:MM'),
  trackingInterval: z.number().int().min(5),
  idleThreshold: z.number().int().min(60),
  allowScreenshots: z.boolean(),
  screenshotInterval: z.number().int().min(60),
  screenshotBlur: z.boolean(),
  trackApps: z.boolean(),
});

interface ComplianceResult {
  code: 'ONLINE' | 'IDLE' | 'APP_STOPPED' | 'APP_TERMINATED' | 'APP_CRASHED' | 'ON_BREAK' | 'APP_MISSING' | 'NEVER_INSTALLED' | 'OFF_DUTY';
  label: string;
  severity: 'success' | 'warning' | 'danger' | 'neutral';
  detail: string;
}

function getZonedTimeDetails(date: Date, timeZone: string = 'Asia/Kolkata') {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '0';
    const hour = parseInt(getPart('hour'), 10);
    const minute = parseInt(getPart('minute'), 10);
    const year = getPart('year');
    const month = getPart('month');
    const day = getPart('day');
    const decimalHours = hour + minute / 60;
    const dateKey = `${year}-${month}-${day}`;

    const dtfDay = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' });
    const dayName = dtfDay.format(date);
    const isWeekend = dayName === 'Sat' || dayName === 'Sun';

    const formattedTime = date.toLocaleTimeString('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    return { hour, minute, decimalHours, dateKey, isWeekend, formattedTime };
  } catch (e) {
    return {
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      decimalHours: date.getUTCHours() + date.getUTCMinutes() / 60,
      dateKey: date.toISOString().split('T')[0],
      isWeekend: false,
      formattedTime: date.toLocaleTimeString(),
    };
  }
}

function calculateAppCompliance(user: any, settings: any, live?: any, crashData?: any): ComplianceResult {
  const now = new Date();
  const lastPing = user.lastDesktopPing ? new Date(user.lastDesktopPing) : null;
  const tz = settings?.timezone || 'Asia/Kolkata';
  const nowZoned = getZonedTimeDetails(now, tz);
  const pingZoned = lastPing ? getZonedTimeDetails(lastPing, tz) : null;

  if (crashData) {
    const crashTime = crashData.timestamp
      ? new Date(crashData.timestamp).toLocaleTimeString('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true })
      : 'recently';
    return {
      code: 'APP_CRASHED',
      label: `⚠️ App Crash at ${crashTime}`,
      severity: 'danger',
      detail: `App encountered an error: ${crashData.reason || 'Unexpected crash'}`,
    };
  }

  // Strict Weekend Pause: Completely Off-Duty on Saturdays & Sundays
  if (nowZoned.isWeekend) {
    return {
      code: 'OFF_DUTY',
      label: 'Weekend (Office Closed)',
      severity: 'neutral',
      detail: 'Tracking is completely stopped on Saturdays & Sundays',
    };
  }

  if (live && (live.status === 'BREAK' || live.breakActive)) {
    return {
      code: 'ON_BREAK',
      label: '☕ On Break (30m)',
      severity: 'warning',
      detail: 'Employee is on private scheduled break',
    };
  }

  if (!user.desktopInstalled && !lastPing) {
    return {
      code: 'NEVER_INSTALLED',
      label: 'Never Installed',
      severity: 'warning',
      detail: 'Desktop tracker has never connected from this account',
    };
  }

  if (live && live.status === 'TRACKING') {
    return {
      code: 'ONLINE',
      label: 'Connected & Tracking',
      severity: 'success',
      detail: 'Active desktop session running',
    };
  }

  if (live && live.status === 'IDLE') {
    if (!live.clockInTime) {
      return {
        code: 'OFF_DUTY',
        label: 'Off-Duty (Not Clocked In)',
        severity: 'neutral',
        detail: 'Desktop app running, employee is off-duty',
      };
    }
    return {
      code: 'IDLE',
      label: 'Away / Idle',
      severity: 'warning',
      detail: 'App running, user stepped away',
    };
  }

  if (!lastPing) {
    return {
      code: 'NEVER_INSTALLED',
      label: 'Never Installed',
      severity: 'warning',
      detail: 'No desktop connection recorded',
    };
  }

  const diffMinutes = Math.floor((now.getTime() - lastPing.getTime()) / (1000 * 60));
  const isToday = pingZoned ? (nowZoned.dateKey === pingZoned.dateKey) : false;

  // If live heartbeat is streaming and client has not disconnected
  const isCurrentlyOnline = live && live.status !== 'OFFLINE' && user.desktopStatus !== 'OFFLINE' && diffMinutes < 1;

  if (isCurrentlyOnline) {
    return {
      code: live.status === 'IDLE' ? 'IDLE' : 'ONLINE',
      label: live.status === 'IDLE' ? 'Away / Idle' : 'Online & Tracking',
      severity: 'success',
      detail: 'Connected right now',
    };
  }

  // Work hours check (default 09:00 - 20:00) using target timezone
  const currentHours = nowZoned.decimalHours;
  const [startH, startM] = (settings?.workStartHour || '09:00').split(':').map(Number);
  const [endH, endM] = (settings?.workEndHour || '20:00').split(':').map(Number);
  const workStart = startH + (startM || 0) / 60;
  const workEnd = endH + (endM || 0) / 60;
  const isWorkHours = workStart <= workEnd
    ? (currentHours >= workStart && currentHours <= workEnd)
    : (currentHours >= workStart || currentHours <= workEnd);

  if (isToday) {
    if (isWorkHours) {
      return {
        code: 'APP_TERMINATED',
        label: `🚨 Force Killed at ${pingZoned?.formattedTime || 'recently'}`,
        severity: 'danger',
        detail: `App was terminated during working hours (offline for ${diffMinutes}m)`,
      };
    } else {
      return {
        code: 'OFF_DUTY',
        label: 'Shift Ended / Off-Duty',
        severity: 'neutral',
        detail: `Shift completed at ${pingZoned?.formattedTime || 'recently'}`,
      };
    }
  } else {
    const diffDays = Math.floor((now.getTime() - lastPing.getTime()) / (1000 * 60 * 60 * 24));
    return {
      code: 'APP_MISSING',
      label: diffDays <= 1 ? 'Not Connected Today' : `Missing (${diffDays}d offline)`,
      severity: 'danger',
      detail: `Last active ${pingZoned?.dateKey || lastPing.toLocaleDateString()} - Possible uninstall or disabled from startup`,
    };
  }
}

export class AdminController {
  // --- Employees Management ---
  static async getUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const [settings, users] = await Promise.all([
        prisma.settings.findUnique({ where: { id: 'global' } }),
        prisma.user.findMany({
          include: {
            role: true,
            team: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      const onlineStates = await TimeService.getOnlineUsers();
      const onlineMap = new Map(onlineStates.map((s) => [s.userId, s]));

      // Query Redis for active crash reports for users
      const crashDataList = await Promise.all(
        users.map(async (u) => {
          try {
            const raw = await redis.get(`user_crash:${u.id}`);
            return raw ? JSON.parse(raw) : null;
          } catch {
            return null;
          }
        })
      );
      const crashMap = new Map<string, any>();
      users.forEach((u, idx) => {
        if (crashDataList[idx]) {
          crashMap.set(u.id, crashDataList[idx]);
        }
      });

      const sanitized = users.map((u) => {
        const live = onlineMap.get(u.id);
        const crash = crashMap.get(u.id);
        const compliance = calculateAppCompliance(u, settings, live, crash);
        return {
          id: u.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          role: u.role.name,
          roleId: u.roleId,
          team: u.team ? { id: u.team.id, name: u.team.name } : null,
          teamId: u.teamId,
          isActive: u.isActive,
          avatarUrl: u.avatarUrl,
          mustChangePassword: u.mustChangePassword,
          lastDesktopPing: u.lastDesktopPing,
          desktopInstalled: u.desktopInstalled,
          desktopStatus: live ? live.status : u.desktopStatus,
          desktopClosedAt: u.desktopClosedAt,
          compliance,
          createdAt: u.createdAt,
        };
      });

      res.status(200).json({ status: 'success', users: sanitized });
    } catch (err) {
      next(err);
    }
  }

  static async createUser(req: Request, res: Response, next: NextFunction) {
    try {
      const body = createUserSchema.parse(req.body);
      const existing = await prisma.user.findUnique({ where: { email: body.email } });
      if (existing) {
        throw new AppError('Email already in use', 400);
      }

      const initialPassword = body.password && body.password.trim().length >= 6
        ? body.password.trim()
        : `Welcome@${Math.floor(1000 + Math.random() * 9000)}`;

      const passwordHash = await AuthService.hashPassword(initialPassword);
      const user = await prisma.user.create({
        data: {
          email: body.email,
          passwordHash,
          firstName: body.firstName,
          lastName: body.lastName,
          roleId: body.roleId,
          teamId: body.teamId || null,
          isActive: true,
          mustChangePassword: true,
        },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'CREATE_USER',
          details: `Created user ${user.email} (${user.id})`,
        },
      });

      res.status(201).json({ status: 'success', user, tempPassword: initialPassword });
    } catch (err) {
      next(err);
    }
  }

  static async updateUser(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const body = updateUserSchema.parse(req.body);

      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) {
        throw new AppError('User not found', 404);
      }

      const updated = await prisma.user.update({
        where: { id },
        data: body,
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'UPDATE_USER',
          details: `Updated user details for ${updated.email}`,
        },
      });

      res.status(200).json({ status: 'success', user: updated });
    } catch (err) {
      next(err);
    }
  }

  static async deleteUser(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) {
        throw new AppError('User not found', 404);
      }

      // Prevent self-deletion
      if (user.id === req.user!.userId) {
        throw new AppError('Cannot delete yourself', 400);
      }

      await prisma.user.delete({ where: { id } });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'DELETE_USER',
          details: `Deleted user ${user.email}`,
        },
      });

      res.status(200).json({ status: 'success', message: 'User deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async toggleUserStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);

      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) throw new AppError('User not found', 404);
      if (user.id === req.user!.userId) throw new AppError('Cannot disable yourself', 400);

      await prisma.user.update({
        where: { id },
        data: { isActive },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: isActive ? 'ENABLE_USER' : 'DISABLE_USER',
          details: `${isActive ? 'Enabled' : 'Disabled'} user ${user.email}`,
        },
      });

      res.status(200).json({ status: 'success', message: `User account ${isActive ? 'enabled' : 'disabled'} successfully` });
    } catch (err) {
      next(err);
    }
  }

  static async resetUserPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { newPassword } = resetPasswordSchema.parse(req.body);

      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) throw new AppError('User not found', 404);

      const hash = await AuthService.hashPassword(newPassword);
      await prisma.user.update({
        where: { id },
        data: {
          passwordHash: hash,
          mustChangePassword: true,
        },
      });

      // Revoke sessions
      await prisma.refreshToken.deleteMany({ where: { userId: user.id } });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'RESET_PASSWORD',
          details: `Reset password for user ${user.email}`,
        },
      });

      res.status(200).json({ status: 'success', message: 'Password reset successfully' });
    } catch (err) {
      next(err);
    }
  }

  // --- Teams Management ---
  static async getTeams(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await prisma.team.findMany({
        include: {
          manager: true,
          members: true,
        },
      });
      res.status(200).json({ status: 'success', teams });
    } catch (err) {
      next(err);
    }
  }

  static async createTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const body = teamSchema.parse(req.body);
      const team = await prisma.team.create({
        data: {
          name: body.name,
          description: body.description || null,
          managerId: body.managerId || null,
        },
      });

      res.status(201).json({ status: 'success', team });
    } catch (err) {
      next(err);
    }
  }

  static async updateTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const body = teamSchema.parse(req.body);

      const team = await prisma.team.update({
        where: { id },
        data: {
          name: body.name,
          description: body.description || null,
          managerId: body.managerId || null,
        },
      });

      res.status(200).json({ status: 'success', team });
    } catch (err) {
      next(err);
    }
  }

  static async deleteTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      await prisma.team.delete({ where: { id } });
      res.status(200).json({ status: 'success', message: 'Team deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  // --- Projects & Tasks Management ---
  static async getProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const projects = await prisma.project.findMany({
        include: { tasks: true },
      });
      res.status(200).json({ status: 'success', projects });
    } catch (err) {
      next(err);
    }
  }

  static async createProject(req: Request, res: Response, next: NextFunction) {
    try {
      const body = projectSchema.parse(req.body);
      const project = await prisma.project.create({
        data: {
          name: body.name,
          description: body.description || null,
          status: body.status || 'ACTIVE',
        },
      });
      res.status(201).json({ status: 'success', project });
    } catch (err) {
      next(err);
    }
  }

  static async updateProject(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const body = projectSchema.parse(req.body);

      const project = await prisma.project.update({
        where: { id },
        data: {
          name: body.name,
          description: body.description || null,
          status: body.status || 'ACTIVE',
        },
      });
      res.status(200).json({ status: 'success', project });
    } catch (err) {
      next(err);
    }
  }

  static async createTask(req: Request, res: Response, next: NextFunction) {
    try {
      const { projectId } = req.params;
      const body = taskSchema.parse(req.body);

      const task = await prisma.task.create({
        data: {
          name: body.name,
          description: body.description || null,
          projectId,
          status: body.status || 'OPEN',
        },
      });
      res.status(201).json({ status: 'success', task });
    } catch (err) {
      next(err);
    }
  }

  static async updateTask(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const body = taskSchema.parse(req.body);

      const task = await prisma.task.update({
        where: { id },
        data: {
          name: body.name,
          description: body.description || null,
          status: body.status || 'OPEN',
        },
      });
      res.status(200).json({ status: 'success', task });
    } catch (err) {
      next(err);
    }
  }

  // --- Settings ---
  static async getSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const settings = await prisma.settings.findUnique({
        where: { id: 'global' },
      });
      res.status(200).json({ status: 'success', settings });
    } catch (err) {
      next(err);
    }
  }

  static async updateSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const body = settingsSchema.parse(req.body);

      const settings = await prisma.settings.upsert({
        where: { id: 'global' },
        update: body,
        create: { id: 'global', ...body },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'UPDATE_SETTINGS',
          details: `Company tracking settings updated`,
        },
      });

      res.status(200).json({ status: 'success', settings });
    } catch (err) {
      next(err);
    }
  }

  // --- Real-time Online Users Widget ---
  static async getOnlineUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const [settings, employees, todayAttendances] = await Promise.all([
        prisma.settings.findUnique({ where: { id: 'global' } }),
        prisma.user.findMany({
          where: { role: { name: 'EMPLOYEE' } },
          include: { role: true, team: true },
          orderBy: { firstName: 'asc' },
        }),
        prisma.attendance.findMany({
          where: { date: today },
        }),
      ]);

      const attendanceMap = new Map(todayAttendances.map((a) => [a.userId, a]));
      const onlineStates = await TimeService.getOnlineUsers();
      const onlineMap = new Map(onlineStates.map((s) => [s.userId, s]));

      const users = employees.map((u) => {
        const live = onlineMap.get(u.id);
        const att = attendanceMap.get(u.id);
        const comp = calculateAppCompliance(u, settings, live);

        return {
          userId: u.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          avatarUrl: u.avatarUrl,
          team: u.team ? u.team.name : null,
          role: u.role.name,
          clockInTime: live?.clockInTime || (att ? att.clockIn.toISOString() : null),
          currentProject: live?.currentProject || null,
          currentTask: live?.currentTask || null,
          status: live ? live.status : (comp.code === 'ONLINE' ? 'TRACKING' : comp.code === 'IDLE' ? 'IDLE' : 'OFFLINE'),
          lastHeartbeat: u.lastDesktopPing ? u.lastDesktopPing.toISOString() : u.createdAt.toISOString(),
          desktopInstalled: u.desktopInstalled,
          compliance: comp,
          clockInLatitude: att?.clockInLatitude ?? (live?.clockInLatitude || null),
          clockInLongitude: att?.clockInLongitude ?? (live?.clockInLongitude || null),
          locationFlagged: att?.locationFlagged ?? (live?.locationFlagged || false),
          locationSource: (att as any)?.locationSource || live?.locationSource || 'ISP_IP',
        };
      });

      const summary = {
        total: users.length,
        workingNow: users.filter((u) => u.compliance.code === 'ONLINE').length,
        idle: users.filter((u) => u.compliance.code === 'IDLE').length,
        appStoppedOrMissing: users.filter((u) => u.compliance.severity === 'danger').length,
        neverInstalled: users.filter((u) => u.compliance.code === 'NEVER_INSTALLED').length,
        offDuty: users.filter((u) => u.compliance.code === 'OFF_DUTY').length,
      };

      res.status(200).json({ status: 'success', summary, users });
    } catch (err) {
      next(err);
    }
  }

  // --- Audit Logs ---
  static async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const logs = await prisma.auditLog.findMany({
        include: {
          user: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100, // limit to latest 100 logs
      });

      res.status(200).json({ status: 'success', auditLogs: logs });
    } catch (err) {
      next(err);
    }
  }

  // --- Attendance Logs list ---
  static async getAttendanceLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const { startDate, endDate, userId } = req.query;

      const where: any = {};
      if (userId) {
        where.userId = userId as string;
      }
      if (startDate || endDate) {
        where.date = {};
        if (startDate) {
          where.date.gte = new Date(startDate as string);
        }
        if (endDate) {
          where.date.lte = new Date(endDate as string);
        }
      }

      const logs = await prisma.attendance.findMany({
        where,
        include: {
          user: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              team: { select: { name: true } }
            }
          }
        },
        orderBy: { clockIn: 'desc' },
      });

      res.status(200).json({ status: 'success', attendanceLogs: logs });
    } catch (err) {
      next(err);
    }
  }

  // --- Screenshots Gallery list ---
  static async getScreenshots(req: Request, res: Response, next: NextFunction) {
    try {
      const { userId, date } = req.query;
      if (!userId) {
        throw new AppError('userId is required', 400);
      }

      const where: any = { userId: userId as string };

      if (date) {
        const startOfDay = new Date(date as string);
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date(date as string);
        endOfDay.setHours(23, 59, 59, 999);

        where.timestamp = {
          gte: startOfDay,
          lte: endOfDay,
        };
      }

      const screenshots = await prisma.screenshot.findMany({
        where,
        orderBy: { timestamp: 'desc' },
      });

      // Backfill and enrich appName if missing
      const enrichedScreenshots = await Promise.all(
        screenshots.map(async (s) => {
          if (s.appName) return s;
          const log = await prisma.activityLog.findFirst({
            where: {
              userId: s.userId,
              timestamp: {
                lte: new Date(s.timestamp.getTime() + 120000),
                gte: new Date(s.timestamp.getTime() - 300000),
              },
            },
            orderBy: { timestamp: 'desc' },
          });
          const appName = log?.appName || 'Desktop Application';
          await prisma.screenshot.update({
            where: { id: s.id },
            data: { appName },
          }).catch(() => {});
          return {
            ...s,
            appName,
          };
        })
      );

      res.status(200).json({ status: 'success', screenshots: enrichedScreenshots });
    } catch (err) {
      next(err);
    }
  }

  // --- Roles list (for dropdowns) ---
  static async getRoles(req: Request, res: Response, next: NextFunction) {
    try {
      const roles = await prisma.role.findMany();
      res.status(200).json({ status: 'success', roles });
    } catch (err) {
      next(err);
    }
  }

  // --- Productivity Rules Management ---
  static async getProductivityRules(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamId } = req.query;
      const where: any = {};
      if (teamId === 'global') {
        where.teamId = null;
      } else if (teamId) {
        where.teamId = teamId as string;
      }

      const rules = await (prisma as any).teamProductivityRule.findMany({
        where,
        include: { team: true },
        orderBy: [{ category: 'asc' }, { appName: 'asc' }],
      });

      res.status(200).json({ status: 'success', rules });
    } catch (err) {
      next(err);
    }
  }

  static async createProductivityRule(req: Request, res: Response, next: NextFunction) {
    try {
      const schema = z.object({
        teamId: z.string().nullable().optional(),
        appName: z.string().min(1),
        pattern: z.string().optional(),
        category: z.enum(['PRODUCTIVE', 'UNPRODUCTIVE', 'NEUTRAL']),
      });
      const body = schema.parse(req.body);

      const targetTeamId = body.teamId ? body.teamId : null;

      const existing = await (prisma as any).teamProductivityRule.findFirst({
        where: {
          teamId: targetTeamId,
          appName: body.appName.trim(),
        },
      });

      let rule;
      if (existing) {
        rule = await (prisma as any).teamProductivityRule.update({
          where: { id: existing.id },
          data: {
            pattern: body.pattern ? body.pattern.trim() : null,
            category: body.category,
          },
        });
      } else {
        rule = await (prisma as any).teamProductivityRule.create({
          data: {
            teamId: targetTeamId,
            appName: body.appName.trim(),
            pattern: body.pattern ? body.pattern.trim() : null,
            category: body.category,
          },
        });
      }

      res.status(200).json({ status: 'success', rule });
    } catch (err) {
      next(err);
    }
  }

  static async deleteProductivityRule(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      await (prisma as any).teamProductivityRule.delete({ where: { id } });
      res.status(200).json({ status: 'success', message: 'Rule deleted' });
    } catch (err) {
      next(err);
    }
  }

  static async seedPresetRules(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await prisma.team.findMany();
      const hrTeam = teams.find(t => t.name.toLowerCase().includes('hr') || t.name.toLowerCase().includes('recruit'));
      const engTeam = teams.find(t => t.name.toLowerCase().includes('eng') || t.name.toLowerCase().includes('tech') || t.name.toLowerCase().includes('dev'));

      const defaultPresets: Array<{ teamId: string | null; appName: string; category: 'PRODUCTIVE' | 'UNPRODUCTIVE' | 'NEUTRAL'; pattern: string | null }> = [
        // Global defaults
        { teamId: null, appName: 'Slack', category: 'PRODUCTIVE', pattern: 'slack' },
        { teamId: null, appName: 'Microsoft Teams', category: 'PRODUCTIVE', pattern: 'teams' },
        { teamId: null, appName: 'Zoom', category: 'PRODUCTIVE', pattern: 'zoom' },
        { teamId: null, appName: 'Netflix', category: 'UNPRODUCTIVE', pattern: 'netflix' },
        { teamId: null, appName: 'Steam / Gaming', category: 'UNPRODUCTIVE', pattern: 'steam' },
        { teamId: null, appName: 'File Explorer', category: 'NEUTRAL', pattern: 'explorer' },
        { teamId: null, appName: 'Notepad', category: 'NEUTRAL', pattern: 'notepad' },
      ];

      // If HR team exists
      if (hrTeam) {
        defaultPresets.push(
          { teamId: hrTeam.id, appName: 'Naukri', category: 'PRODUCTIVE', pattern: 'naukri' },
          { teamId: hrTeam.id, appName: 'LinkedIn', category: 'PRODUCTIVE', pattern: 'linkedin' },
          { teamId: hrTeam.id, appName: 'Indeed', category: 'PRODUCTIVE', pattern: 'indeed' },
          { teamId: hrTeam.id, appName: 'Visual Studio Code', category: 'NEUTRAL', pattern: 'code' },
        );
      }

      // If Engineering team exists
      if (engTeam) {
        defaultPresets.push(
          { teamId: engTeam.id, appName: 'Visual Studio Code', category: 'PRODUCTIVE', pattern: 'code' },
          { teamId: engTeam.id, appName: 'GitHub', category: 'PRODUCTIVE', pattern: 'github' },
          { teamId: engTeam.id, appName: 'Terminal Console', category: 'PRODUCTIVE', pattern: 'terminal' },
          { teamId: engTeam.id, appName: 'Postman', category: 'PRODUCTIVE', pattern: 'postman' },
          { teamId: engTeam.id, appName: 'Naukri', category: 'UNPRODUCTIVE', pattern: 'naukri' },
          { teamId: engTeam.id, appName: 'Instagram', category: 'UNPRODUCTIVE', pattern: 'instagram' },
        );
      }

      for (const p of defaultPresets) {
        const existing = await (prisma as any).teamProductivityRule.findFirst({
          where: { teamId: p.teamId, appName: p.appName },
        });
        if (existing) {
          await (prisma as any).teamProductivityRule.update({
            where: { id: existing.id },
            data: { category: p.category, pattern: p.pattern },
          });
        } else {
          await (prisma as any).teamProductivityRule.create({
            data: p,
          });
        }
      }

      res.status(200).json({ status: 'success', message: 'Preset rules initialized successfully' });
    } catch (err) {
      next(err);
    }
  }
}
