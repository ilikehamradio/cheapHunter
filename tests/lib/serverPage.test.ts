// The browser (web build) way of opening Server settings: a form POST to a new tab, the code in its body only.
import { openServerPage } from '../../src/lib/platform/serverPage';

test('the code goes in a hidden form field, never in the address', async () => {
  const sent: { action: string; method: string; target: string; fields: Record<string, string> }[] = [];
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    const fields: Record<string, string> = {};
    this.querySelectorAll('input').forEach((i) => (fields[i.name] = i.value));
    sent.push({ action: this.action, method: this.method.toLowerCase(), target: this.target, fields });
  });
  const closed = await openServerPage('https://forecast.example.com/app-signin', 'the-one-time-code', 'Server settings');
  expect(closed).toBe(false);
  expect(sent).toEqual([{ action: 'https://forecast.example.com/app-signin', method: 'post', target: '_blank', fields: { code: 'the-one-time-code' } }]);
  expect(sent[0].action).not.toContain('the-one-time-code');
  expect(document.querySelectorAll('form')).toHaveLength(0);     // removed again
  submit.mockRestore();
});
