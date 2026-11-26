import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { User } from './types';

export const meKey = ['me'] as const;

export function useMe(): { user: User | null; loading: boolean } {
  const q = useQuery({ queryKey: meKey, queryFn: api.me, staleTime: 60_000 });
  return { user: q.data?.user ?? null, loading: q.isPending };
}

export function useSignedIn() {
  const qc = useQueryClient();
  return (user: User) => {
    qc.setQueryData(meKey, { user });
    void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  };
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.logout,
    onSettled: () => {
      qc.setQueryData(meKey, { user: null });
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'meta' });
    },
  });
}

export const isStaff = (u: User | null): boolean =>
  u !== null && (u.role === 'engineer' || u.role === 'officer' || u.role === 'admin');
export const isManager = (u: User | null): boolean =>
  u !== null && (u.role === 'officer' || u.role === 'admin');
