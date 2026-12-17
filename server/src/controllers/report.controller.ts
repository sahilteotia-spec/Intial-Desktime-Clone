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
  view: z.enum(['daily', 'weekly']).optional().default('daily'),
  stream: z.enum(['ALL', 'CORE', 'PASSIVE']).optional().default('ALL'),
});

type StreamType = 'ALL' | 'CORE' | 'PASSIVE';
type ReportRow = Awaited<ReturnType<typeof ReportService.getReportData>>[number];
type DailyRow = Awaited<ReturnType<typeof ReportService.getDailyAttendanceLedger>>[number];

const STREAM_META: Record<StreamType, { title: string; hoursHeader: string; slug: string }> = {
  ALL: { title: 'All Tracked Time', hoursHeader: 'Hours at Work', slug: '' },
  CORE: { title: 'Core Shift', hoursHeader: 'Core Hours', slug: '-core-shift' },
  PASSIVE: { title: 'Passive Time', hoursHeader: 'Passive Time', slug: '-passive-time' },
};

const toPct = (num: number, den: number) =>
  den > 0 ? Math.min(100, Number(((num / den) * 100).toFixed(2))) : 0;

function pickSummaryStream(row: ReportRow, stream: StreamType) {
  if (stream === 'CORE') {
    const m = row.coreMetrics;
    return {
      hoursSec: m.totalTimeSec,
      activeSec: m.activeTimeSec,
      productiveSec: m.productiveTimeSec,
      efficiencyPct: m.efficiencyPct ?? toPct(m.productiveTimeSec, m.totalTimeSec),
    };
  }
  if (stream === 'PASSIVE') {
    const m = row.passiveMetrics;
    return {
      hoursSec: m.totalTimeSec,
      activeSec: m.activeTimeSec,
      productiveSec: m.productiveTimeSec,
      efficiencyPct: m.efficiencyPct ?? toPct(m.productiveTimeSec, m.totalTimeSec),
    };
  }
  return {
    hoursSec: row.hoursAtWorkSec,
    activeSec: row.activeTimeSec,
    productiveSec: row.productiveTimeSec,
    efficiencyPct: row.efficiencyPct,
  };
}

function pickDailyStream(row: DailyRow, stream: StreamType) {
  if (stream === 'CORE') {
    const hoursSec = row.coreTimeSec;
    return {
      hoursSec,
      activeSec: Math.max(0, row.coreTimeSec - row.coreIdleSec),
      prodSec: row.coreProductiveSec,
      neutralSec: row.coreNeutralSec,
      unprodSec: row.coreUnproductiveSec,
      idleSec: row.coreIdleSec,
      efficiencyPct: toPct(row.coreProductiveSec, hoursSec),
    };
  }
  if (stream === 'PASSIVE') {
    const hoursSec = row.passiveTimeSec;
    return {
      hoursSec,
      activeSec: Math.max(0, row.passiveTimeSec - row.passiveIdleSec),
      prodSec: row.passiveProductiveSec,
      neutralSec: row.passiveNeutralSec,
      unprodSec: row.passiveUnproductiveSec,
      idleSec: row.passiveIdleSec,
      efficiencyPct: toPct(row.passiveProductiveSec, hoursSec),
    };
  }
  return {
    hoursSec: row.hoursAtWorkSec,
    activeSec: row.activeTimeSec,
    prodSec: row.totalProductiveSec,
    neutralSec: row.totalNeutralSec,
    unprodSec: row.totalUnproductiveSec,
    idleSec: row.totalIdleSec,
    efficiencyPct: row.efficiencyPct,
  };
}

const formatDuration = (totalSecs: number) => {
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  return `${h}h ${m}m`;
};

const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;

export interface ReportPdfResult {
  buffer: Buffer;
  filename: string;
  totalEmployees: number;
  totalHoursSec: number;
  totalProductiveSec: number;
  avgEfficiencyPct: number;
}

