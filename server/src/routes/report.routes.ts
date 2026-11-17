import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

router.use(authenticate);

router.get('/data', ReportController.getReportJSON);
router.get('/daily', ReportController.getDailyReportJSON);
router.get('/export/csv', ReportController.exportCSV);
router.get('/export/excel', ReportController.exportExcel);
router.get('/export/pdf', ReportController.exportPDF);

export default router;
