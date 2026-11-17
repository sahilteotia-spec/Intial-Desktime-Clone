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

  static async exportCSV(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const data = await ReportService.getReportData(filters);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=desktime-report.csv');

      let csv = 'Employee,Team,Total Time,Core Shift Time (09:00-20:00),Passive / Overtime,Active Time,Idle Time,Productive Time,Unproductive Time,Neutral Time,Productivity Score (%)\n';
      
      for (const row of data) {
        csv += `"${row.employeeName}","${row.teamName}",${formatDuration(row.totalTimeSec)},${formatDuration(row.coreTimeSec)},${formatDuration(row.passiveTimeSec)},${formatDuration(row.activeTimeSec)},${formatDuration(row.idleTimeSec)},${formatDuration(row.productiveTimeSec)},${formatDuration(row.unproductiveTimeSec)},${formatDuration(row.neutralTimeSec)},${row.productivityScore}\n`;
      }

      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  }

  static async exportExcel(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const data = await ReportService.getReportData(filters);

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('DeskTime Report');

      worksheet.columns = [
        { header: 'Employee', key: 'employee', width: 25 },
        { header: 'Team', key: 'team', width: 20 },
        { header: 'Total Time', key: 'total', width: 15 },
        { header: 'Core Shift Time', key: 'core', width: 18 },
        { header: 'Passive / Overtime', key: 'passive', width: 18 },
        { header: 'Active Time', key: 'active', width: 15 },
        { header: 'Idle Time', key: 'idle', width: 15 },
        { header: 'Productive Time', key: 'productive', width: 18 },
        { header: 'Unproductive Time', key: 'unproductive', width: 18 },
        { header: 'Neutral Time', key: 'neutral', width: 15 },
        { header: 'Productivity Score (%)', key: 'score', width: 22 },
      ];

      // Format Header Row
      worksheet.getRow(1).font = { bold: true };

      for (const row of data) {
        worksheet.addRow({
          employee: row.employeeName,
          team: row.teamName,
          total: formatDuration(row.totalTimeSec),
          core: formatDuration(row.coreTimeSec),
          passive: formatDuration(row.passiveTimeSec),
          active: formatDuration(row.activeTimeSec),
          idle: formatDuration(row.idleTimeSec),
          productive: formatDuration(row.productiveTimeSec),
          unproductive: formatDuration(row.unproductiveTimeSec),
          neutral: formatDuration(row.neutralTimeSec),
          score: row.productivityScore,
        });
      }

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=desktime-report.xlsx');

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
      res.setHeader('Content-Disposition', 'attachment; filename=desktime-report.pdf');

      doc.pipe(res);

      // Title
      doc.font('Helvetica-Bold').fontSize(18).text('DeskTime Activity Report', { align: 'center' });
      doc.fontSize(10).font('Helvetica').text(`Range: ${filters.startDate.toLocaleDateString()} - ${filters.endDate.toLocaleDateString()}`, { align: 'center' });
      doc.moveDown(2);

      // Draw Table Headers
      const startX = 30;
      let startY = 100;
      const colWidths = [120, 80, 60, 60, 60, 60, 60, 60, 60];
      const headers = ['Employee', 'Team', 'Total', 'Active', 'Idle', 'Productive', 'Unproductive', 'Neutral', 'Score (%)'];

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
          formatDuration(row.activeTimeSec),
          formatDuration(row.idleTimeSec),
          formatDuration(row.productiveTimeSec),
          formatDuration(row.unproductiveTimeSec),
          formatDuration(row.neutralTimeSec),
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
