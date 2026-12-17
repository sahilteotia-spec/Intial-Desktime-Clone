import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/db';
import redis from '../config/redis';
import { AuthService } from '../services/auth.service';
import { TimeService } from '../services/time.service';
import { EmailService } from '../services/email.service';
import { AppError } from '../middleware/errorHandler';
import { getSmartCategory } from '../services/productivityDictionary';
import { BannerService, getLatestDesktopVersion, AnnouncementBanner } from '../services/banner.service';
import { calculateMetricsFromRecords } from '../services/desktimeMetrics.service';
import { getIO } from '../sockets/tracker.socket';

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
  code: 'ONLINE' | 'IDLE' | 'APP_STOPPED' | 'APP_TERMINATED' | 'APP_CRASHED' | 'ON_BREAK' | 'APP_MISSING' | 'NEVER_INSTALLED' | 'OFF_DUTY' | 'ADMIN_ACTIVE' | 'ADMIN_EXEMPT';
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

function calculateAppCompliance(user: any, settings: any, live?: any, crashData?: any, forceKilledData?: any): ComplianceResult {
  const now = new Date();
  const lastPing = user.lastDesktopPing ? new Date(user.lastDesktopPing) : null;
  const tz = settings?.timezone || 'Asia/Kolkata';
  const nowZoned = getZonedTimeDetails(now, tz);
  const pingZoned = lastPing ? getZonedTimeDetails(lastPing, tz) : null;

  // Strict Weekend Pause: Completely Off-Duty on Saturdays & Sundays
  if (nowZoned.isWeekend) {
    return {
      code: 'OFF_DUTY',
      label: 'Weekend (Office Closed)',
      severity: 'neutral',
      detail: 'Tracking is completely stopped on Saturdays & Sundays',
    };
  }

  // If user never connected the desktop tracker:
  if (!user.desktopInstalled && !lastPing) {
    return {
      code: 'NEVER_INSTALLED',
      label: 'Never Installed',
      severity: 'warning',
      detail: 'Desktop tracker has never connected from this account',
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

  // 1. Actively Online & Pinging (diffMinutes < 3):
  // The desktop agent sends heartbeats/logs every 60-90s. If it pinged in the last 3 minutes, it is running and online!
  const isCurrentlyOnline = diffMinutes < 3 && user.desktopStatus !== 'OFFLINE';

  if (isCurrentlyOnline) {
    const isOnBreak = live && (live.status === 'BREAK' || live.breakActive);
    if (isOnBreak) {
      return {
        code: 'ON_BREAK',
        label: '☕ On Break (30m)',
        severity: 'warning',
        detail: 'Employee is on private scheduled break',
      };
    }
    const isIdle = live?.status === 'IDLE';
    return {
      code: isIdle ? 'IDLE' : 'ONLINE',
      label: isIdle ? 'Away / Idle' : 'Online & Tracking',
      severity: 'success',
      detail: 'Connected right now',
    };
  }

  // 2. Active Live Tracking from streaming socket
  if (live && live.status === 'TRACKING' && diffMinutes < 5) {
    return {
      code: 'ONLINE',
      label: 'Connected & Tracking',
      severity: 'success',
      detail: 'Active desktop session running',
    };
  }

  if (live && (live.status === 'BREAK' || live.breakActive) && diffMinutes < 15) {
    return {
      code: 'ON_BREAK',
      label: '☕ On Break (30m)',
      severity: 'warning',
      detail: 'Employee is on private scheduled break',
    };
  }

  if (live && live.status === 'IDLE' && diffMinutes < 5) {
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

  // 3. Force-Killed Alert (only if recorded AND not subsequently recovered)
  if (forceKilledData) {
    const killTimeMs = forceKilledData.closedAt ? new Date(forceKilledData.closedAt).getTime() : 0;
    const recoveredAfterKill = lastPing && lastPing.getTime() > (killTimeMs + 5000);
    if (!recoveredAfterKill) {
      const killedTime = forceKilledData.closedAt
        ? new Date(forceKilledData.closedAt).toLocaleTimeString('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true })
        : (pingZoned?.formattedTime || 'recently');
      return {
        code: 'APP_TERMINATED',
        label: `🚨 Force Killed at ${killedTime}`,
        severity: 'danger',
        detail: `App was abruptly killed while active (${forceKilledData.appName || 'SR TRACK'})`,
      };
    }
  }

  // 4. Check if there is an unresolved app crash (only if not recovered)
  if (crashData) {
    const crashTimeMs = crashData.timestamp ? new Date(crashData.timestamp).getTime() : 0;
    const recoveredAfterCrash = lastPing && lastPing.getTime() > (crashTimeMs + 5000);
    if (!recoveredAfterCrash) {
      const crashTime = crashData.timestamp
        ? new Date(crashData.timestamp).toLocaleTimeString('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true })
        : 'recently';
      return {
        code: 'APP_CRASHED',
        label: `⚠️ App Crash at ${crashTime}`,
        severity: 'danger',
        detail: `App encountered an error: ${crashData.reason || crashData.error || 'Unexpected crash'}`,
      };
    }
  }

  // If user explicitly logged out of their installed desktop tracker:
  if (user.desktopStatus === 'OFFLINE') {
    return {
      code: 'APP_STOPPED',
      label: 'Offline (Logged Out)',
      severity: 'neutral',
      detail: 'Employee signed out of the desktop tracker',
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

  // If outside core shift hours (e.g. passive evening/night time or early morning), employees are off-duty.
  if (!isWorkHours) {
    const shiftStart = settings?.workStartHour || '09:00';
    const shiftEnd = settings?.workEndHour || '18:00';
    return {
      code: 'OFF_DUTY',
      label: 'Off-Duty (Passive Hours)',
      severity: 'neutral',
      detail: `Core shift is ${shiftStart} - ${shiftEnd}. Last active ${pingZoned?.formattedTime || 'recently'}`,
    };
  }

  // Inside Core Shift Hours (09:00 - 20:00), but offline for >= 3 minutes:
  if (isToday) {
    let offlineLabel = '';
    if (diffMinutes < 60) {
      offlineLabel = `Offline (${diffMinutes}m ago)`;
    } else if (pingZoned?.formattedTime) {
      offlineLabel = `Offline (since ${pingZoned.formattedTime})`;
    } else {
      const hours = Math.floor(diffMinutes / 60);
      offlineLabel = `Offline (${hours}h ago)`;
    }
    return {
      code: 'APP_STOPPED',
      label: offlineLabel,
      severity: diffMinutes < 15 ? 'warning' : 'danger',
      detail: `App not sending heartbeats during work hours (last active ${pingZoned?.formattedTime || 'recently'})`,
    };
  } else {
    const diffDays = Math.floor((now.getTime() - lastPing.getTime()) / (1000 * 60 * 60 * 24));
    return {
      code: 'APP_MISSING',
      label: diffDays <= 1 ? 'Not Connected Today' : `Offline (${diffDays}d ago)`,
      severity: 'danger',
      detail: `Last active ${pingZoned?.dateKey || lastPing.toLocaleDateString()} - Possible uninstall or disabled from startup`,
    };
  }
}

export class AdminController {
  // --- Employees Management ---
  static async getUsers(req: Request, res: Response, next: NextFunction) {
    try {
      let users: any[] | null = null;
      let settings: any = null;
      try {
        const cached = await redis.get('cache:db_users_bundle');
        if (cached) {
          const parsed = JSON.parse(cached);
          users = parsed.users;
          settings = parsed.settings;
        }
      } catch (e) {}

      if (!users || !settings) {
        [settings, users] = await Promise.all([
          prisma.settings.findUnique({ where: { id: 'global' } }),
          prisma.user.findMany({
            include: {
              role: true,
              team: true,
            },
            orderBy: { createdAt: 'desc' },
          }),
        ]);
        try {
          await redis.set('cache:db_users_bundle', JSON.stringify({ settings, users }), 'EX', 30);
        } catch (e) {}
      }

      const onlineStates = await TimeService.getOnlineUsers();
      const onlineMap = new Map(onlineStates.map((s) => [s.userId, s]));

      // Query Redis for active crash and force-kill reports for users
      const [crashDataList, forceKilledList] = await Promise.all([
        Promise.all(
          users.map(async (u) => {
            try {
              const raw = await redis.get(`user_crash:${u.id}`);
              if (!raw) return null;
              const parsed = JSON.parse(raw);
              const live = onlineMap.get(u.id);
              const lastPingMs = u.lastDesktopPing ? new Date(u.lastDesktopPing).getTime() : 0;
              const crashMs = parsed.timestamp ? new Date(parsed.timestamp).getTime() : 0;
              if ((live && live.status === 'TRACKING') || (lastPingMs > crashMs + 5000)) {
                await redis.del(`user_crash:${u.id}`);
                return null;
              }
              return parsed;
            } catch {
              return null;
            }
          })
        ),
        Promise.all(
          users.map(async (u) => {
            try {
              const raw = await redis.get(`user_force_killed:${u.id}`);
              if (!raw) return null;
              const parsed = JSON.parse(raw);
              const live = onlineMap.get(u.id);
              const lastPingMs = u.lastDesktopPing ? new Date(u.lastDesktopPing).getTime() : 0;
              const killMs = parsed.closedAt ? new Date(parsed.closedAt).getTime() : 0;
              // If user has actively reconnected or is tracking after the kill, clean up the flag
              if ((live && live.status === 'TRACKING') || (lastPingMs > killMs + 5000)) {
                await redis.del(`user_force_killed:${u.id}`);
                return null;
              }
              return parsed;
            } catch {
              return null;
            }
          })
        ),
      ]);

      const crashMap = new Map<string, any>();
      const forceKilledMap = new Map<string, any>();
      users.forEach((u, idx) => {
        if (crashDataList[idx]) {
          crashMap.set(u.id, crashDataList[idx]);
        }
        if (forceKilledList[idx]) {
          forceKilledMap.set(u.id, forceKilledList[idx]);
        }
      });

      let pendingIds = new Set<string>();
      try {
        const members = await redis.smembers('pending_approval_users');
        pendingIds = new Set(members || []);
      } catch (e) {}

      const sanitized = users.map((u) => {
        const live = onlineMap.get(u.id);
        const crash = crashMap.get(u.id);
        const kill = forceKilledMap.get(u.id);
        const compliance = calculateAppCompliance(u, settings, live, crash, kill);
        const isPendingApproval = !u.isActive && (pendingIds.has(u.id) || (!u.desktopInstalled && !u.lastDesktopPing));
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
          isPendingApproval,
          avatarUrl: u.avatarUrl,
          mustChangePassword: u.mustChangePassword,
          lastDesktopPing: u.lastDesktopPing,
          desktopInstalled: u.desktopInstalled,
          desktopAppVersion: u.desktopAppVersion,
          screenshotsEnabled: (u as any).screenshotsEnabled !== false,
          desktopStatus: live ? live.status : u.desktopStatus,
          desktopClosedAt: u.desktopClosedAt,
          compliance,
          createdAt: u.createdAt,
        };
      });

      res.set('Cache-Control', 'no-store');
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

      await Promise.allSettled([
        redis.del('cache:db_users_bundle'),
        redis.srem('pending_approval_users', user.id),
      ]);

      getIO()?.to('admins').emit('employees_updated', {
        type: 'created',
        userId: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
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

      await redis.del('cache:db_users_bundle').catch(() => {});

      getIO()?.to('admins').emit('employees_updated', {
        type: 'updated',
        userId: updated.id,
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
        await Promise.allSettled([
          redis.del('cache:db_users_bundle'),
          redis.srem('pending_approval_users', id),
        ]);
        return res.status(200).json({
          status: 'success',
          alreadyDeleted: true,
          deletedUserId: id,
          message: 'Employee already deleted',
        });
      }

      // Prevent self-deletion
      if (user.id === req.user!.userId) {
        throw new AppError('Cannot delete yourself', 400);
      }

      try {
        await prisma.user.delete({ where: { id } });
      } catch (deleteErr: any) {
        if (deleteErr?.code === 'P2025') {
          await Promise.allSettled([
            redis.del('cache:db_users_bundle'),
            redis.srem('pending_approval_users', id),
          ]);
          return res.status(200).json({
            status: 'success',
            alreadyDeleted: true,
            deletedUserId: id,
            message: 'Employee already deleted',
          });
        }
        throw deleteErr;
      }

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'DELETE_USER',
          details: `Deleted user ${user.email}`,
        },
      });

      await Promise.allSettled([
        redis.del('cache:db_users_bundle'),
        redis.srem('pending_approval_users', id),
      ]);

      getIO()?.to('admins').emit('employees_updated', {
        type: 'deleted',
        userId: id,
        name: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        deletedBy: req.user!.userId,
      });

      res.status(200).json({
        status: 'success',
        deletedUserId: id,
        message: 'Employee deleted successfully',
      });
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

      if (isActive) {
        const wasPending = await redis.srem('pending_approval_users', id).catch(() => 0);
        if (wasPending || (!user.isActive && !user.desktopInstalled && !user.lastDesktopPing)) {
          EmailService.sendAccountApprovedEmail({
            toEmail: user.email,
            employeeName: `${user.firstName} ${user.lastName}`,
          });
        }
      }

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: isActive ? 'ENABLE_USER' : 'DISABLE_USER',
          details: `${isActive ? 'Enabled' : 'Disabled'} user ${user.email}`,
        },
      });

      await Promise.allSettled([
        redis.del('cache:db_users_bundle'),
        redis.srem('pending_approval_users', id),
      ]);

      getIO()?.to('admins').emit('employees_updated', {
        type: 'updated',
        userId: id,
      });

      res.status(200).json({ status: 'success', message: `User account ${isActive ? 'enabled' : 'disabled'} successfully` });
    } catch (err) {
      next(err);
    }
  }

  static async toggleUserScreenshots(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) throw new AppError('User not found', 404);

      const current = (user as any).screenshotsEnabled !== false;
      const screenshotsEnabled = req.body?.screenshotsEnabled !== undefined
        ? Boolean(req.body.screenshotsEnabled)
        : !current;

      const updated = await (prisma.user as any).update({
        where: { id },
        data: { screenshotsEnabled },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'UPDATE_USER',
          details: `Updated screenshots for ${user.email} to ${screenshotsEnabled ? 'ENABLED' : 'DISABLED'}`,
        },
      });

      redis.del('cache:db_users_bundle').catch(() => {});
      redis.srem('pending_approval_users', id).catch(() => {});

      res.status(200).json({ status: 'success', screenshotsEnabled: updated.screenshotsEnabled });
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

  // Coalesced short-lived cache for getOnlineUsers so rapid socket-driven refreshes never overload Postgres
  private static onlineUsersCache: { data: any; expiresAt: number } | null = null;
  private static onlineUsersInFlight: Promise<any> | null = null;

  // --- Real-time Online Users Widget ---
  static async getOnlineUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const now = Date.now();
      if (AdminController.onlineUsersCache && now < AdminController.onlineUsersCache.expiresAt) {
        return res.status(200).json(AdminController.onlineUsersCache.data);
      }

      if (!AdminController.onlineUsersInFlight) {
        AdminController.onlineUsersInFlight = AdminController.computeOnlineUsersPayload()
          .then((payload) => {
            AdminController.onlineUsersCache = {
              data: payload,
              expiresAt: Date.now() + 2000,
            };
            return payload;
          })
          .finally(() => {
            AdminController.onlineUsersInFlight = null;
          });
      }

      const payload = await AdminController.onlineUsersInFlight;
      return res.status(200).json(payload);
    } catch (err) {
      next(err);
    }
  }

  private static async computeOnlineUsersPayload() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

      const [settings, employees, todayAttendances, todayEntries, todayLogs, allRules] = await Promise.all([
        prisma.settings.findUnique({ where: { id: 'global' } }),
        prisma.user.findMany({
          where: { isActive: true },
          include: { role: true, team: true },
          orderBy: { firstName: 'asc' },
        }),
        prisma.attendance.findMany({
          where: { date: today },
        }),
        prisma.timeEntry.findMany({
          where: { startTime: { gte: today } },
          orderBy: { startTime: 'asc' },
        }),
        prisma.activityLog.findMany({
          where: { timestamp: { gte: today } },
          select: { userId: true, appName: true, windowTitle: true, duration: true, category: true, timestamp: true },
          orderBy: { timestamp: 'asc' },
        }),
        (prisma as any).teamProductivityRule.findMany(),
      ]);

      const entriesByUser = new Map<string, typeof todayEntries>();
      for (const e of todayEntries) {
        const list = entriesByUser.get(e.userId) || [];
        list.push(e);
        entriesByUser.set(e.userId, list);
      }

      const logsByUser = new Map<string, typeof todayLogs>();
      for (const l of todayLogs) {
        const list = logsByUser.get(l.userId) || [];
        list.push(l);
        logsByUser.set(l.userId, list);
      }

      const attendanceMap = new Map(todayAttendances.map((a) => [a.userId, a]));
      const onlineStates = await TimeService.getOnlineUsers();
      const onlineMap = new Map(onlineStates.map((s) => [s.userId, s]));

      const forceKilledList = await Promise.all(
        employees.map(async (u) => {
          try {
            const raw = await redis.get(`user_force_killed:${u.id}`);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            const live = onlineMap.get(u.id);
            const lastPingMs = u.lastDesktopPing ? new Date(u.lastDesktopPing).getTime() : 0;
            const killMs = parsed.closedAt ? new Date(parsed.closedAt).getTime() : 0;
            if ((live && live.status === 'TRACKING') || (lastPingMs > killMs + 5000)) {
              await redis.del(`user_force_killed:${u.id}`);
              return null;
            }
            return parsed;
          } catch {
            return null;
          }
        })
      );
      const forceKilledMap = new Map<string, any>();
      employees.forEach((u, idx) => {
        if (forceKilledList[idx]) forceKilledMap.set(u.id, forceKilledList[idx]);
      });

      const users = employees.map((u) => {
        const live = onlineMap.get(u.id);
        const att = attendanceMap.get(u.id);
        const kill = forceKilledMap.get(u.id);
        const comp = calculateAppCompliance(u, settings, live, undefined, kill);

        const userMetrics = calculateMetricsFromRecords({
          dayStart: today,
          isToday: true,
          userObj: {
            id: u.id,
            teamId: u.teamId || null,
            desktopStatus: u.desktopStatus,
            lastDesktopPing: u.lastDesktopPing,
          },
          attendance: att ? { clockIn: att.clockIn, clockOut: att.clockOut } : null,
          entries: entriesByUser.get(u.id) || [],
          activityLogs: logsByUser.get(u.id) || [],
          allRules,
          workStartHour: settings?.workStartHour || '09:00',
          workEndHour: settings?.workEndHour || '20:00',
          includeTimeline: false,
        });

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
          desktopAppVersion: u.desktopAppVersion,
          screenshotsEnabled: (u as any).screenshotsEnabled !== false,
          compliance: comp,
          todayMetrics: userMetrics,
          clockInLatitude: att?.clockInLatitude ?? (live?.clockInLatitude || null),
          clockInLongitude: att?.clockInLongitude ?? (live?.clockInLongitude || null),
          locationFlagged: att?.locationFlagged ?? (live?.locationFlagged || false),
          locationSource: (att as any)?.locationSource || live?.locationSource || 'ISP_IP',
        };
      });

      const activeTrackedUsers = users.filter((u) => u.todayMetrics.timeAtWorkSeconds > 0);
      const totalProductiveSeconds = users.reduce((s, u) => s + u.todayMetrics.productiveSeconds, 0);
      const totalDesktimeSeconds = users.reduce((s, u) => s + u.todayMetrics.desktimeSeconds, 0);
      const totalTimeAtWorkSeconds = users.reduce((s, u) => s + u.todayMetrics.timeAtWorkSeconds, 0);
      const totalProjectsSeconds = users.reduce((s, u) => s + u.todayMetrics.projectsSeconds, 0);
      const avgEffectivenessPct =
        totalTimeAtWorkSeconds > 0
          ? Math.min(100, Number(((totalProductiveSeconds / totalTimeAtWorkSeconds) * 100).toFixed(2)))
          : 0;
      const avgProductivityPct =
        totalDesktimeSeconds > 0
          ? Math.min(100, Number(((totalProductiveSeconds / totalDesktimeSeconds) * 100).toFixed(2)))
          : 0;

      const summary = {
        total: users.length,
        workingNow: users.filter((u) => u.compliance.code === 'ONLINE').length,
        idle: users.filter((u) => u.compliance.code === 'IDLE').length,
        appStoppedOrMissing: users.filter((u) => u.compliance.severity === 'danger').length,
        neverInstalled: users.filter((u) => u.compliance.code === 'NEVER_INSTALLED').length,
        offDuty: users.filter((u) => u.compliance.code === 'OFF_DUTY').length,
        teamMetrics: {
          activeEmployeesCount: activeTrackedUsers.length,
          totalProductiveSeconds,
          totalDesktimeSeconds,
          totalTimeAtWorkSeconds,
          totalProjectsSeconds,
          avgEffectivenessPct,
          avgProductivityPct,
        },
      };

      return { status: 'success', summary, users };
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
        const [year, month, day] = (date as string).split('-').map(Number);
        // IST is UTC+5:30. Start of day in IST is 18:30 UTC of previous day
        const startOfDay = new Date(Date.UTC(year, month - 1, day, 0, 0, 0) - 5.5 * 3600 * 1000);
        const endOfDay = new Date(startOfDay.getTime() + 24 * 3600 * 1000 - 1);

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

      redis.del('cache:discovered_apps').catch(() => {});

      res.status(200).json({ status: 'success', rule });
    } catch (err) {
      next(err);
    }
  }

  static async deleteProductivityRule(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      await (prisma as any).teamProductivityRule.delete({ where: { id } });
      redis.del('cache:discovered_apps').catch(() => {});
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

      redis.del('cache:discovered_apps').catch(() => {});

      res.status(200).json({ status: 'success', message: 'Preset rules initialized successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async getDiscoveredApps(req: Request, res: Response, next: NextFunction) {
    try {
      try {
        const cached = await redis.get('cache:discovered_apps');
        if (cached) {
          return res.status(200).json({ status: 'success', discovered: JSON.parse(cached) });
        }
      } catch (e) {}

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Find aggregated apps from ActivityLog
      const activityGroup = await prisma.activityLog.groupBy({
        by: ['appName'],
        _sum: { duration: true },
        _count: { _all: true },
        where: {
          timestamp: { gte: thirtyDaysAgo },
          appName: { not: '' },
        },
        orderBy: {
          _sum: { duration: 'desc' },
        },
        take: 100,
      });

      // Get existing rules to see which apps have explicit rules
      const existingRules = await (prisma as any).teamProductivityRule.findMany({
        select: { appName: true, category: true, teamId: true },
      });

      const ruleMap = new Map<string, { category: string; teamId: string | null }>();
      for (const r of existingRules) {
        ruleMap.set(r.appName.toLowerCase().trim(), { category: r.category, teamId: r.teamId });
      }

      const discovered = activityGroup.map((item) => {
        const appName = item.appName;
        const lower = appName.toLowerCase().trim();
        const existingRule = ruleMap.get(lower);
        const smartCat = getSmartCategory(appName);

        return {
          appName,
          totalDuration: item._sum.duration || 0,
          activityCount: item._count._all,
          hasCustomRule: !!existingRule,
          currentCategory: existingRule ? existingRule.category : (smartCat || 'PRODUCTIVE'),
          isSmartDictMatch: !!smartCat,
        };
      });

      try {
        await redis.set('cache:discovered_apps', JSON.stringify(discovered), 'EX', 600);
      } catch (e) {}

      res.status(200).json({ status: 'success', discovered });
    } catch (err) {
      next(err);
    }
  }

  // Global Notification Banner & Desktop Update Prompt Controls
  static async getBanner(req: Request, res: Response, next: NextFunction) {
    try {
      const [banner, latestDesktopVersion, forceUpdateState] = await Promise.all([
        BannerService.getRawBanner(),
        getLatestDesktopVersion(),
        BannerService.getForceUpdateState(),
      ]);
      res.status(200).json({
        status: 'success',
        banner,
        latestDesktopVersion,
        forceUpdateState,
      });
    } catch (err) {
      next(err);
    }
  }

  static async updateBanner(req: Request, res: Response, next: NextFunction) {
    try {
      const schema = z.object({
        title: z.string().min(1).max(160),
        message: z.string().min(1).max(600),
        actionLabel: z.string().max(60).optional(),
        actionUrl: z.string().max(500).optional(),
        severity: z.enum(['warning', 'info', 'success', 'danger']).default('info'),
        targetAudience: z.enum(['ALL', 'OUTDATED_DESKTOP']).default('ALL'),
        targetVersion: z.string().max(30).optional(),
        sendDesktopNotification: z.boolean().default(true),
        isActive: z.boolean().default(true),
      });

      const body = schema.parse(req.body);
      const latestVersion = await getLatestDesktopVersion();

      const banner: AnnouncementBanner = {
        id: `banner-${Date.now()}`,
        title: body.title.trim(),
        message: body.message.trim(),
        actionLabel: body.actionLabel?.trim() || undefined,
        actionUrl: body.actionUrl?.trim() || undefined,
        severity: body.severity,
        targetAudience: body.targetAudience,
        targetVersion: body.targetAudience === 'OUTDATED_DESKTOP' ? (body.targetVersion?.trim() || latestVersion) : undefined,
        sendDesktopNotification: body.sendDesktopNotification,
        isActive: body.isActive,
        createdAt: new Date().toISOString(),
        createdBy: req.user?.email || 'Admin',
      };

      await BannerService.saveBanner(banner);

      const io = getIO();
      if (io) {
        io.emit('announcement_banner', banner);
      }

      res.status(200).json({ status: 'success', banner });
    } catch (err) {
      next(err);
    }
  }

  static async clearBanner(req: Request, res: Response, next: NextFunction) {
    try {
      const banner = await BannerService.clearBanner(req.user?.email || 'Admin');
      const io = getIO();
      if (io) {
        io.emit('announcement_banner', banner);
      }
      res.status(200).json({ status: 'success', banner });
    } catch (err) {
      next(err);
    }
  }

  static async forceDesktopUpdate(req: Request, res: Response, next: NextFunction) {
    try {
      const bodySchema = z.object({
        userId: z.string().nullable().optional(),
        targetVersion: z.string().optional(),
        alsoBroadcastBanner: z.boolean().optional().default(true),
      });
      const body = bodySchema.parse(req.body || {});
      const latestVersion = body.targetVersion || (await getLatestDesktopVersion());

      const forceState = await BannerService.setForceUpdateState({
        id: `force-${Date.now()}`,
        targetVersion: latestVersion,
        targetUserId: body.userId || null,
        requestedAt: new Date().toISOString(),
        requestedBy: req.user?.email || 'Admin',
      });

      let updatedBanner: AnnouncementBanner | null = null;
      if (body.alsoBroadcastBanner) {
        updatedBanner = await BannerService.saveBanner({
          id: `update-prompt-${Date.now()}`,
          title: `SR TRACK Update Available (v${latestVersion})`,
          message: `Your system is running on an older version of SR TRACK. Click here to update to v${latestVersion} now.`,
          actionLabel: 'Click Here to Update',
          actionUrl: 'https://steadyrabbit.duckdns.org/updates/SR-TRACK-Setup.exe',
          severity: 'warning',
          targetAudience: 'OUTDATED_DESKTOP',
          targetVersion: latestVersion,
          sendDesktopNotification: true,
          isActive: true,
          createdAt: new Date().toISOString(),
          createdBy: req.user?.email || 'Admin',
        });
      }

      const io = getIO();
      if (io) {
        io.emit('force_desktop_update', forceState);
        if (updatedBanner) {
          io.emit('announcement_banner', updatedBanner);
        }
      }

      res.status(200).json({
        status: 'success',
        message: `Force update command dispatched for v${latestVersion}`,
        forceUpdateState: forceState,
        banner: updatedBanner,
      });
    } catch (err) {
      next(err);
    }
  }
}
