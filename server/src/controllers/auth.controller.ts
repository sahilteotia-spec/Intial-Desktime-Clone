import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/db';
import redis from '../config/redis';
import jwt from 'jsonwebtoken';
import { AuthService } from '../services/auth.service';
import { AppError } from '../middleware/errorHandler';
import * as bcrypt from 'bcrypt';

// Schema Validations
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  firstName: z.string().min(1, 'First name is required'),
  lastName: z.string().min(1, 'Last name is required'),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
  rememberMe: z.boolean().optional().default(false),
});

const changePasswordSchema = z.object({
  oldPassword: z.string().optional(),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

export class AuthController {
  static async register(req: Request, res: Response, next: NextFunction) {
    return res.status(403).json({
      status: 'error',
      message: 'Public registration is disabled. Employee accounts must be provisioned by the workspace administrator.',
    });
  }

  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const body = loginSchema.parse(req.body);
      
      // Find user
      const user = await prisma.user.findUnique({
        where: { email: body.email },
        include: { role: true },
      });

      if (!user || !user.isActive) {
        throw new AppError('Invalid credentials or account is disabled', 401);
      }

      // Verify password
      const passwordMatch = await bcrypt.compare(body.password, user.passwordHash);
      if (!passwordMatch) {
        throw new AppError('Invalid credentials', 401);
      }

      // Generate tokens
      const accessToken = AuthService.generateAccessToken(user);
      const refreshToken = await AuthService.generateRefreshToken(user.id);

      // Save session info to Redis
      await prisma.session.create({
        data: {
          userId: user.id,
          token: refreshToken,
          device: req.headers['user-agent'] || 'Unknown',
          ipAddress: req.ip || 'Unknown',
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      // Set refresh token in HTTP-only cookie (30 days default)
      const cookieExpiry = 30 * 24 * 60 * 60 * 1000;

      res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: cookieExpiry,
      });

      res.status(200).json({
        status: 'success',
        accessToken,
        refreshToken,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role.name,
          avatarUrl: user.avatarUrl,
          mustChangePassword: user.mustChangePassword,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async refreshToken(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.body?.refreshToken || req.cookies?.refreshToken;
      if (!token) {
        throw new AppError('Refresh token is required', 400);
      }

      const { accessToken, refreshToken: newRefreshToken, userId } = await AuthService.rotateRefreshToken(token);

      // Set new refresh token cookie
      res.cookie('refreshToken', newRefreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.status(200).json({
        status: 'success',
        accessToken,
        refreshToken: newRefreshToken,
      });
    } catch (err) {
      res.clearCookie('refreshToken');
      next(err);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.cookies.refreshToken || req.body.refreshToken;
      if (token) {
        await AuthService.logout(token);
        await prisma.session.deleteMany({ where: { token } });
      }

      // Also mark OFFLINE via Authorization header if available
      const authHeader = req.headers['authorization'];
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const decoded: any = jwt.decode(authHeader.substring(7));
          if (decoded?.userId) {
            const now = new Date();
            await prisma.user.update({
              where: { id: decoded.userId },
              data: { 
                desktopStatus: 'OFFLINE',
                desktopClosedAt: now,
              },
            });
            await prisma.timeEntry.updateMany({
              where: {
                userId: decoded.userId,
                endTime: null,
              },
              data: {
                endTime: now,
              },
            });
            await redis.del(`active_user:${decoded.userId}`);
            await redis.del(`user_force_killed:${decoded.userId}`);
          }
        } catch (e) {}
      }

      res.clearCookie('refreshToken', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
      });

      res.status(200).json({
        status: 'success',
        message: 'Logged out successfully',
      });
    } catch (err) {
      next(err);
    }
  }

  static async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Not authenticated', 401);
      }

      const user = await prisma.user.findUnique({
        where: { id: req.user.userId },
        include: { role: true, team: true },
      });

      if (!user) {
        throw new AppError('User not found', 404);
      }

      res.status(200).json({
        status: 'success',
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role.name,
          avatarUrl: user.avatarUrl,
          team: user.team ? { id: user.team.id, name: user.team.name } : null,
          mustChangePassword: user.mustChangePassword,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = z.object({ email: z.string().email() }).parse(req.body);

      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        // Return success even if email not found to prevent user enumeration
        res.status(200).json({
          status: 'success',
          message: 'If the email is registered, a reset link will be sent.',
        });
        return;
      }

      // Generate a mock reset token
      const token = Math.random().toString(36).substring(2, 15);
      console.log(`[MOCK EMAIL] Password Reset requested for ${email}. Link: http://localhost:5173/reset-password?token=${token}&email=${email}`);

      res.status(200).json({
        status: 'success',
        message: 'Password reset instructions sent. Please check console logs.',
      });
    } catch (err) {
      next(err);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password, token } = z.object({
        email: z.string().email(),
        password: z.string().min(6),
        token: z.string(),
      }).parse(req.body);

      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        throw new AppError('Invalid email or expired token', 400);
      }

      // In real app, we would verify token in DB/Redis. For mock:
      if (!token) {
        throw new AppError('Invalid reset token', 400);
      }

      const passwordHash = await AuthService.hashPassword(password);
      await prisma.user.update({
        where: { email },
        data: {
          passwordHash,
          mustChangePassword: false,
        },
      });

      // Clear refresh tokens
      await prisma.refreshToken.deleteMany({ where: { userId: user.id } });

      res.status(200).json({
        status: 'success',
        message: 'Password reset successfully. You can now login.',
      });
    } catch (err) {
      next(err);
    }
  }

  static async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Unauthorized', 401);
      }

      const body = changePasswordSchema.parse(req.body);

      const user = await prisma.user.findUnique({
        where: { id: req.user.userId },
      });

      if (!user) {
        throw new AppError('User not found', 404);
      }

      // If user is not in forced-change mode, require and verify old password
      if (!user.mustChangePassword) {
        if (!body.oldPassword) {
          throw new AppError('Current password is required', 400);
        }
        const match = await bcrypt.compare(body.oldPassword, user.passwordHash);
        if (!match) {
          throw new AppError('Incorrect current password', 400);
        }
      }
      // When mustChangePassword is true, user already authenticated with their temp credentials, so allow direct update.

      const newHash = await AuthService.hashPassword(body.newPassword);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          mustChangePassword: false,
        },
      });

      // Log action
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: 'PASSWORD_CHANGE',
          details: `User changed password successfully`,
          ipAddress: req.ip,
        },
      });

      res.status(200).json({
        status: 'success',
        message: 'Password updated successfully.',
      });
    } catch (err) {
      next(err);
    }
  }
}
