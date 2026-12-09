import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  CUBE_UPDATE_TYPES,
  UPDATE_IMAGE_MAX_BYTES,
  UPDATE_IMAGE_TYPES,
  UPDATE_TYPE_LABELS,
  cubeUpdateInputSchema,
  type CubeDto,
  type CubeUpdateType,
  type UpdateDto,
} from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, Field, Spinner } from '../../components/ui.tsx';
import { ApiError, api } from '../../lib/api.ts';

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('לא הצלחנו לקרוא את הקובץ'));
    reader.readAsDataURL(file);
  });
}

/** טופס פרסום ועריכה של עדכון קובייה. תאריך הפרסום נקבע אוטומטית. */
export function CubeUpdateEditor({
  cubes,
  cubeId,
  existing = null,
  onDone,
}: {
  cubes: CubeDto[];
  cubeId?: number;
  existing?: UpdateDto | null;
  onDone: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    cubeId: existing?.cubeId ?? cubeId ?? (cubes.length === 1 ? cubes[0]!.id : 0),
    type: (CUBE_UPDATE_TYPES as readonly string[]).includes(existing?.type ?? '') ? (existing!.type as CubeUpdateType) : ('capability' as CubeUpdateType),
    title: existing?.title ?? '',
    body: existing?.body ?? '',
    linkUrl: existing?.linkUrl ?? '',
    isImportant: existing?.isImportant ?? false,
  });
  // undefined: התמונה לא השתנתה. null: התמונה הוסרה.
  const [image, setImage] = useState<{ mime: string; data: string } | null | undefined>(undefined);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const save = useMutation({
    mutationFn: (input: object) => (existing ? api.put<UpdateDto>(`/api/cube-updates/${existing.id}`, input) : api.post<UpdateDto>('/api/cube-updates', input)),
    onSuccess: (saved) => {
      toast.success(saved.isPublished ? 'העדכון פורסם' : 'הטיוטה נשמרה. רק אתם רואים אותה');
      for (const key of ['updates', 'cubes', 'home']) void queryClient.invalidateQueries({ queryKey: [key] });
      onDone();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields) setErrors(error.fields);
    },
  });

  const submit = (isPublished: boolean): void => {
    const parsed = cubeUpdateInputSchema.safeParse({ ...form, isPublished, image });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  };
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]): void => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const pickImage = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (!(UPDATE_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setErrors((current) => ({ ...current, image: 'אפשר לצרף תמונת PNG, JPEG או WebP' }));
      return;
    }
    if (file.size > UPDATE_IMAGE_MAX_BYTES) {
      setErrors((current) => ({ ...current, image: 'התמונה יכולה להיות עד 700KB' }));
      return;
    }
    try {
      const url = await readAsDataUrl(file);
      setImage({ mime: file.type, data: url.slice(url.indexOf(',') + 1) });
      setErrors((current) => ({ ...current, image: undefined }));
    } catch (error) {
      setErrors((current) => ({ ...current, image: (error as Error).message }));
    }
  };

  const preview = image ? `data:${image.mime};base64,${image.data}` : image === undefined ? (existing?.imageUrl ?? null) : null;
  const generalError = save.error && !(save.error instanceof ApiError && save.error.fields) ? save.error.message : null;

  return (
    <form
      noValidate
      className="stone-card flex flex-col gap-5 border-primary/40 p-5"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        submit(true);
      }}
    >
      <h2 className="text-xl font-bold">{existing ? 'עריכת עדכון' : 'עדכון חדש'}</h2>
      {generalError ? <Banner tone="error">{generalError}</Banner> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cube-update-cube" label="קובייה *" error={errors.cubeId}>
          <select id="cube-update-cube" className="field-input" value={form.cubeId} onChange={(event) => set('cubeId', Number(event.target.value))}>
            <option value={0}>בחירת קובייה</option>
            {cubes.map((cube) => (
              <option key={cube.id} value={cube.id}>
                {cube.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="cube-update-type" label="סוג העדכון *" error={errors.type}>
          <select id="cube-update-type" className="field-input" value={form.type} onChange={(event) => set('type', event.target.value as CubeUpdateType)}>
            {CUBE_UPDATE_TYPES.map((type) => (
              <option key={type} value={type}>
                {UPDATE_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field id="cube-update-title" label="כותרת *" error={errors.title}>
        <input id="cube-update-title" className="field-input" maxLength={120} value={form.title} onChange={(event) => set('title', event.target.value)} />
      </Field>
      <Field id="cube-update-body" label="תוכן *" error={errors.body}>
        <textarea id="cube-update-body" className="field-input" rows={5} maxLength={5000} value={form.body} onChange={(event) => set('body', event.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cube-update-link" label="קישור" hint="רשות. מתחיל ב-http:// או ב-https://" error={errors.linkUrl}>
          <input id="cube-update-link" type="url" dir="ltr" className="field-input" maxLength={500} value={form.linkUrl} onChange={(event) => set('linkUrl', event.target.value)} />
        </Field>
        <Field id="cube-update-image" label="תמונה" hint="רשות. PNG, JPEG או WebP, עד 700KB." error={errors.image}>
          <input id="cube-update-image" type="file" accept={UPDATE_IMAGE_TYPES.join(',')} className="field-input" onChange={(event) => void pickImage(event.target.files?.[0])} />
        </Field>
      </div>
      {preview ? (
        <div className="flex flex-wrap items-end gap-3">
          <img src={preview} alt="תצוגה מקדימה של התמונה" className="max-h-40 rounded-lg border border-line" />
          <button type="button" className="btn btn-ghost btn-sm text-coral" onClick={() => setImage(null)}>
            הסרת התמונה
          </button>
        </div>
      ) : null}
      <label className="flex cursor-pointer items-center gap-2 font-semibold">
        <input type="checkbox" className="h-5 w-5 accent-(--primary)" checked={form.isImportant} onChange={(event) => set('isImportant', event.target.checked)} />
        סימון כעדכון חשוב
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? <Spinner /> : null}
          {existing?.isPublished ? 'שמירה' : 'פרסום'}
        </button>
        {existing?.isPublished ? null : (
          <button type="button" className="btn btn-secondary" disabled={save.isPending} onClick={() => submit(false)}>
            שמירה כטיוטה
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onDone}>
          ביטול
        </button>
      </div>
    </form>
  );
}
