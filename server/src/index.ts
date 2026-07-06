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
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    credentials: true,
  },
});

// Init Socket listeners
initSocketHandler(io);

// Global Middleware
app.use(helmet({
  crossOriginResourcePolicy: false, // allow loading uploaded images on frontend
}));

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));

app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static uploaded screenshots/avatars
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads')));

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

// Error handling middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});
