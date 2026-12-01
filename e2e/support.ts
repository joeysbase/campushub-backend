import { createHash } from 'node:crypto';
import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

/**
 * Helpers for e2e/reservation.spec.ts. Setup and cleanup go through the public API (the same
 * /api/v1 the UI uses, via the Vite proxy); everything a scenario *verifies* goes through the UI.
 */

export interface TimeSlot {
  /** Value for a datetime-local input, e.g. "2026-11-24T14:00". */
  input: string;
  /** The same instant as an ISO string (the browser runs in UTC; see playwright.config.ts). */
  iso: string;
}

const tomorrowDate = (): string => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

/** "10:00 AM" tomorrow (UTC). */
export const tomorrowAt = (time12h: string): TimeSlot => {
  const match = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(time12h);
  if (!match) throw new Error(`Expected a time like "10:00 AM", got "${time12h}"`);
  const [, hh, mm, meridiem] = match;
  const hour = (Number(hh) % 12) + (meridiem === 'PM' ? 12 : 0);
  const input = `${tomorrowDate()}T${String(hour).padStart(2, '0')}:${mm}`;
  return { input, iso: `${input}:00.000Z` };
};

/**
 * A student ID unique to this test and browser, so scenarios never see each other's bookings.
 * Short (the API caps user IDs at 64 characters) and collision-proof: a hash of the full title.
 */
export const studentIdFor = (testInfo: TestInfo, suffix = 'student'): string => {
  const slug = testInfo.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 16);
  const hash = createHash('sha256').update(testInfo.title).digest('hex').slice(0, 8);
  return `e2e-${testInfo.project.name}-${slug}-${hash}-${suffix}`;
};

/** `Authorization` header for `userId`, via the API's development login. */
const authFor = async (
  request: APIRequestContext,
  userId: string,
): Promise<{ Authorization: string }> => {
  const response = await request.post('/api/v1/auth/dev-token', { data: { userId } });
  expect(response.status(), await response.text()).toBe(201);
  const { token } = (await response.json()) as { token: string };
  return { Authorization: `Bearer ${token}` };
};

export const resourceIdByName = async (
  request: APIRequestContext,
  name: string,
): Promise<string> => {
  const response = await request.get('/api/v1/resources');
  expect(response.ok()).toBe(true);
  const resources = (await response.json()) as { id: string; name: string }[];
  const resource = resources.find((r) => r.name === name);
  if (!resource) throw new Error(`No seeded resource named "${name}"`);
  return resource.id;
};

export const reserveViaApi = async (
  request: APIRequestContext,
  booking: { resourceName: string; userId: string; start: TimeSlot; end: TimeSlot },
): Promise<void> => {
  const response = await request.post('/api/v1/reservations', {
    headers: await authFor(request, booking.userId),
    data: {
      resourceId: await resourceIdByName(request, booking.resourceName),
      userId: booking.userId,
      startTime: booking.start.iso,
      endTime: booking.end.iso,
    },
  });
  expect(response.status(), await response.text()).toBe(201);
};

export const activeReservationsOf = async (
  request: APIRequestContext,
  userId: string,
): Promise<{ id: string; startTime: string; endTime: string }[]> => {
  const response = await request.get(`/api/v1/reservations/user/${encodeURIComponent(userId)}`, {
    headers: await authFor(request, userId),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string; startTime: string; endTime: string }[];
};

/** Cancels every active booking of these students, freeing their slots for the next browser. */
export const cancelAllBookings = async (
  request: APIRequestContext,
  userIds: string[],
): Promise<void> => {
  for (const userId of userIds) {
    const headers = await authFor(request, userId);
    for (const { id } of await activeReservationsOf(request, userId)) {
      await request.patch(`/api/v1/reservations/${id}/cancel`, { headers });
    }
  }
};

/** Opens the home page and switches the header's "Student ID" to `userId`. */
export const openAsStudent = async (page: Page, userId: string): Promise<void> => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'CampusHub', level: 1 })).toBeVisible();
  await page.getByLabel('Student ID').fill(userId);
  await page.getByRole('button', { name: 'Switch' }).click();
  await expect(page.getByRole('button', { name: 'Switch' })).toBeDisabled();
  // Switching signs in; "My Bookings" appears once the session is ready.
  await expect(page.getByRole('region', { name: 'My Bookings' })).toBeVisible();
};

/** Counts POST /api/v1/reservations requests the page sends from now on. */
export const countReservationPosts = (page: Page): (() => number) => {
  let count = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/reservations') count++;
  });
  return () => count;
};
