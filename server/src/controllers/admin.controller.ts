import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/db';
import { AuthService } from '../services/auth.service';
import { TimeService } from '../services/time.service';
import { AppError } from '../middleware/errorHandler';

// Schemas
const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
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

export class AdminController {
  // --- Employees Management ---
  static async getUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const users = await prisma.user.findMany({
        include: {
          role: true,
          team: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      const sanitized = users.map((u) => ({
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
        createdAt: u.createdAt,
      }));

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

      const passwordHash = await AuthService.hashPassword(body.password);
      const user = await prisma.user.create({
        data: {
          email: body.email,
          passwordHash,
          firstName: body.firstName,
          lastName: body.lastName,
          roleId: body.roleId,
          teamId: body.teamId || null,
          isActive: true,
        },
      });

      await prisma.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'CREATE_USER',
          details: `Created user ${user.email} (${user.id})`,
        },
      });

      res.status(201).json({ status: 'success', user });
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
        data: { passwordHash: hash },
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
      const users = await TimeService.getOnlineUsers();
      res.status(200).json({ status: 'success', users });
    } catch (err) {
      next(err);
    }
  }

  // --- Audit Logs ---
  static async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const logs = await prisma.auditLog.findMany({
        include: { user: true },
        orderBy: { createdAt: 'desc' },
        take: 100, // limit to latest 100 logs
      });

      const formatted = logs.map((log) => ({
        id: log.id,
        action: log.action,
        details: log.details,
        ipAddress: log.ipAddress,
        createdAt: log.createdAt,
        userEmail: log.user ? log.user.email : 'System',
      }));

      res.status(200).json({ status: 'success', logs: formatted });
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
}
