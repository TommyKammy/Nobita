import { defineConfig } from '@playwright/test';
import config from './playwright.config';

export default defineConfig(config, {
  projects: (['firefox', 'webkit'] as const).map(name => ({
    name,
    use: { browserName: name },
  })),
  testMatch: ['editor.spec.ts', 'p1.spec.ts', 'db-view-keyboard.spec.ts'],
  grep: /mounts the public|types text and emits|deletes across block|exits through either end|native word delete|menu exposes|future document version|header resizes|Tab skips covered|final 2|DB tabs keep keyboard focus/,
});