export async function buildReportPdfBuffer(filters: {
  startDate: Date;
  endDate: Date;
  teamId?: string;
  userId?: string;
  stream?: StreamType;
}): Promise<ReportPdfResult> {
  const stream: StreamType = filters.stream || 'ALL';
  const meta = STREAM_META[stream];
  const data = (await ReportService.getReportData(filters)).sort(
    (a, b) => pickSummaryStream(b, stream).hoursSec - pickSummaryStream(a, stream).hoursSec || a.employeeName.localeCompare(b.employeeName)
  );

  const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape' });
  const chunks: Buffer[] = [];

  const bufferPromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const formatDateOnlyIST = (d: Date) =>
    d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  // Title
  const reportTitle =
    stream === 'ALL'
      ? 'SR TRACK - Weekly Collective Summary Report'
      : `SR TRACK - Weekly ${meta.title} Summary Report`;
  doc.font('Helvetica-Bold').fontSize(18).text(reportTitle, { align: 'center' });
  doc
    .fontSize(10)
    .font('Helvetica')
    .text(`Period: ${formatDateOnlyIST(filters.startDate)} - ${formatDateOnlyIST(filters.endDate)} (${meta.title})`, { align: 'center' });
  doc.moveDown(2);

  // Draw Table Headers
  const startX = 30;
  let startY = 100;
  const colWidths = [165, 120, 85, 100, 100, 105, 85];
  const headers = ['Employee', 'Team', 'Days Present', meta.hoursHeader, 'Active Time', 'Productive Time', 'Efficiency'];

  doc.font('Helvetica-Bold').fontSize(10);
  headers.forEach((header, index) => {
    const offset = colWidths.slice(0, index).reduce((a, b) => a + b, 0);
    doc.text(header, startX + offset, startY, { width: colWidths[index], align: 'left' });
  });

  // Draw line below headers
  doc.moveTo(startX, startY + 15).lineTo(800 - startX, startY + 15).stroke();
  startY += 25;

  let totalHoursSec = 0;
  let totalProductiveSec = 0;
  let efficiencySum = 0;

  // Table Rows
  doc.font('Helvetica').fontSize(9);
  for (const row of data) {
    if (startY > 520) {
      doc.addPage();
      startY = 50;
      doc.font('Helvetica-Bold').fontSize(10);
      headers.forEach((header, index) => {
        const offset = colWidths.slice(0, index).reduce((a, b) => a + b, 0);
        doc.text(header, startX + offset, startY, { width: colWidths[index], align: 'left' });
      });
      doc.moveTo(startX, startY + 15).lineTo(800 - startX, startY + 15).stroke();
      startY += 25;
      doc.font('Helvetica').fontSize(9);
    }

    const s = pickSummaryStream(row, stream);
    totalHoursSec += s.hoursSec;
    totalProductiveSec += s.productiveSec;
    efficiencySum += s.efficiencyPct;

    const values = [
      row.employeeName,
      row.teamName,
      String(row.daysPresent),
      formatDuration(s.hoursSec),
      formatDuration(s.activeSec),
      formatDuration(s.productiveSec),
      `${s.efficiencyPct.toFixed(2)}%`,
    ];

    values.forEach((value, index) => {
      const offset = colWidths.slice(0, index).reduce((a, b) => a + b, 0);
      doc.text(value, startX + offset, startY, { width: colWidths[index], align: 'left' });
    });

    startY += 22;
  }

  doc.end();
  const buffer = await bufferPromise;
  const toYmd = (d: Date) =>
    d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  return {
    buffer,
    filename: `sr-track-weekly-summary${meta.slug}-${toYmd(filters.startDate)}-to-${toYmd(filters.endDate)}.pdf`,
    totalEmployees: data.length,
    totalHoursSec,
    totalProductiveSec,
    avgEfficiencyPct: data.length > 0 ? Number((efficiencySum / data.length).toFixed(2)) : 0,
  };
}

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
      const stream = filters.stream;
      const meta = STREAM_META[stream];
      res.setHeader('Content-Type', 'text/csv');

      if (filters.view === 'weekly') {
        const summaryData = (await ReportService.getReportData(filters)).sort(
          (a, b) => pickSummaryStream(b, stream).hoursSec - pickSummaryStream(a, stream).hoursSec || a.employeeName.localeCompare(b.employeeName)
        );
        res.setHeader('Content-Disposition', `attachment; filename=sr-track-weekly-summary${meta.slug}.csv`);

        let csv = `Employee,Team,Days Present,${meta.hoursHeader},Active Time,Productive Time,Efficiency\n`;
        for (const row of summaryData) {
          const s = pickSummaryStream(row, stream);
          csv += [
            csvCell(row.employeeName),
            csvCell(row.teamName),
            row.daysPresent,
            csvCell(formatDuration(s.hoursSec)),
            csvCell(formatDuration(s.activeSec)),
            csvCell(formatDuration(s.productiveSec)),
            csvCell(`${s.efficiencyPct.toFixed(2)}%`),
          ].join(',') + '\n';
        }
        return res.status(200).send(csv);
      }

      const dailyData = await ReportService.getDailyAttendanceLedger(filters);
      res.setHeader('Content-Disposition', `attachment; filename=sr-track-daily-attendance${meta.slug}.csv`);

      let csv = `Date,Day,Employee,Team,Status,Clock In,Clock Out,${meta.hoursHeader},Active Time,Productive Time,Neutral Time,Unproductive Time,Idle / Break Time,Efficiency (%)\n`;
      for (const row of dailyData) {
        const d = pickDailyStream(row, stream);
        csv += [
          csvCell(row.formattedDate),
          csvCell(row.dayOfWeek),
          csvCell(row.employeeName),
          csvCell(row.teamName),
          csvCell(row.status),
          csvCell(row.clockInTime),
          csvCell(row.clockOutTime),
          csvCell(formatDuration(d.hoursSec)),
          csvCell(formatDuration(d.activeSec)),
          csvCell(formatDuration(d.prodSec)),
          csvCell(formatDuration(d.neutralSec)),
          csvCell(formatDuration(d.unprodSec)),
          csvCell(formatDuration(d.idleSec)),
          csvCell(`${d.efficiencyPct.toFixed(2)}%`),
        ].join(',') + '\n';
      }

      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  }

  static async exportExcel(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const stream = filters.stream;
      const meta = STREAM_META[stream];
      const workbook = new ExcelJS.Workbook();

      const buildWeeklySummarySheet = (rawSummary: ReportRow[]) => {
        const summaryData = [...rawSummary].sort(
          (a, b) => pickSummaryStream(b, stream).hoursSec - pickSummaryStream(a, stream).hoursSec || a.employeeName.localeCompare(b.employeeName)
        );
        const sheet = workbook.addWorksheet(stream === 'ALL' ? 'Weekly Summary' : `Weekly ${meta.title}`);
        sheet.columns = [
          { header: 'Employee', key: 'employee', width: 24 },
          { header: 'Team', key: 'team', width: 18 },
          { header: 'Days Present', key: 'daysPresent', width: 14 },
          { header: meta.hoursHeader, key: 'hoursAtWork', width: 16 },
          { header: 'Active Time', key: 'activeTime', width: 16 },
          { header: 'Productive Time', key: 'productiveTime', width: 18 },
          { header: 'Efficiency', key: 'efficiency', width: 14 },
        ];
        sheet.getRow(1).font = { bold: true };
        sheet.getRow(1).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFE6F4EA' },
        };
        for (const row of summaryData) {
          const s = pickSummaryStream(row, stream);
          sheet.addRow({
            employee: row.employeeName,
            team: row.teamName,
            daysPresent: row.daysPresent,
            hoursAtWork: formatDuration(s.hoursSec),
            activeTime: formatDuration(s.activeSec),
            productiveTime: formatDuration(s.productiveSec),
            efficiency: `${s.efficiencyPct.toFixed(2)}%`,
          });
        }
      };

      if (filters.view === 'weekly') {
        const summaryData = await ReportService.getReportData(filters);
        buildWeeklySummarySheet(summaryData);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=sr-track-weekly-summary${meta.slug}.xlsx`);
        await workbook.xlsx.write(res);
        return res.end();
      }

      const [summaryData, dailyData] = await Promise.all([
        ReportService.getReportData(filters),
        ReportService.getDailyAttendanceLedger(filters),
      ]);

      // Sheet 1: Daily Attendance Ledger (Itemized Row Per Date Per Employee)
      const dailySheet = workbook.addWorksheet(stream === 'ALL' ? 'Daily Attendance Ledger' : `Daily ${meta.title}`);
      dailySheet.columns = [
        { header: 'Date', key: 'date', width: 14 },
        { header: 'Day', key: 'day', width: 8 },
        { header: 'Employee', key: 'employee', width: 22 },
        { header: 'Team', key: 'team', width: 16 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Clock In', key: 'clockIn', width: 12 },
        { header: 'Clock Out', key: 'clockOut', width: 12 },
        { header: meta.hoursHeader, key: 'hoursAtWork', width: 16 },
        { header: 'Active Time', key: 'activeTime', width: 15 },
        { header: 'Productive Time', key: 'productive', width: 16 },
        { header: 'Neutral Time', key: 'neutral', width: 15 },
        { header: 'Unproductive Time', key: 'unproductive', width: 18 },
        { header: 'Idle / Break Time', key: 'idle', width: 16 },
        { header: 'Efficiency (%)', key: 'efficiency', width: 15 },
      ];

      dailySheet.getRow(1).font = { bold: true };
      dailySheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE6F4EA' },
      };

      for (const row of dailyData) {
        const d = pickDailyStream(row, stream);
        dailySheet.addRow({
          date: row.formattedDate,
          day: row.dayOfWeek,
          employee: row.employeeName,
          team: row.teamName,
          status: row.status,
          clockIn: row.clockInTime,
          clockOut: row.clockOutTime,
          hoursAtWork: formatDuration(d.hoursSec),
          activeTime: formatDuration(d.activeSec),
          productive: formatDuration(d.prodSec),
          neutral: formatDuration(d.neutralSec),
          unproductive: formatDuration(d.unprodSec),
          idle: formatDuration(d.idleSec),
          efficiency: `${d.efficiencyPct.toFixed(2)}%`,
        });
      }

      // Sheet 2: Collective Summary Rollup
      buildWeeklySummarySheet(summaryData);

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=sr-track-payroll-attendance${meta.slug}.xlsx`);

      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  }

  static async exportPDF(req: Request, res: Response, next: NextFunction) {
    try {
      const filters = querySchema.parse(req.query);
      const { buffer, filename } = await buildReportPdfBuffer(filters);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  }

  static async sendWeeklyEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const bodySchema = z.object({
        toEmail: z.string().email().optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        sample: z.boolean().optional().default(true),
      });
      const body = bodySchema.parse(req.body || {});
      const {
        dispatchWeeklyReportPdfEmail,
        getCurrentWeekRangeIST,
        DEFAULT_WEEKLY_REPORT_EMAIL,
      } = await import('../services/weeklyReportScheduler');

      const fallbackRange = getCurrentWeekRangeIST();
      const startDate = body.startDate ? new Date(body.startDate) : fallbackRange.startDate;
      const endDate = body.endDate ? new Date(body.endDate) : fallbackRange.endDate;
      const toEmail = body.toEmail || DEFAULT_WEEKLY_REPORT_EMAIL;

      const result = await dispatchWeeklyReportPdfEmail({
        toEmail,
        startDate,
        endDate,
        isSample: body.sample,
      });

      res.status(200).json({
        status: 'success',
        toEmail,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  }
}
