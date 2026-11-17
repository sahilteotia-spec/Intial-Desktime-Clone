const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function clearData() {
  console.log('🧹 Preparing to clear all tracked logs in the database...');
  try {
    const logsDeleted = await prisma.activityLog.deleteMany({});
    const screenshotsDeleted = await prisma.screenshot.deleteMany({});
    const entriesDeleted = await prisma.timeEntry.deleteMany({});
    const attendanceDeleted = await prisma.attendance.deleteMany({});

    console.log('\n✅ Database log clearing complete!');
    console.log(`- Deleted ${logsDeleted.count} Activity Logs`);
    console.log(`- Deleted ${screenshotsDeleted.count} Screenshots`);
    console.log(`- Deleted ${entriesDeleted.count} Time Entries`);
    console.log(`- Deleted ${attendanceDeleted.count} Attendance records`);
  } catch (err) {
    console.error('❌ Failed to clear database logs:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}

clearData();
