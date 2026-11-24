Feature: Campus Resource Reservation Engine
  As a student
  I want to find campus resources and book time slots
  So that I can reserve rooms, equipment, and labs without double-booking anyone

  # Executable version: e2e/reservation.spec.ts. Each scenario below is one test with the same
  # name, and each step is a test.step with the same text. Quoted text is what the UI shows.
  # Times are in the browser's timezone (UTC in the Playwright config). "Tomorrow" is computed
  # at run time, because the booking form rejects past times.

  Background:
    Given the seeded resources "Study Room 302", "Study Room 105", "3D Printer A" and "Chemistry Lab B"
    And each scenario uses its own student ID, so no scenario sees another's bookings

  Scenario: Student successfully reserves an available study room
    Given a student is on the CampusHub home page
    When they filter resources by type "ROOM"
    And they select "Study Room 302"
    And they submit a reservation for tomorrow from "10:00 AM" to "11:00 AM"
    Then they should see a "Booked" success message for tomorrow at "10:00 AM" with status "PENDING"
    And the reservation should appear in their "My Bookings" list

  Scenario: Student receives conflict alert on double-booking
    Given a resource "3D Printer A" is already reserved tomorrow from "2:00 PM" to "3:00 PM" by another student
    When a student attempts to reserve "3D Printer A" tomorrow from "2:30 PM" to "3:30 PM"
    Then the system should display a conflict alert "This resource is already reserved for the selected time window."
    And the reservation request should not be created

  Scenario: Cancelling a booking frees the time slot
    Given a student has reserved "Chemistry Lab B" tomorrow from "9:00 AM" to "10:00 AM"
    When they cancel that booking from their "My Bookings" list
    Then it should no longer appear in "My Bookings"
    And the same slot can be reserved again

  Scenario: Unavailable resources cannot be booked
    Given a student is on the CampusHub home page
    When they filter resources by type "ROOM"
    Then "Study Room 105" should be marked "Unavailable"
    And its "Book" button should be disabled

  Scenario Outline: Invalid booking times are rejected before reaching the server
    Given a student has selected "Study Room 302"
    When they submit a reservation from "<start>" to "<end>"
    Then they should see the field error "<error>"
    And no reservation request should be sent to the server

    Examples:
      | start             | end               | error                                  |
      | tomorrow 11:00 AM | tomorrow 10:00 AM | End time must be after the start time. |
      | (empty)           | (empty)           | Choose a start time.                   |
