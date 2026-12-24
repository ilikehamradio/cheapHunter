/** confirmDialog(…, destructive) tags its button alert-danger: the theme must colour it, or Delete looks like Cancel. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, '../../src/theme/app.css'), 'utf8');
const dialogs = readFileSync(resolve(__dirname, '../../src/composables/dialogs.ts'), 'utf8');

test('the class the dialogs use for destructive buttons is styled red in the theme', () => {
  expect(dialogs).toContain("cssClass: destructive ? 'alert-danger'");
  expect(css).toMatch(/ion-alert \.alert-button\.alert-danger[^{]*\{[^}]*color: var\(--ch-danger\)/);
  expect(css).toMatch(/\.action-sheet-destructive[^{]*\{[^}]*color: var\(--ch-danger\)/);
});

test('toast buttons are a light colour that reads on the dark toast', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/theme/app.css', 'utf8');
  expect(css).toMatch(/ion-toast \{\s*--button-color: #a5d6a7;/);
});
