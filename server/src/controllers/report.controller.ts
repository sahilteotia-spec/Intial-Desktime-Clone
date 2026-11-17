import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { ReportService } from '../services/report.service';
import { AppError } from '../middleware/errorHandler';

const querySchema = z.object({
  startDate: z.string().transform((v) => new Date(v)),
  endDate: z.string().transform((v) => new Date(v)),
  teamId: z.string().optional(),
  userId: z.string().optional(),
});

const formatDuration = (totalSecs: number) => {
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  return `${h}h ${m}m`;
};

export class ReportController {
  static async getReportJSON(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const data = await ReportService.getReportData(filters);
      res.status(200).json({ status: 'success', data });
    } catch (err) {
      next(err);
    }
  }

  static async getDailyReportJSON(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const data = await ReportService.getDailyAttendanceLedger(filters);
      res.status(200).json({ status: 'success', data });
    } catch (err) {
      next(err);
    }
  }

  static async exportCSV(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const dailyData = await ReportService.getDailyAttendanceLedger(filters);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=sr-track-daily-attendance.csv');

      let csv = 'Date,Day,Employee,Team,Status,Clock In,Clock Out,Core Shift Total,Core Productive,Core Idle,Passive / OT Total,Passive Productive,Total Tracked,Net Payable Hours (Productive),Total Idle,Productivity Score (%)\n';
      
      for (const row of dailyData) {
        csv += `"${row.formattedDate}","${row.dayOfWeek}","${row.employeeName}","${row.teamName}","${row.status}","${row.clockInTime}","${row.clockOutTime}",${formatDuration(row.coreTimeSec)},${formatDuration(row.coreProductiveSec)},${formatDuration(row.coreIdleSec)},${formatDuration(row.passiveTimeSec)},${formatDuration(row.passiveProductiveSec)},${formatDuration(row.totalTimeSec)},${formatDuration(row.totalProductiveSec)},${formatDuration(row.totalIdleSec)},${row.productivityScore}%\n`;
      }

      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  }

  static async exportExcel(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const [summaryData, dailyData] = await Promise.all([
        ReportService.getReportData(filters),
        ReportService.getDailyAttendanceLedger(filters),
      ]);

      const workbook = new ExcelJS.Workbook();

      // Sheet 1: Daily Attendance Ledger (Itemized Row Per Date Per Employee)
      const dailySheet = workbook.addWorksheet('Daily Attendance Ledger');
      dailySheet.columns = [
        { header: 'Date', key: 'date', width: 14 },
        { header: 'Day', key: 'day', width: 8 },
        { header: 'Employee', key: 'employee', width: 22 },
        { header: 'Team', key: 'team', width: 16 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Clock In', key: 'clockIn', width: 12 },
        { header: 'Clock Out', key: 'clockOut', width: 12 },
        { header: 'Core Shift Total', key: 'coreTotal', width: 16 },
        { header: 'Core Productive', key: 'coreProd', width: 16 },
        { header: 'Core Idle', key: 'coreIdle', width: 14 },
        { header: 'Passive / OT Total', key: 'passiveTotal', width: 18 },
        { header: 'Passive Productive', key: 'passiveProd', width: 18 },
        { header: 'Total Tracked', key: 'total', width: 15 },
        { header: 'Net Payable (Prod)', key: 'payable', width: 18 },
        { header: 'Total Idle', key: 'idle', width: 14 },
        { header: 'Productivity %', key: 'score', width: 15 },
      ];

      dailySheet.getRow(1).font = { bold: true };
      dailySheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE6F4EA' },
      };

      for (const row of dailyData) {
        dailySheet.addRow({
          date: row.formattedDate,
          day: row.dayOfWeek,
          employee: row.employeeName,
          team: row.teamName,
          status: row.status,
          clockIn: row.clockInTime,
          clockOut: row.clockOutTime,
          coreTotal: formatDuration(row.coreTimeSec),
          coreProd: formatDuration(row.coreProductiveSec),
          coreIdle: formatDuration(row.coreIdleSec),
          passiveTotal: formatDuration(row.passiveTimeSec),
          passiveProd: formatDuration(row.passiveProductiveSec),
          total: formatDuration(row.totalTimeSec),
          payable: formatDuration(row.totalProductiveSec),
          idle: formatDuration(row.totalIdleSec),
          score: `${row.productivityScore}%`,
        });
      }

      // Sheet 2: Employee Summary Rollup
      const summarySheet = workbook.addWorksheet('Employee Summary Rollup');
      summarySheet.columns = [
        { header: 'Employee', key: 'employee', width: 22 },
        { header: 'Team', key: 'team', width: 16 },
        { header: 'Total Tracked', key: 'total', width: 15 },
        { header: 'Core Shift Total', key: 'core', width: 16 },
        { header: 'Core Productive', key: 'coreProd', width: 16 },
        { header: 'Passive / OT Total', key: 'passive', width: 18 },
        { header: 'Passive Productive', key: 'passiveProd', width: 18 },
        { header: 'Net Payable Hours', key: 'payable', width: 18 },
        { header: 'Total Idle Time', key: 'idle', width: 15 },
        { header: 'Productivity Score', key: 'score', width: 18 },
      ];

      summarySheet.getRow(1).font = { bold: true };
      summarySheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE8F0FE' },
      };

      for (const row of summaryData) {
        summarySheet.addRow({
          employee: row.employeeName,
          team: row.teamName,
          total: formatDuration(row.totalTimeSec),
          core: formatDuration(row.coreTimeSec),
          coreProd: formatDuration(row.coreMetrics?.productiveTimeSec || 0),
          passive: formatDuration(row.passiveTimeSec),
          passiveProd: formatDuration(row.passiveMetrics?.productiveTimeSec || 0),
          payable: formatDuration(row.productiveTimeSec),
          idle: formatDuration(row.idleTimeSec),
          score: `${row.productivityScore}%`,
        });
      }

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=sr-track-payroll-attendance.xlsx');

      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  }

  static async exportPDF(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const data = await ReportService.getReportData(filters);

      const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape' });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename=sr-track-payroll-report.pdf');

      doc.pipe(res);

      // Title
      doc.font('Helvetica-Bold').fontSize(18).text('SR TRACK - Payroll & Attendance Report', { align: 'center' });
      doc.fontSize(10).font('Helvetica').text(`Period: ${filters.startDate.toLocaleDateString()} - ${filters.endDate.toLocaleDateString()}`, { align: 'center' });
      doc.moveDown(2);

      // Draw Table Headers
      const startX = 30;
      let startY = 100;
      const colWidths = [120, 80, 65, 65, 65, 65, 65, 65, 60];
      const headers = ['Employee', 'Team', 'Total', 'Core Shift', 'Passive/OT', 'Core Prod', 'Passive Prod', 'Payable', 'Score (%)'];

      doc.font('Helvetica-Bold').fontSize(9);
      headers.forEach((header, index) => {
        const offset = colWidths.slice(0, index).reduce((a, b) => a + b, 0);
        doc.text(header, startX + offset, startY, { width: colWidths[index], align: 'left' });
      });

      // Draw line below headers
      doc.moveTo(startX, startY + 15).lineTo(800 - startX, startY + 15).stroke();
      startY += 25;

      // Table Rows
      doc.font('Helvetica').fontSize(8);
      for (const row of data) {
        if (startY > 520) {
          doc.addPage();
          startY = 50;
          doc.font('Helvetica-Bold').fontSize(9);
          headers.forEach((header, index) => {
            const offset = colWidths.slice(0, index).reduce((a, b) => a + b, 0);
            doc.text(header, startX + offset, startY, { width: colWidths[index], align: 'left' });
          });
          doc.moveTo(startX, startY + 15).lineTo(800 - startX, startY + 15).stroke();
          startY += 25;
          doc.font('Helvetica').fontSize(8);
        }

        const values = [
          row.employeeName,
          row.teamName,
          formatDuration(row.totalTimeSec),
          formatDuration(row.coreTimeSec),
          formatDuration(row.passiveTimeSec),
          formatDuration(row.coreMetrics?.productiveTimeSec || 0),
          formatDuration(row.passiveMetrics?.productiveTimeSec || 0),
          formatDuration(row.productiveTimeSec),
          `${row.productivityScore}%`,
        ];

        values.forEach((value, index) => {
          const offset = colWidths.slice(0, index).reduce((a, b) => a + b, 0);
          doc.text(value, startX + offset, startY, { width: colWidths[index], align: 'left' });
        });

        startY += 20;
      }

      doc.end();
    } catch (err) {
      next(err);
    }
  }
}
