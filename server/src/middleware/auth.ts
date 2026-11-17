import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from './errorHandler';
import prisma from '../config/db';
import { TokenPayload } from '../services/auth.service';

const ACCESS_TOKEN_SECRET = process.env.JWT_ACCESS_SECRET || 'access_secret';

// Extend Express Request interface to hold auth details
declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Access denied. No token provided.', 401);
    }

    const token = authHeader.split(' ')[1];
    
    // Verify token
    const decoded = jwt.verify(token, ACCESS_TOKEN_SECRET) as TokenPayload;
    
    // Check if user is active in DB
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
    });

    if (!user || !user.isActive) {
      throw new AppError('User not found or account is disabled.', 403);
    }

    req.user = decoded;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(new AppError('Token expired.', 401));
    }
    next(new AppError('Invalid access token.', 401));
  }
};

export const authorizeRoles = (...roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError('Unauthorized.', 401));
    }

    if (!roles.includes(req.user.role)) {
      return next(new AppError('Forbidden. Insufficient permissions.', 403));
    }

    next();
  };
};

export const authenticateImageAccess = async (req: Request, res: Response, next: NextFunction) => {
  try {
    let token = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.split(' ')[1]
      : (req.query.token as string | undefined) || req.cookies?.accessToken;

    if (!token) {
      throw new AppError('Access denied. Authentication token required to view employee screenshots.', 401);
    }

    const decoded = jwt.verify(token, ACCESS_TOKEN_SECRET) as TokenPayload;

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new AppError('User not found or account is disabled.', 403);
    }

    // Role-based screenshot privacy protection:
    // ADMIN can view all employee screenshots. An EMPLOYEE can only view their own screenshots.
    if (decoded.role !== 'ADMIN') {
      const filename = req.path.split('/').pop() || '';
      if (filename) {
        const screenshot = await prisma.screenshot.findFirst({
          where: { imageUrl: { contains: filename } },
        });
        if (screenshot && screenshot.userId !== decoded.userId) {
          throw new AppError('Forbidden. You do not have permission to view other employees\' screenshots.', 403);
        }
      }
    }

    req.user = decoded;
    next();
  } catch (err: any) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(new AppError('Screenshot access token expired.', 401));
    }
    next(new AppError(err.message || 'Invalid or unauthorized screenshot access token.', err.statusCode || 401));
  }
};
