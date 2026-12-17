module.exports = {
  transform: {},
  testEnvironment: 'node',
  // Jalankan berkas uji bergantian agar penggunaan sumber daya tetap ringan.
  // Uji database hanya aktif melalui npm run test:db.
  maxWorkers: 1,
  testTimeout: 30000,
  setupFilesAfterEnv: ['<rootDir>/pengembangan/uji/jest-setelah.mjs'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/'],
  moduleNameMapper: {
    '^@klira/shared$': '<rootDir>/backend/aturan/src/index.js',
    '^@klira/db$': '<rootDir>/database/src/index.js',
  },
  modulePathIgnorePatterns: ['/dist/'],
};
