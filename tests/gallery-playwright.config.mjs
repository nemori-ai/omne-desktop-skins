export default {
  testDir: '.',
  testMatch: 'desktop-gallery.spec.ts',
  timeout: 180_000,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: '../.cache/gallery-e2e-report.json' }]],
  outputDir: '../.cache/gallery-e2e-results',
  use: { trace: 'retain-on-failure' },
}
