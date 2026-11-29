// 촬영 상세를 읽고 업무 명령의 저장 응답으로 최신 권한과 상태를 화면에 반영합니다.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BookingAssignmentDTO,
  BookingNoteDTO,
  ShootAction,
  ShootDetail,
} from '@manspick/contracts';
import { action, api } from '@manspick/web/client';

export type PerformAction = (body: ShootAction) => Promise<boolean>;

export function useShootDetail(shootId: string, includeAssignment = false) {
  const path = `/shoots/${encodeURIComponent(shootId)}${includeAssignment ? '' : '?assignment=deferred'}`;
  const [shoot, setShoot] = useState<ShootDetail>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const noteRequest = useRef<{ shootId: string; text: string; key: string } | undefined>(undefined);
  const refresh = useCallback(async () => {
    setShoot(await api<ShootDetail>(path));
  }, [path]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    api<ShootDetail>(path)
      .then(setShoot)
      .catch((cause) => setError((cause as Error).message));
  }, [path]);

  const perform: PerformAction = async (body) => {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      if (body.type === 'note') {
        if (noteRequest.current?.shootId !== shootId || noteRequest.current.text !== body.text) {
          noteRequest.current = { shootId, text: body.text, key: crypto.randomUUID() };
        }
        const { note, event } = await api<BookingNoteDTO>(
          `/bookings/${encodeURIComponent(shootId)}/notes`,
          {
            method: 'POST',
            headers: { 'Idempotency-Key': noteRequest.current.key },
            body: JSON.stringify({ text: body.text }),
          },
        );
        noteRequest.current = undefined;
        setShoot((current) =>
          current && current.id === shootId
            ? {
                ...current,
                notes: [note, ...current.notes.filter((item) => item.id !== note.id)],
                timeline: [event, ...current.timeline.filter((item) => item.id !== event.id)].slice(
                  0,
                  100,
                ),
              }
            : current,
        );
      } else if (body.type === 'assign_staff') {
        const { directorId, csId, reason, revision } = body;
        const path = `/bookings/${encodeURIComponent(shootId)}/assignments${includeAssignment ? '?candidates=true' : ''}`;
        const { event, ...updated } = await api<BookingAssignmentDTO>(path, {
          method: 'POST',
          body: JSON.stringify({ directorId, csId, reason, revision }),
        });
        setShoot((current) =>
          current && current.id === shootId
            ? {
                ...current,
                ...updated,
                timeline: [event, ...current.timeline.filter((item) => item.id !== event.id)].slice(
                  0,
                  100,
                ),
              }
            : current,
        );
      } else if (body.type === 'confirm_schedule') {
        const { optionId, location, previousOptionId } = body;
        setShoot(
          await api<ShootDetail>(`/bookings/${encodeURIComponent(shootId)}/confirmation`, {
            method: 'PUT',
            body: JSON.stringify({
              optionId,
              location,
              previousOptionId,
              previousConfirmedAt: shoot?.confirmedSchedule?.confirmedAt ?? null,
            }),
          }),
        );
      } else {
        setShoot(await action<ShootDetail>(shootId, body, !includeAssignment));
      }
      setSuccess('변경 내용을 저장했습니다.');
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { shoot, busy, loading, error, success, perform, reload, refresh };
}
