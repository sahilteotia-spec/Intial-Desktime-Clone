import { Server, Socket } from 'socket.io';
import { TimeService } from '../services/time.service';
import { EmailService } from '../services/email.service';
import redis from '../config/redis';
import prisma from '../config/db';

// Keep track of socket-to-user mappings in memory for quick lookups on disconnect
const socketToUserMap = new Map<string, string>();
let ioInstance: Server | null = null;

export const getIO = (): Server | null => ioInstance;

export const initSocketHandler = (io: Server) => {
  ioInstance = io;
  io.on('connection', (socket: Socket) => {
    console.log(`Socket connected: ${socket.id}`);

    // Admin joins admin channel to receive real-time dashboard events
    socket.on('join_admin_room', async () => {
      socket.join('admins');
      console.log(`Admin joined channel: ${socket.id}`);
      
      // Send initial list of active users to the joining admin
      const activeUsers = await TimeService.getOnlineUsers();
      socket.emit('active_users_update', activeUsers);
    });

    // Employee sends continuous heartbeats about their active status
    socket.on('heartbeat', async (data: {
      userId: string;
      status: 'TRACKING' | 'IDLE' | 'OFFLINE';
      currentProject: { id: string; name: string } | null;
      currentTask: { id: string; name: string } | null;
      currentEntryId: string | null;
      isDesktopApp?: boolean;
    }) => {
      // Strictly ignore tracking heartbeats from web browser tabs! Desktop app is exclusive source of truth.
      if (!data.isDesktopApp) {
        return;
      }
      socketToUserMap.set(socket.id, data.userId);

      // Update their status in Redis (extends TTL)
      await TimeService.updateActiveState(data.userId, {
        currentProject: data.currentProject,
        currentTask: data.currentTask,
        currentEntryId: data.currentEntryId,
        status: data.status,
      });

      // Broadcast new active user lists to admins
      const activeUsers = await TimeService.getOnlineUsers();
      io.to('admins').emit('active_users_update', activeUsers);

      // Persist desktop ping to PostgreSQL
      prisma.user.update({
        where: { id: data.userId },
        data: {
          lastDesktopPing: new Date(),
          desktopInstalled: true,
          desktopStatus: data.status,
        },
      }).catch(() => {});
    });

    // Handle user manual updates (such as clock-in/out triggers)
    socket.on('status_change', async (userId: string) => {
      const activeUsers = await TimeService.getOnlineUsers();
      io.to('admins').emit('active_users_update', activeUsers);
    });

    socket.on('disconnect', async () => {
      console.log(`Socket disconnected: ${socket.id}`);
      const userId = socketToUserMap.get(socket.id);
      
      if (userId) {
        socketToUserMap.delete(socket.id);

        // Check if user has any other active socket connections
        const activeSockets = await io.in(userId).fetchSockets();
        if (activeSockets.length === 0) {
          // No more active sockets for user, mark offline in Redis cache
          const key = `active_user:${userId}`;
          const raw = await redis.get(key);
          let wasActivelyTracking = false;
          let currentAppName = 'SR TRACK';

          if (raw) {
            const state = JSON.parse(raw);
            wasActivelyTracking = state.status === 'TRACKING' || state.status === 'IDLE';
            currentAppName = state.currentProject?.name || state.currentTask?.name || currentAppName;
            state.status = 'OFFLINE';
            state.lastHeartbeat = new Date().toISOString();
            // Cache as OFFLINE for a short while, then let it expire
            await redis.set(key, JSON.stringify(state), 'EX', 10);
          }

          // Update active state in Redis
          if (raw) {
            const state = JSON.parse(raw);
            state.lastHeartbeat = new Date().toISOString();
            await redis.set(key, JSON.stringify(state), 'EX', 30);
          }

          // Push updated state to admins
          const activeUsers = await TimeService.getOnlineUsers();
          io.to('admins').emit('active_users_update', activeUsers);
        }
      }
    });
  });
};
