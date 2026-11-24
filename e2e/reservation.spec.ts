import { expect, test, type Page } from '@playwright/test';
import {
  activeReservationsOf,
  cancelAllBookings,
  countReservationPosts,
  openAsStudent,
  reserveViaApi,
  studentIdFor,
  tomorrowAt,
  type TimeSlot,
} from './support';

/*
 * Executable acceptance criteria for e2e/scenarios/reservation.feature. Each test is one
 * scenario (same name) and each test.step is one Gherkin step (same text). Locators are
 * user-facing only: getByRole / getByLabel / getByText, never CSS or XPath.
 */

const TYPE_FILTER_LABELS = { ROOM: 'Rooms', EQUIPMENT: 'Equipment', LAB: 'Labs' } as const;

/** Every student a test books as; their bookings are cancelled afterwards to free the slots. */
let students: string[] = [];

test.beforeEach(() => {
  students = [];
});

test.afterEach(async ({ request }) => {
  await cancelAllBookings(request, students);
});

const bookings = (page: Page) => page.getByRole('region', { name: 'My Bookings' });
const bookingForm = (page: Page, resourceName: string) =>
  page.getByRole('region', { name: `Book ${resourceName}` });

const filterByType = async (page: Page, type: keyof typeof TYPE_FILTER_LABELS): Promise<void> => {
  const filter = page
    .getByRole('group', { name: 'Filter by resource type' })
    .getByRole('button', { name: TYPE_FILTER_LABELS[type] });
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
};

const selectResource = async (page: Page, resourceName: string): Promise<void> => {
  await page.getByRole('button', { name: `Book ${resourceName}` }).click();
  await expect(page.getByRole('heading', { name: `Book ${resourceName}` })).toBeVisible();
};

const submitReservation = async (page: Page, start: string, end: string): Promise<void> => {
  await page.getByLabel('Start time').fill(start);
  await page.getByLabel('End time').fill(end);
  await page.getByRole('button', { name: 'Request booking' }).click();
};

const reserveThroughUi = async (
  page: Page,
  resourceName: string,
  start: TimeSlot,
  end: TimeSlot,
): Promise<void> => {
  await selectResource(page, resourceName);
  await submitReservation(page, start.input, end.input);
};

