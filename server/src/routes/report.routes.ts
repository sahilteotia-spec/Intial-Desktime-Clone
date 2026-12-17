import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';

const router = Router();

router.use(authenticate);

router.get('/data', ReportController.getReportJSON);
router.get('/daily', ReportController.getDailyReportJSON);
router.get('/export/csv', ReportController.exportCSV);
router.get('/export/excel', ReportController.exportExcel);
router.get('/export/pdf', ReportController.exportPDF);
router.post('/send-weekly-email', authorizeRoles('ADMIN'), ReportController.sendWeeklyEmail);

export default router;
