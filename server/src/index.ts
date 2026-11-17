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

// Socket Handler
import { initSocketHandler } from './sockets/tracker.socket';

dotenv.config();

const app = express();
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
});
