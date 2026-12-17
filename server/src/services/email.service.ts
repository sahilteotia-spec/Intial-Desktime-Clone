import nodemailer from 'nodemailer';

const ALERT_EMAIL = process.env.ADMIN_ALERT_EMAIL || 'sahilteotia935@gmail.com';

// Configure nodemailer transporter (uses SMTP if provided in .env, or test inbox fallback)
const getTransporter = async () => {
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      service: process.env.SMTP_SERVICE || 'gmail',
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }

  // Fallback test inbox for instant delivery verification without requiring SMTP credentials
  return nodemailer.createTransport({
    host: 'smtp.ethereal.email',
    port: 587,
    auth: {
      user: 'iwlqpgjwywlpyia7@ethereal.email',
      pass: 'kj35PN71QHSfNaM1s7',
    },
  });
};

export class EmailService {
  /**
   * Alert admin when an employee's tracking app is killed or terminated during shift hours
   */
  static async sendAppTerminationAlert(data: {
    employeeName: string;
    employeeEmail: string;
    incidentTime: Date;
    lastApp?: string;
    lastWindowTitle?: string;
    durationOfflineMinutes?: number;
  }) {
    const timeFormatted = data.incidentTime.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const subject = `🚨 ALERT: SR TRACK Agent Terminated - ${data.employeeName}`;
    
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #ef4444; color: white; padding: 18px 24px;">
          <h2 style="margin: 0; font-size: 20px;">🚨 Employee Tracking Agent Terminated</h2>
          <p style="margin: 4px 0 0; font-size: 14px; opacity: 0.9;">Process killed or heartbeats dropped during shift hours</p>
        </div>
        <div style="padding: 24px; background-color: #ffffff;">
          <p style="font-size: 15px; color: #334155;">Hello Admin,</p>
          <p style="font-size: 14px; color: #475569;">
            The Steady Rabbit tracking agent for <strong>${data.employeeName}</strong> stopped running during scheduled work hours without a registered break or pause.
          </p>
          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Employee:</td>
              <td style="padding: 10px 0; color: #0f172a;">${data.employeeName} (${data.employeeEmail})</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Incident Time:</td>
              <td style="padding: 10px 0; color: #0f172a;">${timeFormatted}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Last Active App:</td>
              <td style="padding: 10px 0; color: #0f172a;">${data.lastApp || 'Unknown'}${data.lastWindowTitle ? ` — "${data.lastWindowTitle}"` : ''}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Probable Cause:</td>
              <td style="padding: 10px 0; color: #dc2626; font-weight: bold;">Force Killed in Task Manager / Terminated Process</td>
            </tr>
          </table>
          <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 12px; border-radius: 4px; margin: 16px 0;">
            <span style="font-size: 13px; color: #991b1b;">
              ⚠️ The background watchdog has been notified to automatically attempt relaunching the tracking agent on their machine.
            </span>
          </div>
        </div>
        <div style="background-color: #f8fafc; padding: 14px 24px; text-align: center; font-size: 12px; color: #94a3b8;">
          SR TRACK • Steady Rabbit Automated Security Monitor
        </div>
      </div>
    `;

    console.log(`\n=============================================================`);
    console.log(`📧 [EMAIL ALERT TRIGGERED TO ${ALERT_EMAIL}]`);
    console.log(`Subject: ${subject}`);
    console.log(`Employee: ${data.employeeName} (${data.employeeEmail})`);
    console.log(`Incident Time: ${timeFormatted}`);
    console.log(`Last App: ${data.lastApp || 'N/A'}`);
    console.log(`=============================================================\n`);

    const transporter = await getTransporter();
    if (transporter) {
      try {
        const info = await transporter.sendMail({
          from: `"Steady Rabbit Monitor" <${process.env.SMTP_FROM || 'alerts@steadyrabbit.in'}>`,
          to: ALERT_EMAIL,
          subject,
          html: htmlContent,
        });
        console.log(`✅ [EmailService] Alert email delivered successfully to ${ALERT_EMAIL} (ID: ${info.messageId})`);
        const previewUrl = nodemailer.getTestMessageUrl(info);
        if (previewUrl) {
          console.log(`🔗 [EmailService] Live HTML Preview Link: ${previewUrl}`);
        }
      } catch (err: any) {
        console.error(`❌ [EmailService] Failed to send email to ${ALERT_EMAIL}:`, err.message);
      }
    }
  }

  /**
   * Alert admin when an employee's tracking app crashes with an error
   */
  static async sendAppCrashAlert(data: {
    employeeName: string;
    employeeEmail: string;
    errorMessage: string;
    errorStack?: string;
    incidentTime: Date;
  }) {
    const timeFormatted = data.incidentTime.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const subject = `⚠️ CRASH ALERT: SR TRACK Error - ${data.employeeName}`;

    console.log(`\n=============================================================`);
    console.log(`📧 [CRASH EMAIL ALERT TRIGGERED TO ${ALERT_EMAIL}]`);
    console.log(`Subject: ${subject}`);
    console.log(`Employee: ${data.employeeName} (${data.employeeEmail})`);
    console.log(`Error: ${data.errorMessage}`);
    console.log(`=============================================================\n`);

    const transporter = await getTransporter();
    if (transporter) {
      try {
        const info = await transporter.sendMail({
          from: `"Steady Rabbit Monitor" <${process.env.SMTP_FROM || 'alerts@steadyrabbit.in'}>`,
          to: ALERT_EMAIL,
          subject,
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px;">
              <h2 style="color: #d97706;">⚠️ SR TRACK Encountered a Crash</h2>
              <p>Employee: <strong>${data.employeeName}</strong> (${data.employeeEmail})</p>
              <p>Time: ${timeFormatted}</p>
              <p>Error: <code>${data.errorMessage}</code></p>
              ${data.errorStack ? `<pre style="background: #f1f5f9; padding: 10px; font-size: 12px;">${data.errorStack}</pre>` : ''}
            </div>
          `,
        });
        console.log(`✅ [EmailService] Crash alert delivered successfully to ${ALERT_EMAIL} (ID: ${info.messageId})`);
        const previewUrl = nodemailer.getTestMessageUrl(info);
        if (previewUrl) {
          console.log(`🔗 [EmailService] Live HTML Preview Link: ${previewUrl}`);
        }
      } catch (err: any) {
        console.error(`❌ [EmailService] Failed to send crash email:`, err.message);
      }
    }
  }

  /**
   * Send a 6-digit verification OTP email for self-signup or password reset
   */
  static async sendOtpEmail(data: {
    toEmail: string;
    recipientName?: string;
    otp: string;
    purpose: 'SIGNUP' | 'PASSWORD_RESET';
  }) {
    const isSignup = data.purpose === 'SIGNUP';
    const subject = isSignup
      ? `${data.otp} is your SR TRACK verification code`
      : `${data.otp} is your SR TRACK password reset code`;

    const title = isSignup ? 'Verify your email for SR TRACK' : 'Reset your SR TRACK password';
    const lead = isSignup
      ? 'Use this 6-digit code to finish creating your Steady Rabbit SR TRACK account:'
      : 'Use this 6-digit verification code to reset your SR TRACK password:';

    const greeting = data.recipientName ? `Hi ${data.recipientName},` : 'Hello,';
    const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'alerts@steadyrabbit.in';

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background-color: #10b981; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 20px;">${title}</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.92;">Steady Rabbit • SR TRACK</p>
        </div>
        <div style="padding: 24px; background-color: #ffffff;">
          <p style="font-size: 15px; color: #1e293b; margin-top: 0;">${greeting}</p>
          <p style="font-size: 14px; color: #475569; line-height: 1.5;">${lead}</p>
          <div style="margin: 24px 0; text-align: center;">
            <span style="display: inline-block; font-family: monospace; font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #0f172a; background-color: #f1f5f9; padding: 14px 24px; border-radius: 10px; border: 1px dashed #cbd5e1;">
              ${data.otp}
            </span>
          </div>
          <p style="font-size: 13px; color: #64748b; margin-bottom: 0;">
            This code expires in <strong>10 minutes</strong>. If you didn't request this, you can safely ignore this email.
          </p>
        </div>
        <div style="background-color: #f8fafc; padding: 12px 24px; text-align: center; font-size: 12px; color: #94a3b8;">
          SR TRACK • Steady Rabbit Workforce Analytics
        </div>
      </div>
    `;

    const transporter = await getTransporter();
    const info = await transporter.sendMail({
      from: `"SR TRACK • Steady Rabbit" <${fromAddress}>`,
      to: data.toEmail,
      subject,
      html,
    });
    console.log(`✅ [EmailService] ${data.purpose} OTP sent to ${data.toEmail} (ID: ${info.messageId})`);
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log(`🔗 [EmailService] OTP Preview URL: ${previewUrl}`);
    }
  }

  /**
   * Notify admin when an external-domain self-signup is awaiting approval
   */
  static async sendPendingApprovalAlert(data: {
    employeeName: string;
    employeeEmail: string;
    requestedAt: Date;
  }) {
    const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'alerts@steadyrabbit.in';
    const timeFormatted = data.requestedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const appUrl = process.env.CLIENT_URL || 'https://steadyrabbit.duckdns.org';

    try {
      const transporter = await getTransporter();
      await transporter.sendMail({
        from: `"SR TRACK • Steady Rabbit" <${fromAddress}>`,
        to: ALERT_EMAIL,
        subject: `🕒 Approval Needed: New SR TRACK Signup (${data.employeeName})`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
            <div style="background-color: #f59e0b; color: #ffffff; padding: 18px 24px;">
              <h2 style="margin: 0; font-size: 18px;">🕒 New Signup Pending Approval</h2>
            </div>
            <div style="padding: 24px; background-color: #ffffff;">
              <p style="font-size: 14px; color: #334155;">
                <strong>${data.employeeName}</strong> (<code>${data.employeeEmail}</code>) verified their email via OTP on ${timeFormatted} IST.
              </p>
              <p style="font-size: 14px; color: #475569;">
                Because this email is outside the auto-approved company domains, open <strong>Employees Management</strong> to approve or reject their access:
              </p>
              <p style="margin: 20px 0;">
                <a href="${appUrl}/employees" style="display: inline-block; background-color: #10b981; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 20px; border-radius: 8px;">
                  Review Pending Signups
                </a>
              </p>
            </div>
          </div>
        `,
      });
    } catch (err: any) {
      console.error('❌ [EmailService] Failed to send pending approval alert:', err.message);
    }
  }

  /**
   * Notify user once an admin approves their pending self-signup account
   */
  static async sendAccountApprovedEmail(data: { toEmail: string; employeeName: string }) {
    const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'alerts@steadyrabbit.in';
    const appUrl = process.env.CLIENT_URL || 'https://steadyrabbit.duckdns.org';

    try {
      const transporter = await getTransporter();
      await transporter.sendMail({
        from: `"SR TRACK • Steady Rabbit" <${fromAddress}>`,
        to: data.toEmail,
        subject: '✅ Your SR TRACK account has been approved',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
            <div style="background-color: #10b981; color: #ffffff; padding: 18px 24px;">
              <h2 style="margin: 0; font-size: 18px;">Welcome to SR TRACK!</h2>
            </div>
            <div style="padding: 24px; background-color: #ffffff;">
              <p style="font-size: 14px; color: #334155;">Hi ${data.employeeName},</p>
              <p style="font-size: 14px; color: #475569;">
                Your Steady Rabbit SR TRACK account has been approved by the administrator. You can now sign in with your registered email and password.
              </p>
              <p style="margin: 20px 0;">
                <a href="${appUrl}/login" style="display: inline-block; background-color: #10b981; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 20px; border-radius: 8px;">
                  Sign In to SR TRACK
                </a>
              </p>
            </div>
          </div>
        `,
      });
    } catch (err: any) {
      console.error('❌ [EmailService] Failed to send approval email:', err.message);
    }
  }

  /**
   * Send the Weekly Attendance & Productivity PDF Report (Reports section PDF) to configured recipients
   */
  static async sendWeeklyReportPdfEmail(data: {
    toEmail: string | string[];
    startDate: Date;
    endDate: Date;
    pdfBuffer: Buffer;
    filename: string;
    totalEmployees: number;
    totalHoursFormatted: string;
    totalProductiveFormatted: string;
    avgEfficiencyPct: number;
    isSample?: boolean;
  }) {
    const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'alerts@steadyrabbit.in';
    const fmt = (d: Date) =>
      d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    const periodLabel = `${fmt(data.startDate)} – ${fmt(data.endDate)}`;
    const subject = data.isSample
      ? `[Sample] SR TRACK Weekly Attendance & Productivity Report (${periodLabel})`
      : `SR TRACK Weekly Attendance & Productivity Report (${periodLabel})`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background-color: #10b981; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 20px;">SR TRACK Weekly Team Report</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.92;">Period: ${periodLabel} (IST)${data.isSample ? ' • Sample Test' : ''}</p>
        </div>
        <div style="padding: 24px; background-color: #ffffff;">
          <p style="font-size: 14px; color: #334155; margin-top: 0;">Hello,</p>
          <p style="font-size: 14px; color: #475569; line-height: 1.5;">
            Please find attached the weekly collective Attendance &amp; Productivity PDF report from <strong>SR TRACK Reports</strong> covering <strong>${periodLabel}</strong>.
          </p>
          <table style="width: 100%; border-collapse: collapse; margin: 18px 0; font-size: 14px;">
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Employees Included:</td>
              <td style="padding: 10px 0; color: #0f172a;">${data.totalEmployees}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Total Hours at Work:</td>
              <td style="padding: 10px 0; color: #0f172a; font-weight: bold;">${data.totalHoursFormatted}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Total Productive Time:</td>
              <td style="padding: 10px 0; color: #10b981; font-weight: bold;">${data.totalProductiveFormatted}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Average Efficiency:</td>
              <td style="padding: 10px 0; color: #0f172a;">${data.avgEfficiencyPct.toFixed(2)}%</td>
            </tr>
          </table>
          <p style="font-size: 13px; color: #64748b; margin-bottom: 0;">
            Attached PDF: <code>${data.filename}</code>
          </p>
        </div>
        <div style="background-color: #f8fafc; padding: 12px 24px; text-align: center; font-size: 12px; color: #94a3b8;">
          SR TRACK • Steady Rabbit Automated Weekly Reporting
        </div>
      </div>
    `;

    const transporter = await getTransporter();
    const info = await transporter.sendMail({
      from: `"SR TRACK Reports • Steady Rabbit" <${fromAddress}>`,
      to: data.toEmail,
      subject,
      html,
      attachments: [
        {
          filename: data.filename,
          content: data.pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    console.log(`✅ [EmailService] Weekly report PDF sent to ${Array.isArray(data.toEmail) ? data.toEmail.join(', ') : data.toEmail} (ID: ${info.messageId})`);
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log(`🔗 [EmailService] Weekly Report Preview URL: ${previewUrl}`);
    }
    return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected, previewUrl: previewUrl || null };
  }
}