test.describe('Feature: Campus Resource Reservation Engine', () => {
  test('Student successfully reserves an available study room', async ({ page }, testInfo) => {
    const student = studentIdFor(testInfo);
    students.push(student);

    await test.step('Given a student is on the CampusHub home page', async () => {
      await openAsStudent(page, student);
      await expect(bookings(page).getByText('You have no active bookings.')).toBeVisible();
    });

    await test.step('When they filter resources by type "ROOM"', async () => {
      await filterByType(page, 'ROOM');
      await expect(page.getByRole('heading', { name: '3D Printer A' })).toBeHidden();
    });

    await test.step('And they select "Study Room 302"', async () => {
      await selectResource(page, 'Study Room 302');
    });

    await test.step('And they submit a reservation for tomorrow from "10:00 AM" to "11:00 AM"', async () => {
      await submitReservation(page, tomorrowAt('10:00 AM').input, tomorrowAt('11:00 AM').input);
    });

    await test.step('Then they should see a "Booked" success message for tomorrow at "10:00 AM" with status "PENDING"', async () => {
      const success = bookingForm(page, 'Study Room 302').getByRole('status');
      await expect(success).toContainText(/Booked .*10:00\sAM\s–\s11:00\sAM/);
      await expect(success).toContainText('Status: PENDING');
    });

    await test.step('And the reservation should appear in their "My Bookings" list', async () => {
      const row = bookings(page).getByRole('listitem').filter({ hasText: 'Study Room 302' });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(/10:00\sAM\s–\s11:00\sAM/);
      await expect(row).toContainText('PENDING');
    });
  });

  test('Student receives conflict alert on double-booking', async ({ page, request }, testInfo) => {
    const student = studentIdFor(testInfo);
    const otherStudent = studentIdFor(testInfo, 'other');
    students.push(student, otherStudent);
    const postCount = countReservationPosts(page);

    await test.step('Given a resource "3D Printer A" is already reserved tomorrow from "2:00 PM" to "3:00 PM" by another student', async () => {
      await reserveViaApi(request, {
        resourceName: '3D Printer A',
        userId: otherStudent,
        start: tomorrowAt('2:00 PM'),
        end: tomorrowAt('3:00 PM'),
      });
    });

    await test.step('When a student attempts to reserve "3D Printer A" tomorrow from "2:30 PM" to "3:30 PM"', async () => {
      await openAsStudent(page, student);
      await reserveThroughUi(page, '3D Printer A', tomorrowAt('2:30 PM'), tomorrowAt('3:30 PM'));
    });

    await test.step('Then the system should display a conflict alert "This resource is already reserved for the selected time window."', async () => {
      await expect(bookingForm(page, '3D Printer A').getByRole('alert')).toHaveText(
        /This resource is already reserved for the selected time window\./,
      );
      // The form keeps the times so the student can adjust them, and is usable again.
      await expect(page.getByLabel('Start time')).toHaveValue(tomorrowAt('2:30 PM').input);
      await expect(page.getByRole('button', { name: 'Request booking' })).toBeEnabled();
    });

    await test.step('And the reservation request should not be created', async () => {
      expect(postCount()).toBe(1); // the request was sent, and the server refused it
      await expect(bookings(page).getByText('You have no active bookings.')).toBeVisible();
      expect(await activeReservationsOf(request, student)).toEqual([]);
      await expect(bookingForm(page, '3D Printer A').getByRole('status')).toHaveCount(0);
    });
  });

  test('Cancelling a booking frees the time slot', async ({ page, request }, testInfo) => {
    const student = studentIdFor(testInfo);
    students.push(student);
    const start = tomorrowAt('9:00 AM');
    const end = tomorrowAt('10:00 AM');

    await test.step('Given a student has reserved "Chemistry Lab B" tomorrow from "9:00 AM" to "10:00 AM"', async () => {
      await openAsStudent(page, student);
      await reserveThroughUi(page, 'Chemistry Lab B', start, end);
      await expect(bookings(page).getByRole('listitem')).toHaveCount(1);
    });

    await test.step('When they cancel that booking from their "My Bookings" list', async () => {
      await bookings(page)
        .getByRole('button', { name: /^Cancel booking for Chemistry Lab B/ })
        .click();
    });

    await test.step('Then it should no longer appear in "My Bookings"', async () => {
      await expect(bookings(page).getByText('You have no active bookings.')).toBeVisible();
      expect(await activeReservationsOf(request, student)).toEqual([]);
    });

    await test.step('And the same slot can be reserved again', async () => {
      await submitReservation(page, start.input, end.input);
      await expect(bookingForm(page, 'Chemistry Lab B').getByRole('status')).toContainText(
        'Booked',
      );
      await expect(bookings(page).getByRole('listitem')).toHaveCount(1);
    });
  });

  test('Unavailable resources cannot be booked', async ({ page }, testInfo) => {
    await test.step('Given a student is on the CampusHub home page', async () => {
      await openAsStudent(page, studentIdFor(testInfo));
    });

    await test.step('When they filter resources by type "ROOM"', async () => {
      await filterByType(page, 'ROOM');
    });

    await test.step('Then "Study Room 105" should be marked "Unavailable"', async () => {
      const card = page
        .getByRole('listitem')
        .filter({ has: page.getByRole('heading', { name: 'Study Room 105' }) });
      await expect(card.getByText('Unavailable', { exact: true })).toBeVisible();
    });

    await test.step('And its "Book" button should be disabled', async () => {
      await expect(page.getByRole('button', { name: 'Book Study Room 105' })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Book Study Room 302' })).toBeEnabled();
    });
  });

  const invalidTimes = [
    {
      start: 'tomorrow 11:00 AM',
      end: 'tomorrow 10:00 AM',
      startInput: tomorrowAt('11:00 AM').input,
      endInput: tomorrowAt('10:00 AM').input,
      field: 'End time',
      error: 'End time must be after the start time.',
    },
    {
      start: '(empty)',
      end: '(empty)',
      startInput: '',
      endInput: '',
      field: 'Start time',
      error: 'Choose a start time.',
    },
  ];

  for (const example of invalidTimes) {
    test(`Invalid booking times are rejected before reaching the server: ${example.start} → ${example.end}`, async ({
      page,
    }, testInfo) => {
      const postCount = countReservationPosts(page);

      await test.step('Given a student has selected "Study Room 302"', async () => {
        await openAsStudent(page, studentIdFor(testInfo));
        await selectResource(page, 'Study Room 302');
      });

      await test.step(`When they submit a reservation from "${example.start}" to "${example.end}"`, async () => {
        await submitReservation(page, example.startInput, example.endInput);
      });

      await test.step(`Then they should see the field error "${example.error}"`, async () => {
        const input = page.getByLabel(example.field);
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        await expect(input).toHaveAccessibleDescription(example.error);
      });

      await test.step('And no reservation request should be sent to the server', async () => {
        expect(postCount()).toBe(0);
        await expect(bookings(page).getByText('You have no active bookings.')).toBeVisible();
      });
    });
  }
});
