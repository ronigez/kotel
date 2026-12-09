import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BugOwnerUpdate, CubeDetailDto, CubeDto, MyCubeDto } from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { api } from '../../lib/api.ts';
import { useMe } from '../auth/session.tsx';

/** הקוביות הפעילות, לבחירה בטפסים ולסינון. */
export function useCubes() {
  return useQuery({ queryKey: ['cubes', 'list'], queryFn: () => api.get<CubeDto[]>('/api/cubes') });
}

/** הקוביות שהמשתמש הוא בעליהן. */
export function useMyCubes() {
  const me = useMe();
  return useQuery({ queryKey: ['cubes', 'mine'], queryFn: () => api.get<MyCubeDto[]>('/api/cubes/mine'), enabled: me.ownsCubes });
}

export function useCube(id: number) {
  return useQuery({
    queryKey: ['cubes', 'detail', id],
    queryFn: () => api.get<CubeDetailDto>(`/api/cubes/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });
}

/** שינוי בתקלה על ידי בעל הקובייה: חשיפה או סטטוס. */
export function useBugUpdate() {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, change }: { id: number; change: BugOwnerUpdate }) => api.patch<void>(`/api/inquiries/${id}/bug`, change),
    onSuccess: (_result, { change }) => {
      toast.success(
        change.visibility === 'public' ? 'התקלה חשופה לכל המשתמשים' : change.visibility === 'private' ? 'התקלה הפכה לפרטית' : 'סטטוס התקלה עודכן',
      );
      for (const key of ['bugs', 'inquiries', 'cubes', 'home']) void queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: (error) => toast.error(error.message),
  });
}
