import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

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

  console.log('Roles seeded.');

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

  console.log('Users seeded.');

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

  console.log('Team seeded and employee linked.');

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

  console.log('Global settings seeded.');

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

  const tasksList = [
    { name: 'Coding', projectId: clientProject.id },
    { name: 'UI Design', projectId: clientProject.id },
    { name: 'Meetings', projectId: internalProject.id },
    { name: 'General Work', projectId: internalProject.id },
    { name: 'Breaks', projectId: internalProject.id },
  ];

  for (const task of tasksList) {
    await prisma.task.upsert({
      where: {
        name_projectId: {
          name: task.name,
          projectId: task.projectId,
        },
      },
      update: {},
      create: {
        name: task.name,
        projectId: task.projectId,
        status: 'OPEN',
      },
    });
  }

  console.log('Projects and Tasks seeded.');
  console.log('Seeding finished successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
