// 고객이 담당 디렉터의 가능한 시간으로 기존 예약의 희망 일정을 다시 제출합니다.
'use client';

import { useState } from 'react';
import type {
  BookingTimeOption,
  ReplacementCalendarDTO,
  ReplaceTimeOptionsDTO,
} from '@manspick/contracts';
import { Button, Loading, Notice, TimeSlot } from '@manspick/design-system/components';
import { Dialog } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import { BookingCalendar } from '../booking/booking-calendar';
import layout from '../shell/customer-shell.module.css';
import styles from '../booking/booking.module.css';

export function ReplaceTimeOptions({
  shootId,
  previousOptionIds,
  onSaved,
}: {
  shootId: string;
  previousOptionIds: string[];
  onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ReplacementCalendarDTO>();
  const [date, setDate] = useState('');
  const [choices, setChoices] = useState<BookingTimeOption[]>([]);
  const [originalIds, setOriginalIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/bookings/${encodeURIComponent(shootId)}/time-options`;

  async function load() {
    setOpen(true);
    setBusy(true);
    setError('');
    setChoices([]);
    setOriginalIds(previousOptionIds);
    setData(undefined);
    try {
      const calendar = await api<ReplacementCalendarDTO>(`${path}/availability`);
      setData(calendar);
      setDate(calendar.days.find((day) => day.slots.some((slot) => slot.available))?.date ?? '');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const body: ReplaceTimeOptionsDTO = { previousOptionIds: originalIds, timeOptions: choices };
      await api(path, { method: 'PUT', body: JSON.stringify(body) });
      setOpen(false);
      await onSaved();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function toggle(time: string) {
    setChoices((current) =>
      current.some((choice) => choice.date === date && choice.time === time)
        ? current.filter((choice) => choice.date !== date || choice.time !== time)
        : [...current, { date, time }],
    );
  }

  return (
    <>
      <p>제출한 일정 중 확정할 수 있는 시간이 없어 새 희망 일정이 필요해요.</p>
      <Button variant="secondary" onClick={load}>
        희망 일정 다시 선택
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title="희망 일정 다시 선택"
        description="담당 디렉터가 촬영할 수 있는 시간을 선택해주세요."
        actions={
          <Button loading={busy} disabled={!choices.length || busy} onClick={save}>
            선택한 일정 제출
          </Button>
        }
      >
        <div className={layout.stack}>
          {error && (
            <Notice tone="error">
              {error}{' '}
              <Button size="sm" variant="ghost" disabled={busy} onClick={load}>
                가능 시간 다시 불러오기
              </Button>
            </Notice>
          )}
          {!data && busy && <Loading />}
          {data && !data.days.some((day) => day.slots.some((slot) => slot.available)) ? (
            <Notice>현재 담당 디렉터가 촬영할 수 있는 시간이 없습니다.</Notice>
          ) : (
            data && (
              <>
                <BookingCalendar
                  days={data.days}
                  horizonWeeks={data.horizonWeeks}
                  value={date}
                  onValueChange={setDate}
                />
                <div className={styles.times} aria-label="가능한 촬영 시간">
                  {data.days
                    .find((day) => day.date === date)
                    ?.slots.map((slot) => (
                      <TimeSlot
                        key={slot.time}
                        label={slot.time}
                        availability={slot.available ? 'available' : 'unavailable'}
                        selected={choices.some(
                          (choice) => choice.date === date && choice.time === slot.time,
                        )}
                        onClick={() => toggle(slot.time)}
                      />
                    ))}
                </div>
                {choices.length > 0 && (
                  <p aria-live="polite">
                    선택한 일정 ·{' '}
                    {choices.map((choice) => `${choice.date} ${choice.time}`).join(', ')}
                  </p>
                )}
              </>
            )
          )}
        </div>
      </Dialog>
    </>
  );
}
