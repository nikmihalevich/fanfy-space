import type { Page } from '@playwright/test';

// Только статусы и статические состояния UI: без cookie, заголовков и payload.
export function trackCreationDiagnostics(page: Page) {
  const requests: string[] = [];
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/fanfy/api/'))
      requests.push(
        `${response.request().method()} ${path} ${response.status()}`,
      );
  });
  page.on('requestfailed', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/fanfy/api/'))
      requests.push(`${request.method()} ${path} failed`);
  });
  return async () => ({
    path: new URL(page.url()).pathname,
    requests: requests.slice(-30),
    headings: await page.getByRole('heading').allTextContents(),
    statuses: await page.getByRole('status').allTextContents(),
    alerts: await page.getByRole('alert').allTextContents(),
    forms: await page.getByRole('form').count(),
  });
}
