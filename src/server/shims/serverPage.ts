/**
 * The server shell's stand-in for lib/platform/serverPage. The shell is the server's own page: there is no in-app
 * server screen to open or clear, and no one-time code is ever made (openServerSettings goes straight to the
 * server's Settings, see lib/forecastServer useHostSession).
 */
export async function openServerPage(_url: string, _code: string, _title: string): Promise<boolean> {
  return false;
}

export async function clearServerPage(_url: string): Promise<void> {}
