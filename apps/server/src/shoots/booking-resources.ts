// 고객 홈과 설문, 직원 내부 메모에 필요한 예약 데이터만 조회합니다.
import { currentSurveyAnswers, DomainError } from '@manspick/domain';
import type {
  Actor,
  BookingAssignmentDTO,
  BookingNoteDTO,
  BookingOverviewDTO,
  BookingSurveyDTO,
  PackageDTO,
} from '@manspick/contracts';
import { bookingSchedule, customerScheduleDirector } from '../booking/schedule-options.ts';
import { first, rows } from '../database/statements.ts';
import { requiredText } from '../http/input.ts';
import type { Env } from '../runtime/env.ts';
import { hash } from '../security/crypto.ts';
import { customer, director, operator } from '../security/permissions.ts';
import { parseJSON } from '../shared/json.ts';
import { settingValue } from '../settings/values.ts';
import { accessibleShoot, customerJourneyPaymentState, scope } from './access.ts';
import { writeShootAction } from './actions.ts';
import { assignmentCandidates } from './assignment.ts';
import { shootDetail } from './queries.ts';

export async function assignBooking(
  env: Env,
  actor: Actor,
  bookingId: string,
  body: Record<string, unknown>,
  includeCandidates = false,
): Promise<BookingAssignmentDTO> {
  operator(actor);
  if (!Number.isSafeInteger(body.revision) || Number(body.revision) < 0)
    throw new DomainError('INVALID_REVISION', '배정할 촬영의 버전을 확인해주세요.');
  const directorId =
    body.directorId === undefined ? undefined : requiredText(body, 'directorId', 100);
  const csId = body.csId === undefined ? undefined : requiredText(body, 'csId', 100);
  const reason = requiredText(body, 'reason', 1000);
  const eventId = await hash(
    JSON.stringify(['assignment', actor.id, bookingId, body.revision, directorId, csId, reason]),
  );

  const read = () =>
    first<
      Pick<BookingAssignmentDTO, 'directorId' | 'directorName' | 'revision'> &
        BookingAssignmentDTO['event']
    >(
      env,
      `SELECT s.director_id AS directorId, d.name AS directorName, s.version AS revision,
    t.id,t.from_status AS "from",t.to_status AS "to",t.actor_name AS actorName,t.reason,t.created_at AS createdAt
    FROM timeline t JOIN shoots s ON s.id=t.shoot_id LEFT JOIN staff d ON d.id=s.director_id
    WHERE t.id=? AND s.id=?`,
      eventId,
      bookingId,
    );

  let row = await read();
  if (!row) {
    try {
      await writeShootAction(
        env,
        actor,
        bookingId,
        { type: 'assign_staff', revision: body.revision, directorId, csId, reason },
        eventId,
      );
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) throw error;
      row = await read();
      if (!row) throw error;
    }
    row ??= await read();
  }
  if (!row) throw new DomainError('NOT_FOUND', '배정 변경 기록을 찾을 수 없습니다.', 404);
  const { directorId: assignedDirectorId, directorName, revision, ...event } = row;
  return {
    directorId: assignedDirectorId,
    directorName,
    revision,
    event,
    ...(includeCandidates && {
      assignmentCandidates: await assignmentCandidates(
        env,
        await accessibleShoot(env, actor, bookingId),
      ),
    }),
  };
}

export async function confirmBooking(
  env: Env,
  actor: Actor,
  bookingId: string,
  body: Record<string, unknown>,
) {
  const option = requiredText(body, 'optionId', 100);
  const location = requiredText(body, 'location', 500);
  if (actor.kind !== 'staff' || actor.role !== 'director')
    throw new DomainError('FORBIDDEN', '배정된 디렉터만 일정을 확정할 수 있습니다.', 403);

  const matches = async () => {
    const shoot = await accessibleShoot(env, actor, bookingId);
    return (
      shoot.status !== 'cancelled' &&
      first(
        env,
        'SELECT 1 FROM booking_confirmations WHERE booking_id=? AND option_id=? AND location=? AND confirmed_by_staff_id=?',
        bookingId,
        option,
        location,
        actor.id,
      )
    );
  };

  if (!(await matches())) {
    if (body.previousOptionId !== undefined && !body.previousConfirmedAt)
      throw new DomainError('CONFIRMATION_CHANGED', '기존 확정 정보를 새로 불러와주세요.', 409);
    try {
      await writeShootAction(env, actor, bookingId, { ...body, type: 'confirm_schedule' });
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409 && (await matches()))) throw error;
    }
  }
  return shootDetail(env, actor, bookingId, false);
}

