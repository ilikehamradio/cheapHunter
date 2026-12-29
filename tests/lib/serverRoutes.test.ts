// The server pages' plain addresses.
import { routes } from '../../src/server/router';

describe('server page addresses', () => {
  it('opens Settings at /settings', () => {
    expect(routes.find((r) => r.path === '/settings')?.redirect).toBe('/account');
  });
  it('has no "new", "next" or "old" in any address', () => {
    for (const r of routes) expect(r.path).not.toMatch(/\/(new|next|old)\b/);
  });
});
