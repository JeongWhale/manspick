// 직원이 본인의 근무 불가 날짜를 월별로 확인하고 변경하는 화면입니다.
'use client';

import { useEffect, useState } from 'react';
import type { StaffDaysOffDTO } from '@manspick/contracts';
import { Button, DateCell, Loading, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { koreaDate } from '@manspick/domain';
import { api } from '@manspick/web/client';
import styles from './my-days-off.module.css';

export function MyDaysOff() {
  const today = koreaDate();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [calendar, setCalendar] = useState<StaffDaysOffDTO>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const start = new Date(month + '-01T12:00:00Z');
  const year = start.getUTCFullYear();
  const monthNumber = start.getUTCMonth() + 1;
  const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  useEffect(() => {
    const controller = new AbortController();
    api<StaffDaysOffDTO>(`/me/days-off?month=${month}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setCalendar(data);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [month, revision]);

  function changeMonth(delta: number) {
    start.setUTCMonth(start.getUTCMonth() + delta);
    setMonth(start.toISOString().slice(0, 7));
    setCalendar(undefined);
    setError('');
  }

  async function setDay(date: string, unavailable: boolean) {
    setSaving(true);
    setError('');
    try {
      setCalendar(
        await api<StaffDaysOffDTO>(`/me/days-off/${date}`, {
          method: 'PUT',
          body: JSON.stringify({ unavailable }),
        }),
      );
    } catch (cause) {
      setError((cause as Error).message);
      // 응답을 받기 전에 연결이 끊긴 경우에도 실제로 저장된 상태를 다시 읽습니다.
      setCalendar(undefined);
      setRevision((value) => value + 1);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel className={styles.calendar}>
      <div className={styles.month}>
        <header className={styles.header}>
          <h2 aria-live="polite">
            {year}년 {monthNumber}월
          </h2>
          <div className={styles.monthControls}>
            <Button
              variant="ghost"
              size="sm"
              aria-label="이전 달"
              disabled={saving}
              onClick={() => changeMonth(-1)}
            >
              <Icon name="solar/alt-arrow-down-linear" className={styles.previous} size={18} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="다음 달"
              disabled={saving}
              onClick={() => changeMonth(1)}
            >
              <Icon name="solar/alt-arrow-down-linear" className={styles.next} size={18} />
            </Button>
          </div>
        </header>
        <p className={styles.hint}>
          날짜를 누르면 근무 불가일을 등록하거나 해제할 수 있습니다. ‘일정 있음’으로 표시된 날은
          등록할 수 없습니다.
        </p>
        {error && (
          <Notice tone="error">
            {error}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setError('');
                setCalendar(undefined);
                setRevision((value) => value + 1);
              }}
            >
              다시 불러오기
            </Button>
          </Notice>
        )}
        {calendar ? (
          <div
            className={styles.grid}
            role="group"
            aria-label={`${monthNumber}월 근무 불가일 선택`}
            aria-busy={saving}
          >
            {['일', '월', '화', '수', '목', '금', '토'].map((weekday) => (
              <span className={styles.weekday} key={weekday}>
                {weekday}
              </span>
            ))}
            {Array.from({ length: start.getUTCDay() }, (_, i) => (
              <span key={`blank-${i}`} aria-hidden="true" />
            ))}
            {Array.from({ length: dayCount }, (_, i) => {
              const day = i + 1;
              const date = `${month}-${String(day).padStart(2, '0')}`;
              const selected = calendar.dates.includes(date);
              const booked = calendar.bookedDates.includes(date);
              const action = selected ? '근무 불가일 해제' : '근무 불가일 등록';
              return (
                <DateCell
                  key={date}
                  className={styles.day}
                  day={day}
                  caption={booked ? '일정 있음' : undefined}
                  data-booked={booked || undefined}
                  today={date === today}
                  todayLabel="Today"
                  selected={selected}
                  disabled={saving || (booked && !selected)}
                  aria-label={`${monthNumber}월 ${day}일 · ${booked && !selected ? '근무 불가일 등록 불가' : action}`}
                  onClick={() => setDay(date, !selected)}
                />
              );
            })}
          </div>
        ) : (
          !error && <Loading />
        )}
      </div>
      {calendar && (
        <section className={styles.summary} aria-label="이달의 근무 불가일">
          <h3>
            <Icon name="calendar" size={18} />
            등록한 근무 불가일
          </h3>
          <p className={styles.count} role="status">
            <strong>{calendar.dates.length}</strong>일{saving && <span>저장 중…</span>}
          </p>
          {calendar.dates.length ? (
            <ul className={styles.dates}>
              {calendar.dates.map((date) => (
                <li key={date}>
                  <time dateTime={date}>{Number(date.slice(-2))}일</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.hint}>이번 달에 등록한 근무 불가일이 없습니다.</p>
          )}
        </section>
      )}
    </Panel>
  );
}