export async function bookingOverview(
  env: Env,
  actor: Actor,
  bookingId: string,
): Promise<BookingOverviewDTO> {
  customer(actor);
  const shoot = await accessibleShoot(env, actor, bookingId);
  const pack = parseJSON<Partial<PackageDTO>>(shoot.package_snapshot, {});
  const [schedule, progress, addons, notices, paymentInstructions] = await Promise.all([
    bookingSchedule(env, bookingId, customerScheduleDirector(shoot)),
    first<{
      pageDone: string | null;
      submittedAt: string | null;
      sharedAt: string | null;
      meetingPlace: string | null;
      channel: string | null;
    }>(
      env,
      `SELECT v.page_done_json AS pageDone,v.submitted_at AS submittedAt,p.shared_at AS sharedAt,
       json_extract(CASE WHEN json_valid(w.preparation_json) THEN w.preparation_json END,'$.location.meetingPlace') AS meetingPlace,
       (SELECT channel FROM payments WHERE shoot_id=s.id AND kind='base' LIMIT 1) AS channel
       FROM shoots s LEFT JOIN surveys v ON v.shoot_id=s.id LEFT JOIN shoot_plans p ON p.shoot_id=s.id
       LEFT JOIN shoot_workspace w ON w.shoot_id=s.id WHERE s.id=?`,
      bookingId,
    ),
    rows<BookingOverviewDTO['addons'][number]>(
      env,
      'SELECT item_id AS id,item_name AS name,quantity FROM order_items WHERE order_id=(SELECT order_id FROM bookings WHERE id=?) ORDER BY inclusion_type,item_id',
      bookingId,
    ),
    rows<NonNullable<BookingOverviewDTO['notices']>[number]>(
      env,
      'SELECT id,body,created_at AS createdAt FROM booking_notices WHERE booking_id=? ORDER BY created_at DESC,id DESC',
      bookingId,
    ),
    settingValue<BookingOverviewDTO['paymentInstructions']>(env, 'payment_instructions', null),
  ]);
  return {
    id: bookingId,
    revision: shoot.version,
    customerName: shoot.customer_name,
    status: shoot.status,
    startsAt: shoot.starts_at,
    directorName: shoot.director_name,
    paymentState: customerJourneyPaymentState(actor, shoot),
    totalAmount: shoot.total_amount,
    packageId: shoot.package_id,
    package: { name: pack.name ?? '', duration: pack.duration ?? 0 },
    addons,
    notices,
    paymentInstructions,
    timeOptions: schedule.timeOptions,
    confirmedSchedule: schedule.confirmation,
    payments: progress?.channel ? [{ kind: 'base', channel: progress.channel }] : [],
    survey: progress?.pageDone
      ? {
          pageDone: parseJSON<number[]>(progress.pageDone, []),
          submittedAt: progress.submittedAt,
          dueAt: shoot.survey_due_at,
        }
      : null,
    plan: progress?.sharedAt ? { sharedAt: progress.sharedAt } : null,
    preparation: progress?.meetingPlace
      ? { location: { meetingPlace: progress.meetingPlace } }
      : null,
  };
}

