import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { TimeController } from '../controllers/time.controller';
import { authenticate } from '../middleware/auth';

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
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'screenshot-' + uniqueSuffix + path.extname(file.originalname));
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

// All time tracking routes require authentication
router.use(authenticate);

router.post('/clock-in', TimeController.clockIn);
router.post('/clock-out', TimeController.clockOut);
router.post('/track', TimeController.track);
router.post('/activity-logs', TimeController.logActivities);
router.post('/sync', TimeController.syncOfflineData);
router.post('/screenshots', upload.single('screenshot'), TimeController.uploadScreenshot);
router.get('/status', TimeController.getStatus);
router.get('/projects', TimeController.getProjects);
router.get('/settings/tracking', TimeController.getTrackingSettings);

export default router;
