let prismaInstance = null;

function getPrisma() {
  if (prismaInstance) return prismaInstance;
  const { PrismaClient } = require('@prisma/client');
  prismaInstance = new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']
  });
  return prismaInstance;
}

function setPrismaForTesting(mockClient) {
  prismaInstance = mockClient;
}

module.exports = { getPrisma, setPrismaForTesting };