export async function bookingSurvey(
  env: Env,
  actor: Actor,
  bookingId: string,
): Promise<BookingSurveyDTO> {
  customer(actor);
  const access = scope(actor);
  const row = await first<{
    status: BookingSurveyDTO['status'];
    version: number;
    survey_due_at: string | null;
    answers_json: string | null;
    page_done_json: string | null;
    submitted_at: string | null;
    revision: number | null;
  }>(
    env,
    `SELECT s.status,s.version,s.survey_due_at,v.answers_json,v.page_done_json,v.submitted_at,v.revision
     FROM shoots s LEFT JOIN booking_surveys v ON v.booking_id=s.id WHERE s.id=? AND ${access.sql}`,
    bookingId,
    ...access.values,
  );
  if (!row) throw new DomainError('NOT_FOUND', '촬영을 찾을 수 없습니다.', 404);
  return {
    status: row.status,
    bookingRevision: row.version,
    survey: {
      answers: currentSurveyAnswers(parseJSON(row.answers_json, {})),
      pageDone: parseJSON(row.page_done_json, []),
      submittedAt: row.submitted_at,
      dueAt: row.survey_due_at,
      revision: row.revision ?? 0,
    },
  };
}

export async function saveBookingSurvey(
  env: Env,
  actor: Actor,
  bookingId: string,
  body: Record<string, unknown>,
  submit: boolean,
) {
  customer(actor);
  if (!Number.isSafeInteger(body.revision) || Number(body.revision) < 0)
    throw new DomainError('INVALID_REVISION', '설문 버전을 확인해주세요.');
  try {
    await writeShootAction(env, actor, bookingId, { ...body, type: 'save_survey', submit });
  } catch (error) {
    if (!(error instanceof DomainError && error.code === 'CONFLICT')) throw error;
  }
  const latest = await bookingSurvey(env, actor, bookingId);
  if (
    (submit && !latest.survey.submittedAt) ||
    JSON.stringify(latest.survey.answers) !==
      JSON.stringify(currentSurveyAnswers(body.answers as Record<string, unknown>)) ||
    JSON.stringify(latest.survey.pageDone) !==
      JSON.stringify([...new Set(body.pageDone as number[])])
  )
    throw new DomainError(
      'SURVEY_CHANGED',
      '다른 화면에서 설문이 변경됐습니다. 새로고침 후 확인해주세요.',
      409,
    );
  return latest;
}

export async function saveBookingNote(
  env: Env,
  actor: Actor,
  bookingId: string,
  key: string | null,
  body: Record<string, unknown>,
): Promise<BookingNoteDTO> {
  director(actor);
  await accessibleShoot(env, actor, bookingId);
  if (!key || !/^[A-Za-z0-9_-]{16,100}$/.test(key))
    throw new DomainError('INVALID_REQUEST_ID', '메모 저장 요청을 확인해주세요.');
  const text = requiredText(body, 'text', 4000);
  const noteId = await hash(JSON.stringify([actor.id, bookingId, key]));

  const read = () =>
    first<
      BookingNoteDTO['note'] & {
        from: BookingNoteDTO['event']['from'];
        to: BookingNoteDTO['event']['to'];
        eventAt: string;
        actorName: string;
        reason: string;
      }
    >(
      env,
      `SELECT n.id,n.text,n.created_at AS createdAt,s.name AS authorName,t.from_status AS "from",t.to_status AS "to",
    t.created_at AS eventAt,t.actor_name AS actorName,t.reason FROM notes n JOIN staff s ON s.id=n.author_id JOIN timeline t ON t.id=n.id
    WHERE n.id=? AND n.shoot_id=? AND n.author_id=?`,
      noteId,
      bookingId,
      actor.id,
    );

  let saved = await read();
  if (!saved) {
    try {
      await writeShootAction(env, actor, bookingId, { type: 'note', text }, noteId);
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) throw error;
      saved = await read();
      if (!saved) throw error;
    }
    saved ??= await read();
  }
  if (!saved || saved.text !== text)
    throw new DomainError('NOTE_CONFLICT', '같은 요청으로 다른 메모를 저장할 수 없습니다.', 409);
  const { from, to, eventAt, actorName, reason, ...note } = saved;
  return { note, event: { id: noteId, from, to, createdAt: eventAt, actorName, reason } };
}
