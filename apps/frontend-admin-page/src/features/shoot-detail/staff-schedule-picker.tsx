// 담당 디렉터의 실제 근무 가능 시간을 조회하고 선택한 예약의 일정을 저장합니다.
import { useEffect, useState } from 'react';
import type { ShootDetail, StaffScheduleCalendarDTO } from '@manspick/contracts';
import { Button, Loading, Notice, TimeSlot } from '@manspick/design-system/components';
import { SelectField, TextField } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import type { PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';

type Props = { shoot: ShootDetail; busy?: boolean; perform: PerformAction };

export function StaffSchedulePicker({ shoot, busy, perform }: Props) {
  const [open, setOpen] = useState(false);
  const currentLocation =
    shoot.confirmedSchedule?.location || shoot.preparation?.location.meetingPlace || '';
  const hasSchedule = Boolean(shoot.confirmedSchedule || shoot.startsAt);

  if (!open)
    return (
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setOpen(true)}>
        {hasSchedule ? '일정 변경' : '일정 확정'}
      </Button>
    );

  return (
    <ScheduleForm
      shoot={shoot}
      busy={busy}
      perform={perform}
      currentLocation={currentLocation}
      onClose={() => setOpen(false)}
    />
  );
}

function ScheduleForm({
  shoot,
  busy,
  perform,
  currentLocation,
  onClose,
}: Props & {
  currentLocation: string;
  onClose: () => void;
}) {
  const [calendar, setCalendar] = useState<StaffScheduleCalendarDTO>();
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [location, setLocation] = useState(currentLocation);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<StaffScheduleCalendarDTO>(`/shoots/${encodeURIComponent(shoot.id)}/schedule-calendar`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        const availableDays = data.days.filter((day) => day.slots.some((slot) => slot.available));
        setCalendar({ ...data, days: availableDays });
        setDate(availableDays[0]?.date ?? '');
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [shoot.id, attempt]);

  const slots =
    calendar?.days.find((day) => day.date === date)?.slots.filter((slot) => slot.available) ?? [];
  const canSave = Boolean(calendar && location.trim() && slots.some((slot) => slot.time === time));
  function refresh() {
    setError('');
    setTime('');
    setCalendar(undefined);
    setAttempt(attempt + 1);
  }
  return (
    <form
      className={styles.stackSmall}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!calendar || !canSave || busy) return;
        if (
          await perform({
            type: 'set_staff_schedule',
            date,
            time,
            location: location.trim(),
            revision: calendar.revision,
          })
        ) {
          onClose();
        } else {
          refresh();
        }
      }}
    >
      {error ? (
        <>
          <Notice tone="error">{error}</Notice>
          <Button size="sm" variant="secondary" onClick={refresh}>
            가능 일정 다시 불러오기
          </Button>
        </>
      ) : !calendar ? (
        <Loading />
      ) : !calendar.days.length ? (
        <Notice>예약 가능 기간에 담당 디렉터가 촬영할 수 있는 시간이 없습니다.</Notice>
      ) : (
        <>
          <SelectField
            label="촬영 가능 날짜"
            value={date}
            disabled={busy}
            onValueChange={(value) => {
              setDate(value);
              setTime('');
            }}
            options={calendar.days.map((day) => ({ value: day.date, label: day.date }))}
          />
          <div className={styles.row} role="group" aria-label="촬영 가능 시간">
            {slots.map((slot) => (
              <TimeSlot
                key={slot.time}
                label={slot.time}
                selected={time === slot.time}
                disabled={busy}
                onClick={() => setTime(slot.time)}
              />
            ))}
          </div>
          <TextField
            label="확정 촬영 장소"
            value={location}
            onValueChange={setLocation}
            required
            disabled={busy}
          />
          <Button type="submit" loading={busy} disabled={!canSave || busy}>
            일정 저장
          </Button>
        </>
      )}
      <Button variant="ghost" disabled={busy} onClick={onClose}>
        취소
      </Button>
    </form>
  );
}
