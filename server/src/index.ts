import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'path';
import dotenv from 'dotenv';

// Config & Middleware
import { errorHandler } from './middleware/errorHandler';
import { apiRateLimiter } from './middleware/rateLimiter';
import { authenticateImageAccess } from './middleware/auth';

// Routes
import authRoutes from './routes/auth.routes';
import timeRoutes from './routes/time.routes';
import adminRoutes from './routes/admin.routes';
import reportRoutes from './routes/report.routes';
import integrationRoutes from './routes/integration.routes';

// Socket Handler
import { initSocketHandler } from './sockets/tracker.socket';
import { startWeeklyReportScheduler } from './services/weeklyReportScheduler';

// Database
import prisma from './config/db';

dotenv.config();

const app = express();
app.set('trust proxy', true);
const server = http.createServer(app);

// Socket.io Setup
const io = new Server(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    credentials: true,
  },
});

// Init Socket listeners
initSocketHandler(io);

// Global Middleware
app.use(helmet({
  crossOriginResourcePolicy: false, // allow loading uploaded images on frontend
  contentSecurityPolicy: false,
}));

app.use(cors({
  origin: true,
  credentials: true,
}));

app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static uploads: Avatars are public, Screenshots require authentication
app.use('/uploads/avatars', express.static(path.join(__dirname, '../public/uploads/avatars')));

// SECURED SCREENSHOTS: Verify authentication and permissions before serving image files
app.use('/uploads/screenshots', authenticateImageAccess);
app.use('/uploads/screenshots', express.static(path.join(__dirname, '../public/uploads/screenshots')));

// Rate Limiting on standard API endpoints
app.use('/api/', apiRateLimiter);

// Route Bindings
app.use('/api/auth', authRoutes);
app.use('/api/time', timeRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/integrations', integrationRoutes);

// Base route for health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date() });
});

// Serve frontend dashboard build
const clientDistPath = path.join(__dirname, '../../client/dist');
app.use(express.static(clientDistPath));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/health') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(clientDistPath, 'index.html'));
});

// Error handling middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  startWeeklyReportScheduler();
});

// Watchdog: Auto-close stale open TimeEntries when desktop ping stopped > 5 minutes ago
setInterval(async () => {
  try {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const staleEntries = await prisma.timeEntry.findMany({
      where: {
        endTime: null,
        user: {
          OR: [
            { lastDesktopPing: { lt: fiveMinutesAgo } },
            { lastDesktopPing: null },
          ],
        },
      },
      include: {
        user: { select: { lastDesktopPing: true, desktopStatus: true } },
        activityLogs: { orderBy: { timestamp: 'desc' }, take: 1 },
      },
    });

    for (const entry of staleEntries) {
      let closeTime = entry.startTime;
      if (entry.user.lastDesktopPing && entry.user.lastDesktopPing > closeTime) {
        closeTime = entry.user.lastDesktopPing;
      }
      if (entry.activityLogs && entry.activityLogs.length > 0 && entry.activityLogs[0].timestamp > closeTime) {
        closeTime = entry.activityLogs[0].timestamp;
      }
      await prisma.timeEntry.update({
        where: { id: entry.id },
        data: { endTime: closeTime },
      });
    }
  } catch (err) {
    console.error('Error auto-closing stale time entries:', err);
  }
}, 60 * 1000);

