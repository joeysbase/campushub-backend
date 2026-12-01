import { useCallback } from 'react';
import type { AuthUser } from '@shared/contract';
import { signIn } from '../api/campushubApi';
import { useApiQuery, type ApiQuery } from './useApiQuery';

/** Signs in as `userId` whenever it changes; `data` is the signed-in user once ready. */
export const useSession = (userId: string): ApiQuery<AuthUser | null> => {
  const fetcher = useCallback((): Promise<AuthUser | null> => signIn(userId), [userId]);
  return useApiQuery<AuthUser | null>(fetcher, null);
};
