// 일정 확인이 필요한 예약과 선택한 배정의 후보, 주간 시간표를 보여줍니다.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { datePlusDays, koreaDate } from '@manspick/domain';
import {
  Badge,
  Button,
  DateCell,
  EmptyState,
  Loading,
  Notice,
  Panel,
  Switch,
} from '@manspick/design-system/components';
import { Dialog, SelectField, SettingRow, Tabs, TextField } from '@manspick/design-system/patterns';
import { Icon } from '@manspick/design-system/icons';
import type { ScheduleDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import { PageHeading } from '../workspace/page-heading';
import { useShootDetail } from '../shoot-detail/use-shoot-detail';
import { AssignmentDialog } from '../shoot-detail/assignment-dialog';
import { shootHref } from '../workspace/model';
import { AssignmentList } from './assignment-list';
import styles from './schedule.module.css';

const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'short', timeZone: 'Asia/Seoul' });
const weekRange = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'Asia/Seoul',
});
const slotLabels = { held: '잠금', reserved: '예약', available: '가능', unavailable: '불가' };

function indexWeek(slots: ScheduleDTO['slots']) {
  const dates = new Set<string>();
  const directors = new Map<
    string,
    {
      byTime: Map<string, ScheduleDTO['slots'][number]>;
      shootIds: Set<string>;
    }
  >();
  for (const slot of slots) {
    dates.add(slot.date);
    let week = directors.get(slot.directorId);
    if (!week) {
      week = { byTime: new Map(), shootIds: new Set() };
      directors.set(slot.directorId, week);
    }
    const start = `${slot.date}T${slot.time}`;
    if (!week.byTime.has(start)) week.byTime.set(start, slot);
    if (slot.shootId) week.shootIds.add(slot.shootId);
  }
  return {
    days: [...dates].sort(),
    times: [...new Set(slots.map((slot) => slot.time))].sort(),
    directors,
  };
}

