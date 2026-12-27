// Copying text where the browser has no clipboard (a server's pages on plain http at home): the browser's own copy
// command does it, and "copied" is never claimed when nothing was.
const clip = vi.hoisted(() => ({ write: vi.fn() }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: clip }));

import { copyText } from '../../src/lib/platform/share';

let copied: string[];
const command = (ok: boolean) =>
  ((document as any).execCommand = vi.fn(() => {
    if (ok) copied.push((document.activeElement as HTMLTextAreaElement).value);
    return ok;
  }));
beforeEach(() => {
  copied = [];
  clip.write.mockReset();
});
afterEach(() => void delete (document as any).execCommand);

test('the clipboard works: nothing else is tried', async () => {
  clip.write.mockResolvedValue(undefined);
  const c = command(true);
  await copyText('made-up key');
  expect(clip.write).toHaveBeenCalledWith({ string: 'made-up key' });
  expect(c).not.toHaveBeenCalled();
});

test('no clipboard on plain http: the copy command does it, and the hidden box is gone again', async () => {
  clip.write.mockRejectedValue(new Error('Clipboard API not available in this browser'));
  command(true);
  await copyText('made-up key');
  expect(copied).toEqual(['made-up key']);
  expect(document.querySelector('textarea')).toBeNull();
});

test('neither works: it throws, so the page shows the text instead of saying "Copied"', async () => {
  clip.write.mockRejectedValue(new Error('Clipboard API not available in this browser'));
  command(false);
  await expect(copyText('made-up key')).rejects.toThrow(/not available/);
  delete (document as any).execCommand;
  await expect(copyText('made-up key')).rejects.toThrow(/not available/);
});
