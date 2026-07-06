import { Server, Socket } from 'socket.io';
import { TimeService } from '../services/time.service';
import redis from '../config/redis';

// Keep track of socket-to-user mappings in memory for quick lookups on disconnect
const socketToUserMap = new Map<string, string>();

export const initSocketHandler = (io: Server) => {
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
    }) => {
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
          if (raw) {
            const state = JSON.parse(raw);
            state.status = 'OFFLINE';
            state.lastHeartbeat = new Date().toISOString();
            // Cache as OFFLINE for a short while, then let it expire
            await redis.set(key, JSON.stringify(state), 'EX', 10);
          }

          // Push updated offline state to admins
          const activeUsers = await TimeService.getOnlineUsers();
          io.to('admins').emit('active_users_update', activeUsers);
        }
      }
    });
  });
};
