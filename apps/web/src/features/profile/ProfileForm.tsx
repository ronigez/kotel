import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  AVATAR_KEYS,
  NICKNAME_MAX_LENGTH,
  nicknameSchema,
  type AvatarKey,
  type MeDto,
  type UpdateProfileInput,
} from '@kotel/shared';
import { Banner, Field, Spinner } from '../../components/ui.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { ME_QUERY_KEY } from '../auth/session.tsx';
import { AVATARS, Avatar } from './Avatar.tsx';

interface ProfileFormProps {
  me: MeDto;
  submitLabel: string;
  onSaved: (me: MeDto) => void;
}

/**
 * בחירת כינוי ואווטאר. משמש גם במסך הפתיחה של משתמש חדש וגם בעריכת הפרופיל.
 * הוולידציה כאן נוחה למשתמש בלבד. השרת בודק שוב את אותם כללים.
 */
export function ProfileForm({ me, submitLabel, onSaved }: ProfileFormProps) {
  const queryClient = useQueryClient();
  const [nickname, setNickname] = useState(me.nickname ?? '');
  const [avatarKey, setAvatarKey] = useState<AvatarKey | null>(me.avatarKey);
  const [errors, setErrors] = useState<{ nickname?: string; avatarKey?: string }>({});

  const mutation = useMutation({
    mutationFn: (input: UpdateProfileInput) => api.patch<MeDto>('/api/me/profile', input),
    onSuccess: (updated) => {
      queryClient.setQueryData(ME_QUERY_KEY, updated);
      onSaved(updated);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields) {
        setErrors({ nickname: error.fields.nickname, avatarKey: error.fields.avatarKey });
      }
    },
  });

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const parsedNickname = nicknameSchema.safeParse(nickname);
    const nextErrors: typeof errors = {};
    if (!parsedNickname.success) nextErrors.nickname = parsedNickname.error.issues[0]?.message;
    if (!avatarKey) nextErrors.avatarKey = 'צריך לבחור אווטאר';
    setErrors(nextErrors);
    if (!parsedNickname.success || !avatarKey) return;
    mutation.mutate({ nickname: parsedNickname.data, avatarKey });
  };

  const generalError =
    mutation.error && !(mutation.error instanceof ApiError && mutation.error.fields) ? mutation.error.message : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      {generalError ? <Banner tone="error">{generalError}</Banner> : null}

      <Field
        id="nickname"
        label="כינוי"
        hint="זה השם שמשתמשים אחרים יראו. השם האמיתי שלך נשאר גלוי רק לצוות Flow."
        error={errors.nickname}
      >
        <input
          id="nickname"
          name="nickname"
          className="field-input"
          value={nickname}
          maxLength={NICKNAME_MAX_LENGTH}
          autoComplete="off"
          aria-invalid={errors.nickname ? true : undefined}
          aria-describedby={errors.nickname ? 'nickname-error' : 'nickname-hint'}
          onChange={(event) => {
            setNickname(event.target.value);
            if (errors.nickname) setErrors((current) => ({ ...current, nickname: undefined }));
          }}
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-display font-semibold">אווטאר</legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {AVATAR_KEYS.map((key) => {
            const selected = key === avatarKey;
            return (
              <label
                key={key}
                className={`grid cursor-pointer place-items-center rounded-lg border-2 p-2 transition-transform has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--focus) ${
                  selected ? 'border-primary bg-primary-soft' : 'border-transparent hover:-translate-y-0.5 hover:bg-surface-2'
                }`}
              >
                <input
                  type="radio"
                  name="avatarKey"
                  value={key}
                  checked={selected}
                  className="sr-only"
                  aria-label={AVATARS[key].label}
                  onChange={() => {
                    setAvatarKey(key);
                    setErrors((current) => ({ ...current, avatarKey: undefined }));
                  }}
                />
                <Avatar avatarKey={key} size={52} decorative />
              </label>
            );
          })}
        </div>
        {errors.avatarKey ? (
          <p role="alert" className="font-semibold text-coral">
            {errors.avatarKey}
          </p>
        ) : null}
      </fieldset>

      <div>
        <button type="submit" className="btn btn-primary btn-lg" disabled={mutation.isPending}>
          {mutation.isPending ? <Spinner label="שומר" /> : null}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
