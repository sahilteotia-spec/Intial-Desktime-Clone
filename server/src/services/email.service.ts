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
    const subject = `🚨 ALERT: DeskTime Agent Terminated - ${data.employeeName}`;
    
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
              <td style="padding: 10px 0; color: #0f172a;">${data.lastApp || 'Unknown'} ${data.lastWindowTitle ? `— "${data.lastWindowTitle}"` : ''}</td>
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
          DeskTime Clone • Steady Rabbit Automated Security Monitor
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
    const subject = `⚠️ CRASH ALERT: DeskTime Agent Error - ${data.employeeName}`;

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
              <h2 style="color: #d97706;">⚠️ DeskTime Agent Encountered a Crash</h2>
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
}
