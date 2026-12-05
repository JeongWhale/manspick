// 예약에 제출된 후보를 보여주고 담당 디렉터가 촬영 일시와 장소를 확정합니다.
import { useState } from 'react';
import type { ShootDetail } from '@manspick/contracts';
import { Button, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { SelectField, TextField } from '@manspick/design-system/patterns';
import { koreaDate, statusInRange } from '@manspick/domain';
import { dateTime } from '@manspick/web/format';
import type { PerformAction } from './use-shoot-detail';
import { StaffSchedulePicker } from './staff-schedule-picker';
import styles from './shoot-detail.module.css';
import schedule from './booking-schedule.module.css';

const weekdayAndTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  weekday: 'long',
  hour: 'numeric',
  minute: '2-digit',
});

function pendingSchedule(shoot: ShootDetail, canEdit: boolean) {
  if (!statusInRange(shoot.status, 'new_inquiry', 'shoot_day'))
    return { title: '촬영 일시 미등록' };
  if (shoot.paymentState === 'confirmed' && !shoot.survey?.submittedAt && !canEdit)
    return {
      title: '고객 설문 제출 대기',
      hint: '설문을 제출해야 촬영 일정을 확정할 수 있습니다.',
    };
  if (shoot.survey?.submittedAt && !shoot.directorId && !canEdit)
    return { title: '담당 디렉터 배정 대기' };
  if (shoot.timeOptions?.length && shoot.timeOptions.every((item) => item.available === false))
    return { title: '일정 재조율 필요', hint: '고객과 새로운 촬영 시간을 조율해 주세요.' };
  return { title: '일정 확정 전' };
}