export function Schedule() {
  const today = koreaDate();
  const [week, setWeek] = useState(today);
  const [data, setData] = useState<ScheduleDTO>();
  const [error, setError] = useState('');
  const [list, setList] = useState('attention');
  const [selected, setSelected] = useState<string>();
  const [holiday, setHoliday] = useState(false);
  const [holidayError, setHolidayError] = useState('');
  const [selectedDay, setSelectedDay] = useState('');
  const [date, setDate] = useState('');
  const [director, setDirector] = useState('');
  const [unavailable, setUnavailable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api<ScheduleDTO>(`/schedule?week=${week}`)
      .then((value) => {
        if (active) {
          setData(value);
          setError('');
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [week, revision]);
  const attention = data?.attentionAssignments ?? [];
  const recent = data?.recentAssignments ?? [];
  const current = (list === 'attention' ? attention : recent).find(
    (shoot) => shoot.id === selected,
  );
  const { days, times, directors } = useMemo(() => indexWeek(data?.slots ?? []), [data]);
  const activeDay = days.includes(selectedDay) ? selectedDay : days[0];

  async function saveHoliday() {
    setBusy(true);
    setHolidayError('');
    try {
      await api('/settings/days-off', {
        method: 'POST',
        body: JSON.stringify({ type: 'day_off', directorId: director, date, unavailable }),
      });
      setHoliday(false);
      setRevision((value) => value + 1);
    } catch (cause) {
      setHolidayError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.screen}>
      <PageHeading
        title="디렉터 배정"
        description="일정 확인이 필요한 예약을 오래 기다린 순서로 확인하세요."
      />
      {error && (
        <Notice tone="error">
          {error}
          <Button size="sm" variant="ghost" onClick={() => setRevision((value) => value + 1)}>
            다시 불러오기
          </Button>
        </Notice>
      )}
      {!data ? (
        !error && <Loading />
      ) : (
        <div className={styles.layout}>
          <aside className={styles.sidebar} aria-label="배정 목록">
            <Tabs
              label="배정 목록"
              variant="flush"
              value={list}
              onValueChange={(next) => {
                if (next !== list) setSelected(undefined);
                setList(next);
              }}
              items={[
                {
                  value: 'attention',
                  label: `확인 필요 ${attention.length}건`,
                  shoots: attention,
                  empty: '확인이 필요한 예약이 없습니다',
                },
                {
                  value: 'recent',
                  label: '최근 배정',
                  shoots: recent,
                  empty: '최근 배정된 촬영이 없습니다',
                },
              ].map(({ value, label, shoots, empty }) => ({
                value,
                label,
                content: list === value && (
                  <AssignmentList
                    shoots={shoots}
                    empty={empty}
                    selected={current?.id}
                    onSelect={(id) => setSelected(id === selected ? undefined : id)}
                  />
                ),
              }))}
            />
          </aside>
          <div className={styles.content}>
            {current && (
              <div id="selected-assignment">
                <AssignmentResult
                  key={`${current.id}-${revision}`}
                  id={current.id}
                  operators={data.operators}
                  onSaved={() => setRevision((value) => value + 1)}
                />
              </div>
            )}
            <Panel className={styles.week} aria-labelledby="weekly-schedule-title">
              <div className={styles.weekHeading}>
                <h2 id="weekly-schedule-title">
                  <Icon name="calendar" size={18} />
                  주간 스케줄
                </h2>
                <div className={styles.weekActions}>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setHolidayError('');
                      setHoliday(true);
                    }}
                  >
                    휴무 · 불가 등록
                  </Button>
                  <div className={styles.weekNav}>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="이전 주"
                      onClick={() => setWeek(datePlusDays(week, -7))}
                    >
                      <Icon name="back" size={16} />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setWeek(koreaDate())}>
                      이번 주
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="다음 주"
                      onClick={() => setWeek(datePlusDays(week, 7))}
                    >
                      <Icon name="arrow" size={16} />
                    </Button>
                  </div>
                </div>
              </div>
              <div className={styles.weekInfo}>
                <p>
                  {weekRange.formatRange(
                    new Date(days[0] ?? week),
                    new Date(days.at(-1) ?? datePlusDays(week, 6)),
                  )}
                </p>
                <div className={styles.legend} aria-label="시간대 상태">
                  {[
                    ['available', '가능'],
                    ['reserved', '예약'],
                    ['unavailable', '불가 · 휴무'],
                    ['held', '잠금 (결제 대기)'],
                  ].map(([state, label]) => (
                    <span key={state}>
                      <i data-state={state} />
                      {label}
                    </span>
                  ))}
                </div>
              </div>
              {days.length ? (
                <>
                  <div className={styles.dayPicker} role="group" aria-label="조회 날짜">
                    {days.map((day) => (
                      <div key={day}>
                        <span aria-hidden="true">{weekday.format(new Date(day))}</span>
                        <DateCell
                          day={Number(day.slice(-2))}
                          aria-label={`${day} ${weekday.format(new Date(day))}요일`}
                          selected={day === activeDay}
                          today={day === today}
                          onClick={() => setSelectedDay(day)}
                        />
                      </div>
                    ))}
                  </div>
                  <table className={styles.matrix} aria-label="디렉터별 주간 시간표">
                    <thead>
                      <tr>
                        <th scope="col">디렉터</th>
                        {days.map((day) => (
                          <th scope="col" key={day} data-today={day === today}>
                            {Number(day.slice(5, 7))}/{Number(day.slice(-2))} (
                            {weekday.format(new Date(day))})
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.directors.map((person) => (
                        <tr key={person.id}>
                          <th className={styles.director} scope="row">
                            <strong>{person.name}</strong>
                            <span>이번 주 {directors.get(person.id)?.shootIds.size ?? 0}건</span>
                          </th>
                          {days.map((day) => (
                            <td key={day} data-visible={day === activeDay}>
                              <div className={styles.daySlots}>
                                {times.map((time) => {
                                  const slot = directors
                                    .get(person.id)
                                    ?.byTime.get(`${day}T${time}`);
                                  const label = slotLabels[slot?.state ?? 'unavailable'];
                                  return slot?.shootId ? (
                                    <Link
                                      key={time}
                                      href={shootHref(slot.shootId)}
                                      className={styles.slot}
                                      data-state={slot.state}
                                    >
                                      <span>{time}</span>
                                      <span>{label}</span>
                                    </Link>
                                  ) : (
                                    <div
                                      key={time}
                                      className={styles.slot}
                                      data-state={slot?.state ?? 'unavailable'}
                                    >
                                      <span>{time}</span>
                                      <span>{label}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : (
                <EmptyState title="이번 주에 표시할 시간대가 없습니다" />
              )}
            </Panel>
          </div>
        </div>
      )}
      <Dialog
        open={holiday}
        onOpenChange={setHoliday}
        title="디렉터 휴무 · 불가 등록"
        actions={
          <Button loading={busy} disabled={!date || !director} onClick={saveHoliday}>
            일정 저장
          </Button>
        }
      >
        <div className={styles.holidayForm}>
          {holidayError && <Notice tone="error">{holidayError}</Notice>}
          <SelectField
            label="디렉터"
            value={director}
            onValueChange={setDirector}
            options={[
              { value: '', label: '선택해주세요' },
              ...(data?.directors ?? []).map((person) => ({
                value: person.id,
                label: person.name,
              })),
            ]}
          />
          <TextField label="날짜" type="date" value={date} onValueChange={setDate} />
          <SettingRow
            label="휴무·예약 불가"
            description="끄고 저장하면 이 날짜의 휴무가 해제됩니다."
            actions={
              <Switch
                label="휴무·예약 불가"
                hideLabel
                checked={unavailable}
                onCheckedChange={setUnavailable}
              />
            }
          />
        </div>
      </Dialog>
    </div>
  );
}

function AssignmentResult({
  id,
  operators,
  onSaved,
}: {
  id: string;
  operators: ScheduleDTO['operators'];
  onSaved: () => void;
}) {
  const { shoot, busy, error, perform, reload, loading } = useShootDetail(id, true);
  if (error)
    return (
      <Notice tone="error">
        {error}{' '}
        <Button size="sm" variant="ghost" loading={loading} onClick={reload}>
          다시 불러오기
        </Button>
      </Notice>
    );
  if (!shoot) return <Loading />;
  return (
    <Panel className={styles.result}>
      <div className={styles.weekHeading}>
        <h2>
          <Icon name="solar/user-check-bold" size={18} />
          {shoot.customerName} · 자동 배정 결과
        </h2>
        <span>{dateTime(shoot.startsAt)}</span>
      </div>
      <ol className={styles.steps} aria-label="자동 배정 기준">
        <li>패키지·부가서비스 자격</li>
        <li>가능한 희망 일정</li>
        <li>입사일이 빠른 순</li>
      </ol>
      <div className={styles.tableWrap}>
        <table aria-label="자동 배정 후보">
          <thead>
            <tr>
              <th>디렉터</th>
              <th>패키지·부가서비스</th>
              <th>일정 가능 여부</th>
              <th>입사일</th>
              <th>결과</th>
            </tr>
          </thead>
          <tbody>
            {shoot.assignmentCandidates.map((candidate) => (
              <tr
                key={candidate.directorId}
                data-selected={candidate.directorId === shoot.directorId}
              >
                <th scope="row">{candidate.name}</th>
                <td data-label="패키지·부가서비스">
                  {candidate.skillEligible ? '가능' : '자격 미충족'}
                </td>
                <td data-label="일정 가능 여부">{candidate.available ? '가능' : '불가'}</td>
                <td data-label="입사일">{candidate.hiredOn ?? '미등록'}</td>
                <td data-label="결과">
                  {candidate.directorId === shoot.directorId ? (
                    <Badge tone="blue">배정됨</Badge>
                  ) : (
                    candidate.reason
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shoot.assignmentCandidates.length && (
          <p className={styles.noCandidates}>표시할 배정 후보가 없습니다.</p>
        )}
      </div>
      <div className={styles.resultActions}>
        <p>현재 자격과 근무 일정 기준입니다. 담당자를 변경하면 사유가 기록됩니다.</p>
        <div className={styles.actionButtons}>
          <AssignmentDialog
            shoot={shoot}
            busy={busy}
            perform={async (action) => {
              const saved = await perform(action);
              if (saved) onSaved();
              return saved;
            }}
            operators={operators}
          />
          <Link href={shootHref(shoot.id)} className="button button-primary">
            고객 상세 열기
          </Link>
        </div>
      </div>
    </Panel>
  );
}
