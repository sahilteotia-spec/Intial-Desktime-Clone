import * as bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { User, Role } from '@prisma/client';
import prisma from '../config/db';
import redis from '../config/redis';
import { AppError } from '../middleware/errorHandler';

const ACCESS_TOKEN_SECRET = process.env.JWT_ACCESS_SECRET || 'access_secret';
const REFRESH_TOKEN_SECRET = process.env.JWT_REFRESH_SECRET || 'refresh_secret';
const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY_DAYS = 7;

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}

export class AuthService {
  static async hashPassword(password: string): Promise<string> {
    return await bcrypt.hash(password, 10);
  }

  static generateAccessToken(user: User & { role: Role }): string {
    const payload: TokenPayload = {
      userId: user.id,
      email: user.email,
      role: user.role.name,
    };
    return jwt.sign(payload, ACCESS_TOKEN_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRY });
  }

  static async generateRefreshToken(userId: string): Promise<string> {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRY_DAYS);

    // Generate token with unique JWT ID
    const token = jwt.sign({ userId, jti: crypto.randomUUID() }, REFRESH_TOKEN_SECRET, {
      expiresIn: `${REFRESH_TOKEN_EXPIRY_DAYS}d`,
    });

    // Save refresh token to database
    await prisma.refreshToken.create({
      data: {
        userId,
        token,
        expiresAt,
      },
    });

    return token;
  }

  static async register(data: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
  }) {
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) {
      throw new AppError('Email already registered', 400);
    }

    const employeeRole = await prisma.role.findUnique({ where: { name: 'EMPLOYEE' } });
    if (!employeeRole) {
      throw new AppError('Default role not found', 500);
    }

    const user = await prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        roleId: employeeRole.id,
        isActive: true,
      },
      include: {
        role: true,
      },
    });

    return user;
  }

  static async verifyRefreshToken(token: string): Promise<string> {
    try {
      const decoded = jwt.verify(token, REFRESH_TOKEN_SECRET) as { userId: string };
      
      const storedToken = await prisma.refreshToken.findUnique({
        where: { token },
      });

      if (!storedToken || storedToken.expiresAt < new Date()) {
        if (storedToken) {
          await prisma.refreshToken.delete({ where: { id: storedToken.id } });
        }
        throw new AppError('Refresh token expired or invalid', 401);
      }

      return decoded.userId;
    } catch (err) {
      throw new AppError('Invalid refresh token', 401);
    }
  }

  static async rotateRefreshToken(oldToken: string): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
    const userId = await this.verifyRefreshToken(oldToken);

    // Get user
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new AppError('User not found or disabled', 401);
    }

    // Delete old refresh token
    await prisma.refreshToken.deleteMany({
      where: { token: oldToken },
    });

    // Generate new tokens
    const accessToken = this.generateAccessToken(user);
    const refreshToken = await this.generateRefreshToken(user.id);

    return { accessToken, refreshToken, userId: user.id };
  }

  static async logout(refreshToken: string) {
    if (refreshToken) {
      await prisma.refreshToken.deleteMany({
        where: { token: refreshToken },
      });
    }
  }
}
