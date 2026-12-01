import { Router } from 'express';
import { AdminController } from '../controllers/admin.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';

const router = Router();

// Protect all routes in this file with admin permission
router.use(authenticate);
router.use(authorizeRoles('ADMIN'));

// Users
router.get('/users', AdminController.getUsers);
router.post('/users', AdminController.createUser);
router.put('/users/:id', AdminController.updateUser);
router.delete('/users/:id', AdminController.deleteUser);
router.patch('/users/:id/status', AdminController.toggleUserStatus);
router.patch('/users/:id/screenshots', AdminController.toggleUserScreenshots);
router.post('/users/:id/reset-password', AdminController.resetUserPassword);

// Teams
router.get('/teams', AdminController.getTeams);
router.post('/teams', AdminController.createTeam);
router.put('/teams/:id', AdminController.updateTeam);
router.delete('/teams/:id', AdminController.deleteTeam);

// Projects
router.get('/projects', AdminController.getProjects);
router.post('/projects', AdminController.createProject);
router.put('/projects/:id', AdminController.updateProject);

// Tasks
router.post('/projects/:projectId/tasks', AdminController.createTask);
router.put('/tasks/:id', AdminController.updateTask);

// Settings
router.get('/settings', AdminController.getSettings);
router.put('/settings', AdminController.updateSettings);

// Dashboard Widgets
router.get('/online-users', AdminController.getOnlineUsers);

// Audit Logs
router.get('/audit-logs', AdminController.getAuditLogs);

// Attendance Records
router.get('/attendance', AdminController.getAttendanceLogs);

// Screenshots Gallery
router.get('/screenshots', AdminController.getScreenshots);

// Roles
router.get('/roles', AdminController.getRoles);

// Productivity Rules
router.get('/productivity-rules', AdminController.getProductivityRules);
router.get('/productivity-rules/discovered', AdminController.getDiscoveredApps);
router.post('/productivity-rules', AdminController.createProductivityRule);
router.delete('/productivity-rules/:id', AdminController.deleteProductivityRule);
router.post('/productivity-rules/seed-presets', AdminController.seedPresetRules);

// Announcement Banner & Force Update Controls
router.get('/banner', AdminController.getBanner);
router.put('/banner', AdminController.updateBanner);
router.delete('/banner', AdminController.clearBanner);
router.post('/desktop/force-update', AdminController.forceDesktopUpdate);

export default router;
