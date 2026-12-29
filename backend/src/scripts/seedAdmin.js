// Secure CLI admin provisioning script — reads credentials ONLY from environment variables (never hardcoded!)
// Usage:
//   ADMIN_BOOTSTRAP_USERNAME=admin ADMIN_BOOTSTRAP_PASSWORD=your_temp_pass npm run seed:admin
// Add --reset to rotate an existing admin password and force password change on next login.
require('../config/env');
const { getPrisma } = require('../db/prisma');
const { hashPassword } = require('../utils/crypto');

async function main() {
  const username = String(process.env.ADMIN_BOOTSTRAP_USERNAME || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_BOOTSTRAP_PASSWORD || '');
  const forceReset = process.argv.includes('--reset');

  if (!username || username.length < 3) {
    console.error('ERROR: Set ADMIN_BOOTSTRAP_USERNAME (min 3 chars) in your environment or .env before running seed:admin.');
    process.exit(1);
  }
  if (!password || password.length < 8) {
    console.error('ERROR: Set ADMIN_BOOTSTRAP_PASSWORD (min 8 chars) in your environment or .env before running seed:admin.');
    process.exit(1);
  }

  const prisma = getPrisma();
  const existing = await prisma.adminAccount.findUnique({ where: { username } });
  const passwordHash = hashPassword(password);

  if (existing) {
    if (!forceReset) {
      console.log(`Admin account "${username}" already exists. Pass --reset to rotate password and require password change.`);
      await prisma.$disconnect();
      return;
    }
    await prisma.adminAccount.update({
      where: { id: existing.id },
      data: { passwordHash, mustChangePassword: true, isActive: true }
    });
    await prisma.adminSession.deleteMany({ where: { adminId: existing.id } });
    console.log(`Admin account "${username}" password rotated. Password change required on next login.`);
  } else {
    await prisma.adminAccount.create({
      data: { username, passwordHash, mustChangePassword: true, isActive: true }
    });
    console.log(`Admin account "${username}" created securely (scrypt hash stored). Password change required on first login.`);
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('Admin provisioning error:', err.message);
  process.exit(1);
});
