import { useMemo, useState, type FormEvent } from 'react';
import { ErrorBanner } from './components/ErrorBanner';
import { ResourceList } from './components/ResourceList';
import { StudentPanel } from './components/StudentPanel';
import { useResources } from './hooks/useResources';
import { useSession } from './hooks/useSession';
import type { Resource } from '@shared/contract';
import shared from './styles/shared.module.css';
import styles from './App.module.css';

/**
 * The student ID typed into the header. Switching signs in through the development login
 * (POST /auth/dev-token), which issues the JWT the reservation routes require.
 */
const DEFAULT_USER_ID = 'user-456';

const App = () => {
  const [userId, setUserId] = useState<string>(DEFAULT_USER_ID);
  const [userIdDraft, setUserIdDraft] = useState<string>(DEFAULT_USER_ID);
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null);
  const session = useSession(userId);
  const signedIn = !session.isLoading && session.data?.userId === userId;

  // Unfiltered list, used only to show resource names in "My Bookings".
  const { data: allResources } = useResources();
  const resourceNames = useMemo(
    (): Record<string, string> =>
      Object.fromEntries(allResources.map((resource) => [resource.id, resource.name])),
    [allResources],
  );

  const handleSwitchUser = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const nextUserId = userIdDraft.trim();
    if (nextUserId) setUserId(nextUserId);
  };

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <h1 className={styles.title}>CampusHub</h1>
        <form className={styles.userForm} onSubmit={handleSwitchUser}>
          <label htmlFor="user-id">Student ID</label>
          <input
            id="user-id"
            value={userIdDraft}
            onChange={(event) => setUserIdDraft(event.target.value)}
          />
          <button
            type="submit"
            className={shared.secondaryButton}
            disabled={!userIdDraft.trim() || userIdDraft.trim() === userId}
          >
            Switch
          </button>
        </form>
      </header>

      <main className={styles.layout}>
        <ResourceList
          selectedResourceId={selectedResource?.id ?? null}
          onSelect={setSelectedResource}
        />
        <aside className={styles.sidebar}>
          {signedIn ? (
            <StudentPanel
              key={userId}
              userId={userId}
              selectedResource={selectedResource}
              resourceNames={resourceNames}
            />
          ) : session.error ? (
            <ErrorBanner message={session.error} onRetry={session.reload} />
          ) : (
            <p role="status">Signing in as {userId}…</p>
          )}
        </aside>
      </main>
    </div>
  );
};

export default App;
