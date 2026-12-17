import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { TimeController } from '../controllers/time.controller';
import { authenticate } from '../middleware/auth';
import prisma from '../config/db';

const router = Router();

// Ensure upload directory exists
const uploadDir = path.join(__dirname, '../../public/uploads/screenshots');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Multer Config
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: async (req, file, cb) => {
    try {
      const userId = req.user?.userId;
      let userName = 'User';
      if (userId) {
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (user) {
          userName = `${user.firstName}_${user.lastName}`.replace(/[^a-zA-Z0-9_]/g, '');
        }
      }
      const todayStr = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
      const timeStr = new Date().toTimeString().split(' ')[0].replace(/:/g, '-'); // HH-MM-SS
      cb(null, `${userName}_${todayStr}_${timeStr}${path.extname(file.originalname)}`);
    } catch (err: any) {
      cb(err instanceof Error ? err : new Error(String(err)), file.originalname);
    }
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|webp/;
    const ext = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mime = allowedTypes.test(file.mimetype);
    if (ext && mime) {
      return cb(null, true);
    }
    cb(new Error('Only images (jpg, jpeg, png, webp) are allowed'));
  },
});

// Public settings endpoint (allows desktop client and agents to inspect shift hours)
router.get('/settings/tracking', TimeController.getTrackingSettings);

// All time tracking routes require authentication
router.use(authenticate);

router.post('/clock-in', TimeController.clockIn);
router.post('/clock-out', TimeController.clockOut);
router.post('/track', TimeController.track);
router.post('/activity-logs', TimeController.logActivities);
router.post('/log-activities', TimeController.logActivities);
router.post('/sync', TimeController.syncOfflineData);
router.post('/screenshots', upload.single('screenshot'), TimeController.uploadScreenshot);
router.get('/status', TimeController.getStatus);
router.get('/daily-summary', TimeController.getDailySummary);
router.get('/weekly-summary', TimeController.getWeeklySummary);
router.get('/projects', TimeController.getProjects);
router.post('/report-crash', TimeController.reportCrash);

export default router;