export function BookingSchedule({
  shoot,
  busy,
  perform,
  embedded = false,
}: {
  shoot: ShootDetail;
  busy?: boolean;
  perform?: PerformAction;
  embedded?: boolean;
}) {
  const options = shoot.timeOptions ?? [];
  const confirmed = shoot.confirmedSchedule;
  const [optionId, setOptionId] = useState('');
  const [location, setLocation] = useState('');
  const canSelect = options.some((option) => option.id === optionId && option.available !== false);
  const [editingOptionId, setEditingOptionId] = useState<string>();
  const staffSchedule = perform && shoot.capabilities.includes('set_staff_schedule');
  const editable =
    !staffSchedule &&
    perform &&
    shoot.capabilities.includes('confirm_schedule') &&
    options.length > 0;
  const selected = options.find((option) => option.id === confirmed?.optionId);
  const otherOptions = options.filter((option) => option.id !== confirmed?.optionId);
  const scheduledAt = selected
    ? `${selected.date}T${selected.time}:00+09:00`
    : (confirmed || !options.length) && shoot.startsAt;
  const meetingPlace = confirmed?.location || shoot.preparation?.location.meetingPlace;
  const date = scheduledAt ? new Date(scheduledAt) : null;
  const day = date ? koreaDate(date) : '';
  const pending =
    embedded && !date && shoot.status !== 'cancelled'
      ? pendingSchedule(shoot, Boolean(staffSchedule || editable))
      : undefined;
  const Container = embedded ? 'div' : Panel;
  return (
    <Container className={styles.scheduleCard}>
      {embedded ? (
        <div className={schedule.summary}>
          <h3>촬영 일정</h3>
          {shoot.status === 'cancelled' && <strong>취소된 예약</strong>}
          {date && scheduledAt ? (
            <time
              className={shoot.status === 'cancelled' ? schedule.place : schedule.confirmed}
              dateTime={scheduledAt}
            >
              {day.slice(0, 4)}년 {dateTime(scheduledAt)}
            </time>
          ) : (
            pending && <strong>{pending.title}</strong>
          )}
          {pending?.hint && <p>{pending.hint}</p>}
          <p className={schedule.place}>
            <Icon name="solar/map-point-bold" size={14} />
            {meetingPlace || '촬영 장소 미정'}
          </p>
        </div>
      ) : (
        <div className={styles.scheduleSummary}>
          {date && scheduledAt ? (
            <time className={styles.dateTile} dateTime={day} aria-label={day}>
              <span>{day.slice(0, 7).replace('-', '.')}</span>
              <b>{Number(day.slice(8))}</b>
            </time>
          ) : (
            <span className={styles.dateTile} aria-hidden="true">
              <Icon name="calendar" size={24} />
            </span>
          )}
          <div className={styles.scheduleText}>
            <h2>예약 일정</h2>
            {date && scheduledAt ? (
              <time dateTime={scheduledAt}>{weekdayAndTime.format(date)}</time>
            ) : (
              <strong>일정 확정 전</strong>
            )}
            <p>
              <Icon name="solar/map-point-bold" size={14} />
              {meetingPlace || '촬영 장소 미정'}
            </p>
          </div>
        </div>
      )}
      {staffSchedule && (
        <StaffSchedulePicker
          key={`${shoot.id}:${shoot.directorId}`}
          shoot={shoot}
          busy={busy}
          perform={perform}
        />
      )}
      {editable && confirmed && !editingOptionId && (
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setOptionId(confirmed.optionId);
            setLocation(confirmed.location);
            setEditingOptionId(confirmed.optionId);
          }}
        >
          일정 변경
        </Button>
      )}
      {editable && (!confirmed || editingOptionId) && (
        <form
          className={styles.stackSmall}
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              !busy &&
              canSelect &&
              location.trim() &&
              (await perform({
                type: 'confirm_schedule',
                optionId,
                location: location.trim(),
                ...(editingOptionId && { previousOptionId: editingOptionId }),
              }))
            )
              setEditingOptionId(undefined);
          }}
        >
          <SelectField
            label="확정할 희망 일정"
            value={optionId}
            onValueChange={setOptionId}
            disabled={busy}
            options={[
              { value: '', label: '희망 일정을 선택하세요' },
              ...options.map((option) => ({
                value: option.id,
                label: `${option.date} ${option.time}${option.available === false ? ' · 현재 선택 불가' : ''}`,
                disabled: option.available === false,
              })),
            ]}
          />
          {!embedded && options.every((option) => option.available === false) && (
            <p>현재 확정할 수 있는 희망 일정이 없습니다. 고객과 일정을 다시 조율해주세요.</p>
          )}
          <TextField
            label="확정 촬영 장소"
            value={location}
            onValueChange={setLocation}
            required
            disabled={busy}
          />
          <Button
            type="submit"
            loading={busy}
            disabled={
              !canSelect ||
              !location.trim() ||
              (confirmed != null &&
                optionId === confirmed.optionId &&
                location.trim() === confirmed.location)
            }
          >
            {confirmed ? '변경한 일정 저장' : '일정과 장소 확정'}
          </Button>
          {editingOptionId && (
            <Button variant="ghost" disabled={busy} onClick={() => setEditingOptionId(undefined)}>
              변경 취소
            </Button>
          )}
        </form>
      )}
      {otherOptions.length > 0 && (
        <div className={embedded ? schedule.candidates : styles.proposedDates}>
          <strong>{confirmed ? '다른 희망 일정' : '고객 희망 일정'}</strong>
          <ul>
            {otherOptions.map((option) => {
              const instant = `${option.date}T${option.time}:00+09:00`;
              return (
                <li key={option.id}>
                  {embedded ? (
                    <>
                      <time dateTime={instant}>
                        {option.date.slice(0, 4)}년 {dateTime(instant)}
                      </time>
                      {option.available === false && <span>현재 선택 불가</span>}
                    </>
                  ) : (
                    <>
                      {option.date} {option.time}
                      {option.available === false ? ' · 현재 선택 불가' : ''}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {!embedded && !confirmed && !shoot.survey?.submittedAt && !editable && !staffSchedule && (
            <p>고객이 설문을 제출하면 담당 디렉터가 일정을 확정할 수 있습니다.</p>
          )}
        </div>
      )}
    </Container>
  );
}
