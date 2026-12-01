import type { Resource } from '@shared/contract';
import { useUserReservations } from '../hooks/useReservations';
import { BookingForm } from './BookingForm';
import { UserReservations } from './UserReservations';

export interface StudentPanelProps {
  /** The signed-in student. Render this only once their session is ready. */
  userId: string;
  selectedResource: Resource | null;
  /** Resource id → name, for "My Bookings". */
  resourceNames: Record<string, string>;
}

/** The booking form and "My Bookings" for one signed-in student. */
export const StudentPanel = ({ userId, selectedResource, resourceNames }: StudentPanelProps) => {
  const reservations = useUserReservations(userId);
  return (
    <>
      <BookingForm
        key={selectedResource?.id ?? 'none'}
        resource={selectedResource}
        userId={userId}
        onBooked={reservations.reload}
      />
      <UserReservations reservations={reservations} resourceNames={resourceNames} />
    </>
  );
};
