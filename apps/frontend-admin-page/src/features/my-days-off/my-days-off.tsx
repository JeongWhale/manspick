// 직원이 본인의 근무 불가 날짜를 월별로 확인하고 변경하는 화면입니다.
'use client';

import { useEffect, useState } from 'react';
import type { StaffDaysOffDTO } from '@manspick/contracts';
import { Button, DateCell, Loading, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { koreaDate } from '@manspick/domain';
import { api } from '@manspick/web/client';
import { SectionHeader } from '@manspick/design-system/patterns';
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
    <div className={styles.screen}>
      <SectionHeader
        heading="h2"
        title="근무 불가일"
        description="근무할 수 없는 날짜를 선택하세요. 선택 즉시 저장되며, 한 번 더 누르면 해제됩니다."
      />
      <Panel className={styles.calendar}>
        <header className={styles.header}>
          <Button
            variant="ghost"
            size="sm"
            aria-label="이전 달"
            disabled={saving}
            onClick={() => changeMonth(-1)}
          >
            <Icon name="solar/alt-arrow-down-linear" className={styles.previous} size={18} />
          </Button>
          <h2 aria-live="polite">
            {year}년 {monthNumber}월
          </h2>
          <Button
            variant="ghost"
            size="sm"
            aria-label="다음 달"
            disabled={saving}
            onClick={() => changeMonth(1)}
          >
            <Icon name="solar/alt-arrow-down-linear" className={styles.next} size={18} />
          </Button>
        </header>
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
          <>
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
                return (
                  <DateCell
                    key={date}
                    className={styles.day}
                    day={day}
                    today={date === today}
                    selected={selected}
                    disabled={saving}
                    aria-label={`${monthNumber}월 ${day}일 · ${selected ? '근무 불가일 해제' : '근무 불가일 등록'}`}
                    onClick={() => setDay(date, !selected)}
                  />
                );
              })}
            </div>
            <p className={styles.summary} role="status">
              {saving
                ? '저장 중…'
                : calendar.dates.length
                  ? `근무 불가일 · ${calendar.dates.map((date) => Number(date.slice(-2)) + '일').join(', ')}`
                  : '이번 달에 등록한 근무 불가일이 없습니다.'}
            </p>
          </>
        ) : (
          !error && <Loading />
        )}
      </Panel>
    </div>
  );
}
