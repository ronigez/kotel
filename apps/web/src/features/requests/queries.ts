import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  ChangeStatusInput,
  RequestDetailDto,
  RequestInput,
  RequestListDto,
  RequestSort,
  RequestStatus,
  SimilarRequestDto,
  VoteResultDto,
} from '@kotel/shared';
import { api } from '../../lib/api.ts';
import { ME_QUERY_KEY } from '../auth/session.tsx';

/** כל הקריאות לשרת שקשורות לבקשות לקוביות. המסכים משתמשים רק ב-hooks האלה. */

export interface RequestFilters {
  sort: RequestSort;
  status?: RequestStatus;
  q?: string;
  mine?: boolean;
  limit?: number;
}

const requestsKey = ['requests'] as const;

function toQueryString(filters: RequestFilters): string {
  const params = new URLSearchParams({ sort: filters.sort, limit: String(filters.limit ?? 20) });
  if (filters.status) params.set('status', filters.status);
  if (filters.q) params.set('q', filters.q);
  if (filters.mine) params.set('mine', '1');
  return params.toString();
}

/** אחרי פעולה שמשנה ניקוד או הצבעות, מרעננים את כל מה שמציג אותם. */
function refreshAfterChange(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: requestsKey });
  void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
  void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
  void queryClient.invalidateQueries({ queryKey: ['notifications'] });
}

export function useRequests(filters: RequestFilters) {
  return useQuery({
    queryKey: [...requestsKey, 'list', filters],
    queryFn: () => api.get<RequestListDto>(`/api/requests?${toQueryString(filters)}`),
    placeholderData: keepPreviousData,
  });
}

export function useRequest(id: number) {
  return useQuery({
    queryKey: [...requestsKey, 'detail', id],
    queryFn: () => api.get<RequestDetailDto>(`/api/requests/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });
}

export function useSimilarRequests(title: string) {
  const trimmed = title.trim();
  return useQuery({
    queryKey: [...requestsKey, 'similar', trimmed],
    queryFn: () => api.get<SimilarRequestDto[]>(`/api/requests/similar?title=${encodeURIComponent(trimmed)}`),
    enabled: trimmed.length >= 3,
    staleTime: 30_000,
  });
}

export function useVote(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (shouldVote: boolean) =>
      shouldVote ? api.put<VoteResultDto>(`/api/requests/${id}/vote`) : api.delete<VoteResultDto>(`/api/requests/${id}/vote`),
    onSuccess: () => refreshAfterChange(queryClient),
  });
}

export function useCreateRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RequestInput) => api.post<{ id: number; pointsAwarded: number }>('/api/requests', input),
    onSuccess: () => refreshAfterChange(queryClient),
  });
}

export function useUpdateRequest(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RequestInput) => api.patch<RequestDetailDto>(`/api/requests/${id}`, input),
    onSuccess: () => refreshAfterChange(queryClient),
  });
}

export function useDeleteRequest(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/api/requests/${id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: [...requestsKey, 'detail', id] });
      refreshAfterChange(queryClient);
    },
  });
}

export function useChangeStatus(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ChangeStatusInput) => api.post<RequestDetailDto>(`/api/admin/requests/${id}/status`, input),
    onSuccess: () => refreshAfterChange(queryClient),
  });
}

export function useMergeRequest(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (targetId: number) => api.post<void>(`/api/admin/requests/${id}/merge`, { targetId }),
    onSuccess: () => refreshAfterChange(queryClient),
  });
}
