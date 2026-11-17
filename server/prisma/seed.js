"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const bcrypt = require("bcrypt");
const prisma = new client_1.PrismaClient();
async function main() {
    console.log('Clearing old time entries, attendance, and logs to avoid seed overlaps...');
    await prisma.activityLog.deleteMany({});
    await prisma.screenshot.deleteMany({});
    await prisma.timeEntry.deleteMany({});
    await prisma.attendance.deleteMany({});
    await prisma.auditLog.deleteMany({});
    console.log('Seeding core DeskTime Clone roles and defaults...');
    // 1. Upsert Roles
    const adminRole = await prisma.role.upsert({
        where: { name: 'ADMIN' },
        update: {},
        create: {
            name: 'ADMIN',
            description: 'System Administrator with full access rights',
        },
    });
    const employeeRole = await prisma.role.upsert({
        where: { name: 'EMPLOYEE' },
        update: {},
        create: {
            name: 'EMPLOYEE',
            description: 'Regular Employee with time tracking access',
        },
    });
    // 2. Hash Passwords
    const adminPasswordHash = await bcrypt.hash('Admin@123', 10);
    const employeePasswordHash = await bcrypt.hash('Employee@123', 10);
    // 3. Upsert Users
    const adminUser = await prisma.user.upsert({
        where: { email: 'admin@desktimeclone.com' },
        update: {},
        create: {
            email: 'admin@desktimeclone.com',
            passwordHash: adminPasswordHash,
            firstName: 'System',
            lastName: 'Administrator',
            roleId: adminRole.id,
            isActive: true,
        },
    });
    const employeeUser = await prisma.user.upsert({
        where: { email: 'employee@desktimeclone.com' },
        update: {},
        create: {
            email: 'employee@desktimeclone.com',
            passwordHash: employeePasswordHash,
            firstName: 'Jane',
            lastName: 'Employee',
            roleId: employeeRole.id,
            isActive: true,
        },
    });
    // 4. Create default Team
    const engineeringTeam = await prisma.team.upsert({
        where: { name: 'Engineering' },
        update: {
            managerId: adminUser.id,
        },
        create: {
            name: 'Engineering',
            description: 'Software Engineering Department',
            managerId: adminUser.id,
        },
    });
    // Link employee to Engineering team
    await prisma.user.update({
        where: { id: employeeUser.id },
        data: { teamId: engineeringTeam.id },
    });
    // 5. Create Default Settings
    await prisma.settings.upsert({
        where: { id: 'global' },
        update: {},
        create: {
            id: 'global',
            companyName: 'DeskTime Clone Inc.',
            workStartHour: '09:00',
            workEndHour: '18:00',
            trackingInterval: 10,
            idleThreshold: 300,
            allowScreenshots: true,
            screenshotInterval: 600,
            screenshotBlur: true,
            trackApps: true,
        },
    });
    // 6. Create Projects and Tasks
    const internalProject = await prisma.project.upsert({
        where: { name: 'Internal' },
        update: {},
        create: {
            name: 'Internal',
            description: 'Default project for general activities',
            status: 'ACTIVE',
        },
    });
    const clientProject = await prisma.project.upsert({
        where: { name: 'Client Portal Development' },
        update: {},
        create: {
            name: 'Client Portal Development',
            description: 'SaaS Client Portal web dashboard',
            status: 'ACTIVE',
        },
    });
    const codingTask = await prisma.task.upsert({
        where: { name_projectId: { name: 'Coding', projectId: clientProject.id } },
        update: {},
        create: { name: 'Coding', projectId: clientProject.id, status: 'OPEN' },
    });
    const designTask = await prisma.task.upsert({
        where: { name_projectId: { name: 'UI Design', projectId: clientProject.id } },
        update: {},
        create: { name: 'UI Design', projectId: clientProject.id, status: 'OPEN' },
    });
    const meetingsTask = await prisma.task.upsert({
        where: { name_projectId: { name: 'Meetings', projectId: internalProject.id } },
        update: {},
        create: { name: 'Meetings', projectId: internalProject.id, status: 'OPEN' },
    });
    const generalTask = await prisma.task.upsert({
        where: { name_projectId: { name: 'General Work', projectId: internalProject.id } },
        update: {},
        create: { name: 'General Work', projectId: internalProject.id, status: 'OPEN' },
    });
    const breakTask = await prisma.task.upsert({
        where: { name_projectId: { name: 'Breaks', projectId: internalProject.id } },
        update: {},
        create: { name: 'Breaks', projectId: internalProject.id, status: 'OPEN' },
    });
    console.log('Seeding mock tracking data for the past 5 days...');
    // Helper to build dates
    const getPastDate = (daysAgo, hours, minutes) => {
        const d = new Date();
        d.setDate(d.getDate() - daysAgo);
        d.setHours(hours, minutes, 0, 0);
        return d;
    };
    // Seed data for the past 5 days
    for (let i = 5; i >= 0; i--) {
        const clockInTime = getPastDate(i, 8, 52); // Clocked in at 8:52 AM
        const clockOutTime = getPastDate(i, 18, 5); // Clocked out at 6:05 PM
        const attendanceDate = new Date(clockInTime);
        attendanceDate.setHours(0, 0, 0, 0);
        // Skip weekends
        if (attendanceDate.getDay() === 0 || attendanceDate.getDay() === 6) {
            continue;
        }
        // 1. Create Attendance record
        await prisma.attendance.create({
            data: {
                userId: employeeUser.id,
                date: attendanceDate,
                clockIn: clockInTime,
                clockOut: clockOutTime,
                status: 'PRESENT',
            },
        });
        // 2. Create time entries (intervals of work/breaks)
        const dayEntries = [
            {
                projectId: clientProject.id,
                taskId: codingTask.id,
                startTime: getPastDate(i, 9, 0),
                endTime: getPastDate(i, 11, 0),
                isIdle: false,
                activityLevel: 85,
                desc: 'Writing code for the core layouts and router configs',
                apps: [
                    { name: 'VS Code', title: 'index.tsx - client-portal', duration: 4200, category: 'PRODUCTIVE' },
                    { name: 'Chrome', title: 'React 19 Hooks docs', duration: 1800, category: 'PRODUCTIVE' },
                    { name: 'Slack', title: '#dev-chat - Standup updates', duration: 1200, category: 'NEUTRAL' },
                ],
            },
            {
                projectId: internalProject.id,
                taskId: breakTask.id,
                startTime: getPastDate(i, 11, 0),
                endTime: getPastDate(i, 11, 15),
                isIdle: true,
                activityLevel: 10,
                desc: 'Coffee break',
                apps: [],
            },
            {
                projectId: clientProject.id,
                taskId: designTask.id,
                startTime: getPastDate(i, 11, 15),
                endTime: getPastDate(i, 13, 0),
                isIdle: false,
                activityLevel: 75,
                desc: 'Prototyping responsive cards in Figma',
                apps: [
                    { name: 'Figma', title: 'DeskTime SaaS Dashboard Figma Design', duration: 4500, category: 'PRODUCTIVE' },
                    { name: 'Chrome', title: 'Dribbble - Modern SaaS UI concepts', duration: 1800, category: 'NEUTRAL' },
                ],
            },
            {
                projectId: internalProject.id,
                taskId: breakTask.id,
                startTime: getPastDate(i, 13, 0),
                endTime: getPastDate(i, 14, 0),
                isIdle: true,
                activityLevel: 5,
                desc: 'Lunch break',
                apps: [],
            },
            {
                projectId: clientProject.id,
                taskId: codingTask.id,
                startTime: getPastDate(i, 14, 0),
                endTime: getPastDate(i, 16, 30),
                isIdle: false,
                activityLevel: 80,
                desc: 'Prisma DB schemas and migrations testing',
                apps: [
                    { name: 'VS Code', title: 'schema.prisma - database model designs', duration: 5400, category: 'PRODUCTIVE' },
                    { name: 'Chrome', title: 'Prisma Client API Docs', duration: 1800, category: 'PRODUCTIVE' },
                    { name: 'YouTube', title: 'Developer Lo-Fi Coding Mix', duration: 1800, category: 'UNPRODUCTIVE' },
                ],
            },
            {
                projectId: internalProject.id,
                taskId: meetingsTask.id,
                startTime: getPastDate(i, 16, 30),
                endTime: getPastDate(i, 17, 15),
                isIdle: false,
                activityLevel: 60,
                desc: 'Weekly Sprint planning sync',
                apps: [
                    { name: 'Chrome', title: 'Google Meet session', duration: 2700, category: 'PRODUCTIVE' },
                ],
            },
            {
                projectId: internalProject.id,
                taskId: generalTask.id,
                startTime: getPastDate(i, 17, 15),
                endTime: getPastDate(i, 18, 0),
                isIdle: false,
                activityLevel: 70,
                desc: 'Organizing email and task items',
                apps: [
                    { name: 'Chrome', title: 'Gmail Inbox', duration: 1800, category: 'NEUTRAL' },
                    { name: 'Slack', title: '#announcements', duration: 900, category: 'NEUTRAL' },
                ],
            },
        ];
        for (const e of dayEntries) {
            // Create Time Entry
            const entry = await prisma.timeEntry.create({
                data: {
                    userId: employeeUser.id,
                    projectId: e.projectId,
                    taskId: e.taskId,
                    startTime: e.startTime,
                    endTime: e.endTime,
                    description: e.desc,
                    activityLevel: e.activityLevel,
                    isIdle: e.isIdle,
                    isManual: false,
                },
            });
            // Create associated Activity Logs
            if (e.apps.length > 0) {
                await prisma.activityLog.createMany({
                    data: e.apps.map((a) => ({
                        userId: employeeUser.id,
                        timeEntryId: entry.id,
                        appName: a.name,
                        windowTitle: a.title,
                        duration: a.duration,
                        category: a.category,
                        timestamp: e.startTime,
                    })),
                });
            }
            // Create a mock screenshot for productive work blocks
            if (!e.isIdle && e.projectId === clientProject.id) {
                await prisma.screenshot.create({
                    data: {
                        userId: employeeUser.id,
                        timeEntryId: entry.id,
                        imageUrl: `/uploads/screenshots/mock-figma-workspace.png`,
                        isBlurred: true,
                        timestamp: e.startTime,
                    },
                });
            }
        }
    }
    // Audit logs for Admin dashboard list
    await prisma.auditLog.createMany({
        data: [
            { userId: adminUser.id, action: 'CREATE_USER', details: 'Created employee account Jane Employee (employee@desktimeclone.com)' },
            { userId: adminUser.id, action: 'UPDATE_SETTINGS', details: 'Adjusted global idleTimeThreshold to 300 seconds' },
            { userId: adminUser.id, action: 'CREATE_PROJECT', details: 'Added new project Client Portal Development' },
        ],
    });
    console.log('Projects and Tasks seeded.');
    console.log('Seeding finished successfully. DB is now populated with beautiful historical timeline charts!');
}
main()
    .catch((e) => {
    console.error(e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
