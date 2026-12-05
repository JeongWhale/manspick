// 촬영 목록과 상세 정보를 모으고 역할에 따라 개인정보와 업무 정보를 가립니다.
import {
  BOARD_STAGE_LABELS,
  currentSurveyAnswers,
  datePlusDays,
  koreaDate,
  statusInfo,
  statusInRange,
  STATUSES,
} from '@manspick/domain';
import type {
  Actor,
  PackageDTO,
  ShootBoardDTO,
  ShootBoardRowDTO,
  ShootDetail,
  ShootListPageDTO,
  ShootSummary,
  StaffFixtureAssignmentDTO,
} from '@manspick/contracts';
import { first, rows } from '../database/statements.ts';
import type { SqlValue } from '../database/statements.ts';
import { assetDTO, visibleAssets } from '../files/access.ts';
import { bookingSchedule, customerScheduleDirector } from '../booking/schedule-options.ts';
import { canSetStaffSchedule } from './staff-schedule.ts';
import { scheduledWork } from './scheduled-work.ts';
import type { UploadRow } from '../files/access.ts';
import type { Env } from '../runtime/env.ts';
import { displayContactPhone, maskPhone } from '../security/phone.ts';
import { operator } from '../security/permissions.ts';
import { parseJSON } from '../shared/json.ts';
import {
  accessibleShoot,
  customerJourneyPaymentState,
  scheduledStart,
  scope,
  SHOOT_SELECT,
} from './access.ts';
import type { ShootRow } from './access.ts';
import { workspaceDetail } from './workspace.ts';
import { assignmentCandidates } from './assignment.ts';
import { isBeforeShoot } from './before-shoot.ts';
import { staffFixtureActor } from '../security/staff-fixtures.ts';
import { bookingCreatedAt, shootTimelinePage } from './history.ts';
import {
  directorSchedulePage,
  scheduleCursor,
  schedulePriorities,
  type ScheduleOrderRow,
} from './director-schedule-order.ts';

// 체험 목록은 마이그레이션에 정의된 두 가상 예약의 공개 필드만 선택합니다.
function listSource(actor: Actor, mine = false) {
  if (!(staffFixtureActor in actor)) return { select: SHOOT_SELECT, access: scope(actor, mine) };
  return {
    select: "SELECT s.*,s.id||'-customer' AS booking_customer_id FROM staff_fixture_board s",
    access: {
      sql: `s.id IN (SELECT id FROM staff_fixture_board${mine ? ' WHERE director_id=?' : ''})`,
      values: mine ? [actor.id] : [],
    },
  };
}

export function summary(
  shoot: ShootRow & { fixture_confirmed_at?: string | null; fixture_assignment_version?: number },
  actor: Actor,
  boardStage: ShootBoardRowDTO['boardStage'],
  startsAt = shoot.starts_at,
): ShootSummary {
  const pack = parseJSON<PackageDTO>(shoot.package_snapshot, {} as PackageDTO);
  return {
    ...(staffFixtureActor in actor &&
      shoot.fixture_assignment_version !== undefined && {
        fixtureAssignment: {
          directorId: shoot.director_id === 'fixture-director' ? 'fixture-director' : null,
          confirmedAt: shoot.fixture_confirmed_at ?? null,
          version: shoot.fixture_assignment_version,
        } satisfies StaffFixtureAssignmentDTO,
      }),
    id: shoot.id,
    ...(actor.kind === 'staff' && { customerId: shoot.booking_customer_id }),
    customerName: shoot.customer_name,
    phoneMasked: maskPhone(shoot.phone),
    status: shoot.status,
    statusLabel: statusInfo(shoot.status).label,
    stage: boardStage ?? 0,
    boardStage,
    packageId: shoot.package_id,
    packageName: pack.name,
    addons: parseJSON<ShootSummary['addons']>(shoot.addons_json, []),
    totalAmount: shoot.total_amount,
    startsAt,
    directorName: shoot.director_name,
    paymentState: customerJourneyPaymentState(actor, shoot),
    pendingRequests: shoot.pending_requests,
    pendingNotifications: actor.kind === 'customer' ? 0 : shoot.pending_notifications,
    nextAction: shoot.pending_requests
      ? '요청 확인'
      : shoot.pending_notifications && actor.kind !== 'customer'
        ? '안내 발송 확인'
        : statusInfo(shoot.status).label,
  };
}

const listGroups = {
  today: "date(s.scheduled_at,'+09:00')=date('now','+09:00')",
  week: "date(s.scheduled_at,'+09:00') BETWEEN date('now','+09:00') AND date('now','+09:00','+6 days')",
  preparation: 's.board_stage IN (1,2)',
  complete: 's.board_stage IN (4,5,6)',
};

const packageName =
  "CASE WHEN json_valid(package_snapshot) THEN json_extract(package_snapshot,'$.name') END";

export async function listShoots(
  env: Env,
  actor: Actor,
  includeCancelled = false,
  {
    cursor,
    assignedOnly = false,
    mine = false,
    pageSize = 200,
    search = '',
    packageId,
    shootDate,
    includePackages = false,
    distinctCustomers = false,
    group,
  }: {
    cursor?: string;
    assignedOnly?: boolean;
    mine?: boolean;
    pageSize?: number;
    search?: string;
    packageId?: string;
    shootDate?: string;
    includePackages?: boolean;
    distinctCustomers?: boolean;
    group?: string;
  } = {},
) {
  const { select, access } = listSource(actor, mine);
  const decoded = parseJSON<unknown>(cursor, null);
  const after =
    Array.isArray(decoded) &&
    decoded.length === 2 &&
    typeof decoded[0] === 'string' &&
    typeof decoded[1] === 'string'
      ? (decoded as [string, string])
      : undefined;
  pageSize = Number.isInteger(pageSize) ? Math.min(200, Math.max(1, pageSize)) : 200;
  const constraints = [access.sql];
  if (!includeCancelled) constraints.push("s.status!='cancelled'");
  if (assignedOnly) constraints.push('s.director_id IS NOT NULL');
  const listSelect = `SELECT s.* FROM (
    SELECT scheduled.*, ${boardStageSql("date('now','+09:00')")} AS board_stage
    FROM (SELECT s.*,${scheduledStart} AS scheduled_at FROM (${select}) s) scheduled
  ) s`;
  const scoped = `(${listSelect} WHERE ${constraints.join(' AND ')}) s`;
  const terms: string[] = [];
  const values: SqlValue[] = [...access.values];
  const query = search.trim().slice(0, 200);
  if (query) {
    terms.push('(instr(lower(s.customer_name),lower(?))>0 OR substr(s.phone,-4)=?)');
    values.push(query, query);
  }
  if (packageId) {
    terms.push('s.package_id=?');
    values.push(packageId);
  }
  if (shootDate) {
    terms.push("date(s.scheduled_at,'+09:00')=?");
    values.push(shootDate);
  }
  const packages = includePackages
    ? await rows<{ id: string; name: string }>(
        env,
        `SELECT package_id AS id,COALESCE(MAX(${packageName}),package_id) AS name
         FROM ${scoped} GROUP BY package_id ORDER BY name,id`,
        ...access.values,
      )
    : undefined;
  const groupCounts = group
    ? await first<NonNullable<ShootListPageDTO['groupCounts']>>(
        env,
        `SELECT ${Object.entries(listGroups)
          .map(([key, condition]) => `COUNT(*) FILTER(WHERE ${condition}) AS ${key}`)
          .join(',')}
     FROM ${scoped} WHERE ${terms.join(' AND ') || '1=1'}`,
        ...values,
      )
    : null;
  if (group && Object.hasOwn(listGroups, group))
    terms.push(listGroups[group as keyof typeof listGroups]);
  const matches = `FROM ${scoped} WHERE ${terms.join(' AND ') || '1=1'}`;
  const schedule =
    mine && group && actor.kind === 'staff' && !distinctCustomers
      ? directorSchedulePage(matches, decoded)
      : undefined;
  const order = 'ORDER BY s.created_at DESC,s.id DESC';
  const page = `${after ? 'AND (s.created_at,s.id)<(?,?)' : ''} ${order} LIMIT ?`;
  let pageQuery = `SELECT s.* ${matches} ${page}`;
  if (distinctCustomers) {
    // 검색 조건을 만족하는 최신 예약을 먼저 골라야 다음 페이지에 같은 고객이 다시 나오지 않습니다.
    const ranked = `SELECT s.id,s.created_at,
      ROW_NUMBER() OVER (PARTITION BY s.booking_customer_id ${order}) AS customer_rank ${matches}`;
    const customerPage = `SELECT s.id FROM (${ranked}) s WHERE s.customer_rank=1 ${page}`;
    pageQuery = `${listSelect} WHERE s.id IN (${customerPage}) ${order}`;
  }
  const shoots = await rows<
    ShootRow &
      ScheduleOrderRow & {
        scheduled_at: string | null;
        board_stage: ShootBoardRowDTO['boardStage'];
      }
  >(env, schedule?.sql ?? pageQuery, ...values, ...(schedule?.after ?? after ?? []), pageSize + 1);
  const list = shoots.slice(0, pageSize).map((shoot) => ({
    ...summary(shoot, actor, shoot.board_stage, shoot.scheduled_at),
    ...(schedule && {
      schedulePriority: schedulePriorities[shoot.priority_rank],
      createdAt: shoot.received_at,
    }),
  }));
  const last = shoots[pageSize - 1];
  return {
    shoots: list,
    ...(packages && { packages }),
    ...(groupCounts && { groupCounts }),
    ...(shoots.length > pageSize && last
      ? { nextCursor: JSON.stringify(schedule ? scheduleCursor(last) : [last.created_at, last.id]) }
      : {}),
    counts: {
      total: list.length,
      paymentPending: list.filter((s) => s.paymentState === 'pending').length,
      preparation: list.filter((s) => s.stage === 1 || s.stage === 2).length,
      requests: list.reduce((sum, s) => sum + s.pendingRequests, 0),
      pendingTemplates: list.reduce((sum, s) => sum + s.pendingNotifications, 0),
      depositRequests:
        (
          await first<{ n: number }>(
            env,
            `SELECT COUNT(*) AS n FROM requests q JOIN shoots s ON s.id=q.shoot_id WHERE ${access.sql} AND q.type='deposit' AND q.state IN ('new','processing')`,
            ...access.values,
          )
        )?.n ?? 0,
    },
  };
}

function boardStageSql(todaySql = '?') {
  const milestones = STATUSES.filter(({ stage }) => stage !== null)
    .map(({ id, stage }) => `WHEN status='${id}' THEN ${stage}`)
    .join(' ');
  return `CASE WHEN status='cancelled' THEN NULL
  ${milestones}
  WHEN payment_state!='confirmed' THEN NULL
  WHEN scheduled_at IS NULL THEN 1
  WHEN date(scheduled_at,'+09:00')=${todaySql} THEN 3
  ELSE 2 END`;
}

export async function listBoardShoots(
  env: Env,
  actor: Actor,
  filters: URLSearchParams,
  now = new Date(),
): Promise<ShootBoardDTO> {
  operator(actor);
  const { select, access } = listSource(actor);
  const includeCancelled = filters.get('includeCancelled') === 'true';
  const kanban = filters.get('kanban') === 'true';
  const scopedShoots = `${select} WHERE ${access.sql}${includeCancelled ? '' : " AND s.status!='cancelled'"}`;
  const accessible = `WITH scoped AS (${scopedShoots}), scheduled AS (
    SELECT s.*,${scheduledStart} AS scheduled_at FROM scoped s
  ), accessible AS (
    SELECT scheduled.*, ${boardStageSql()} AS board_stage FROM scheduled
  )`;
  const terms: string[] = [];
  const values: SqlValue[] = [];
  const today = koreaDate(now);
  const todayStart = `${today}T00:00:00+09:00`;
  const tomorrowStart = `${datePlusDays(today, 1)}T00:00:00+09:00`;
  const dateFilter = 'julianday(starts_at)>=julianday(?) AND julianday(starts_at)<julianday(?)';
  if (kanban) terms.push('board_stage IS NOT NULL');

  for (const [field, column] of [
    ['packageId', 'package_id'],
    ['director', 'director_name'],
  ] as const) {
    const value = filters.get(field);
    if (value && value !== 'all') {
      terms.push(`${column}=?`);
      values.push(value);
    }
  }
  const addon = filters.get('addonId');
  if (addon) {
    terms.push('EXISTS(SELECT 1 FROM shoot_addons WHERE shoot_id=accessible.id AND addon_id=?)');
    values.push(addon);
  }
  const search = filters.get('search')?.trim().toLowerCase().slice(0, 200);
  if (search) {
    const statusLabels = STATUSES.map(
      ({ id, label }) => `WHEN '${id}' THEN '${label.replaceAll("'", "''")}'`,
    ).join(' ');
    const phoneMasked =
      "CASE WHEN phone<>'' THEN substr(phone,1,3)||'-****-'||substr(phone,-4) ELSE '' END";
    terms.push(
      `instr(lower(customer_name||' '||COALESCE(${packageName},'')||' '||(CASE status ${statusLabels} ELSE '취소' END)||' '||(${phoneMasked})),?)>0`,
    );
    values.push(search);
  }
  const dateScope = filters.get('scope');
  if (dateScope === 'today' || dateScope === 'week') {
    terms.push(dateFilter);
    values.push(
      todayStart,
      dateScope === 'today' ? tomorrowStart : `${datePlusDays(today, 7)}T00:00:00+09:00`,
    );
  }
  if (dateScope === 'payment') terms.push("payment_state='pending'");
  if (dateScope === 'deposit')
    terms.push(
      "EXISTS(SELECT 1 FROM requests q WHERE q.shoot_id=accessible.id AND q.type='deposit' AND q.state IN ('new','processing'))",
    );
  if (filters.get('pending') === 'true') terms.push('pending_notifications>0');
  if (filters.get('requests') === 'true') terms.push('pending_requests>0');
  const where = terms.join(' AND ') || '1=1';
  const stageCounts = BOARD_STAGE_LABELS.map(
    (_, index) => `COUNT(*) FILTER(WHERE matches AND board_stage=${index + 1})`,
  );

  const [counts, facetRows] = await Promise.all([
    first<ShootBoardDTO['counts'] & { totalMatches: number; stageTotals: string }>(
      env,
      `${accessible}, matches AS (SELECT *,(${where}) AS matches FROM accessible)
      SELECT COUNT(*) AS total, COUNT(*) FILTER(WHERE matches) AS totalMatches,
      json_array(${stageCounts.join(',')}) AS stageTotals,
      COUNT(*) FILTER(WHERE ${dateFilter}) AS today,
      COALESCE(SUM(pending_requests),0) AS requests,
      COALESCE(SUM(pending_notifications),0) AS pendingTemplates,
      COUNT(*) FILTER(WHERE pending_notifications>0) AS pendingTemplateShoots,
      (SELECT COUNT(*) FROM requests q JOIN accessible a ON a.id=q.shoot_id
        WHERE q.type='deposit' AND q.state IN ('new','processing')) AS depositRequests
      FROM matches`,
      ...access.values,
      today,
      ...values,
      todayStart,
      tomorrowStart,
    ),
    rows<{ kind: keyof ShootBoardDTO['facets']; id: string; name: string }>(
      env,
      `WITH accessible AS (${scopedShoots})
      SELECT 'packages' AS kind,package_id AS id,COALESCE(MAX(${packageName}),package_id) AS name FROM accessible GROUP BY package_id
      UNION ALL SELECT 'addons',a.addon_id,MAX(a.name) FROM accessible s JOIN shoot_addons a ON a.shoot_id=s.id GROUP BY a.addon_id
      UNION ALL SELECT DISTINCT 'directors',director_name,director_name FROM accessible WHERE director_name IS NOT NULL
      ORDER BY name,id`,
      ...access.values,
    ),
  ]);
  const {
    totalMatches = 0,
    stageTotals = '[]',
    ...metrics
  } = counts ?? {
    total: 0,
    today: 0,
    requests: 0,
    pendingTemplates: 0,
    pendingTemplateShoots: 0,
    depositRequests: 0,
  };
  const pageSize = 50;
  const requestedPage = Number(filters.get('page'));
  const page = Math.max(
    1,
    Math.min(
      Number.isSafeInteger(requestedPage) ? requestedPage : 1,
      Math.ceil(totalMatches / pageSize),
    ),
  );
  // 한 페이지에 여러 단계의 우선 카드를 함께 보여 주고 다음 페이지에서도 단계별 순서를 잇습니다.
  const orderBy = kanban
    ? `ROW_NUMBER() OVER (PARTITION BY board_stage ORDER BY
        julianday(CASE WHEN board_stage=1 THEN COALESCE(
          (SELECT b.created_at FROM bookings b WHERE b.id=accessible.id),created_at
        ) ELSE scheduled_at END) ASC NULLS LAST,
        CASE WHEN board_stage=3 THEN customer_name END COLLATE NOCASE,
        id),board_stage`
    : 'COALESCE(julianday(starts_at),julianday(created_at)) DESC,id DESC';
  const shoots = await rows<
    ShootRow & {
      board_stage: ShootBoardRowDTO['boardStage'];
      scheduled_at: string | null;
      profile_submitted: number;
    }
  >(
    env,
    `${accessible} SELECT accessible.*,
      EXISTS(SELECT 1 FROM booking_surveys survey
        WHERE survey.booking_id=accessible.id AND survey.submitted_at IS NOT NULL) AS profile_submitted
    FROM accessible WHERE ${where}
    ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    ...access.values,
    today,
    ...values,
    pageSize,
    (page - 1) * pageSize,
  );
  const facets: ShootBoardDTO['facets'] = {
    packages: [],
    addons: [],
    directors: [],
  };
  for (const { kind, id, name } of facetRows) {
    if (kind === 'packages' || kind === 'addons') facets[kind].push({ id, name });
    else facets[kind].push(name);
  }
  return {
    shoots: shoots.map((shoot) => ({
      ...summary(shoot, actor, shoot.board_stage, kanban ? shoot.scheduled_at : shoot.starts_at),
      boardStage: shoot.board_stage,
      profileSubmitted: Boolean(shoot.profile_submitted),
    })),
    page,
    pageSize,
    totalMatches,
    matchesByStage: parseJSON<number[]>(stageTotals, []),
    counts: metrics,
    facets,
  };
}

export async function shootDetail(
  env: Env,
  actor: Actor,
  shootId: string,
  includeAssignmentCandidates = true,
): Promise<ShootDetail> {
  const shoot = await accessibleShoot(env, actor, shootId);
  const customer = actor.kind === 'customer';
  const [
    addons,
    survey,
    plan,
    uploads,
    requests,
    payments,
    timelinePage,
    booking,
    notes,
    tasks,
    notices,
    campaigns,
  ] = await Promise.all([
    rows<{ id: string; name: string; quantity: number; unitPrice: number }>(
      env,
      'SELECT item_id AS id,item_name AS name,quantity,unit_price_krw AS unitPrice FROM order_items WHERE order_id=(SELECT order_id FROM bookings WHERE id=?) ORDER BY inclusion_type,item_id',
      shootId,
    ),
    first<{
      answers_json: string;
      page_done_json: string;
      submitted_at: string | null;
      revision: number;
    }>(
      env,
      'SELECT answers_json,page_done_json,submitted_at,revision FROM booking_surveys WHERE booking_id=?',
      shootId,
    ),
    first<{ concept: string; outfits: string; note: string; sharedAt: string }>(
      env,
      'SELECT concept,outfits,note,shared_at AS sharedAt FROM shoot_plans WHERE shoot_id=?',
      shootId,
    ),
    rows<UploadRow>(
      env,
      "SELECT u.*,s.name AS uploaded_by_name FROM uploads u LEFT JOIN staff s ON u.kind='internal_photo' AND s.id=u.uploaded_by WHERE u.shoot_id=? ORDER BY u.created_at DESC",
      shootId,
    ),
    rows<{ id: string; type: string; state: string; message: string | null; createdAt: string }>(
      env,
      "SELECT id,type,state,message,created_at AS createdAt FROM requests WHERE shoot_id=? AND type='deposit' ORDER BY created_at DESC",
      shootId,
    ),
    rows<{
      id: string;
      kind: string;
      channel: string;
      amount: number;
      state: string;
      heldUntil: string | null;
      confirmedAt: string | null;
      depositor: string | null;
    }>(
      env,
      `SELECT p.id,p.kind,p.channel,p.amount,p.state,p.held_until AS heldUntil,p.confirmed_at AS confirmedAt,
           COALESCE((SELECT d.reported_depositor FROM deposit_reports d JOIN requests r ON r.id=d.request_id
             WHERE d.payment_id=p.id ORDER BY r.created_at DESC,r.rowid DESC LIMIT 1),p.depositor) AS depositor
           FROM payments p WHERE p.shoot_id=?`,
      shootId,
    ),
    shootTimelinePage(env, shoot, null, customer ? 100 : 5),
    first<{
      boardStage: ShootBoardRowDTO['boardStage'];
      startsAt: string | null;
      createdAt: string;
    }>(
      env,
      `SELECT ${boardStageSql()} AS boardStage, scheduled_at AS startsAt, createdAt FROM (
         SELECT s.status,? AS payment_state,${scheduledStart} AS scheduled_at,${bookingCreatedAt} AS createdAt
         FROM shoots s LEFT JOIN bookings b ON b.id=s.id WHERE s.id=?
       )`,
      koreaDate(new Date()),
      shoot.payment_state,
      shootId,
    ),
    customer
      ? Promise.resolve([])
      : rows<{ id: string; text: string; createdAt: string; authorName: string }>(
          env,
          'SELECT n.id,n.text,n.created_at AS createdAt,s.name AS authorName FROM notes n JOIN staff s ON s.id=n.author_id WHERE n.shoot_id=? ORDER BY n.created_at DESC',
          shootId,
        ),
    customer
      ? []
      : rows<NonNullable<ShootDetail['tasks']>[number]>(
          env,
          'SELECT t.id,t.title,s.name AS assignee,t.completed_at AS completedAt FROM booking_tasks t LEFT JOIN staff s ON s.id=t.assigned_to_staff_id WHERE t.booking_id=? ORDER BY t.created_at,t.id',
          shootId,
        ),
    rows<NonNullable<ShootDetail['notices']>[number]>(
      env,
      'SELECT id,body,created_at AS createdAt FROM booking_notices WHERE booking_id=? ORDER BY created_at DESC,id DESC',
      shootId,
    ),
    customer
      ? []
      : rows<NonNullable<ShootDetail['campaigns']>[number]>(
          env,
          'SELECT c.id,c.name,e.id IS NOT NULL AS entered FROM campaigns c LEFT JOIN campaign_entries e ON e.campaign_id=c.id AND e.booking_id=? WHERE c.active=1 OR e.id IS NOT NULL ORDER BY c.name',
          shootId,
        ),
  ]);
  const allowedUploads = visibleAssets(actor, shootId, uploads);
  const allAnswers = currentSurveyAnswers(parseJSON(survey?.answers_json, {}));
  const pack = parseJSON<PackageDTO>(shoot.package_snapshot, {} as PackageDTO);
  const schedule = await bookingSchedule(
    env,
    shootId,
    customer
      ? customerScheduleDirector(shoot)
      : actor.kind === 'staff' && actor.role === 'director' && actor.id === shoot.director_id
        ? actor.id
        : undefined,
  );
  const capabilities = customer
    ? ['save_survey', 'request_deposit', 'mark_preparation_read', 'confirm_preparation']
    : [
        ...(!schedule.timeOptions.length || schedule.confirmation ? scheduledWork : []),
        'change_status',
        'note',
        'add_task',
        'complete_task',
        'confirm_payment',
        'resolve_request',
        'cancel',
        'release_hold',
        ...(booking && isBeforeShoot(shoot.status, booking.startsAt) ? ['assign_staff'] : []),
        'enter_campaign',
      ];
  return {
    ...summary(
      shoot,
      actor,
      booking?.boardStage ?? null,
      !customer && booking ? booking.startsAt : shoot.starts_at,
    ),
    ...(actor.kind === 'staff' && { phone: displayContactPhone(shoot.phone) }),
    createdAt: booking?.createdAt ?? shoot.created_at,
    tasks,
    revision: shoot.version,
    notices,
    campaigns,
    timeOptions: schedule.timeOptions,
    confirmedSchedule: schedule.confirmation,
    ...(await workspaceDetail(env, actor, shoot)),
    assignmentCandidates:
      includeAssignmentCandidates && capabilities.includes('assign_staff')
        ? await assignmentCandidates(env, shoot)
        : [],
    package: pack,
    addons,
    survey: survey
      ? {
          answers: allAnswers,
          revision: survey.revision,
          pageDone: parseJSON<number[]>(survey.page_done_json, []),
          submittedAt: survey.submitted_at,
          dueAt: shoot.survey_due_at,
        }
      : null,
    plan: !plan
      ? null
      : {
          ...plan,
          referenceImages: allowedUploads
            .filter((upload) => upload.kind === 'plan_ref')
            .map((upload) => assetDTO(upload)),
        },
    uploads: allowedUploads.map(assetDTO),
    requests,
    payments,
    timeline: customer
      ? timelinePage.items.map((item) => ({
          ...item,
          actorName: '맨즈픽',
          reason: item.to ? statusInfo(item.to).label : '진행 정보가 업데이트되었습니다.',
        }))
      : timelinePage.items,
    ...(!customer && timelinePage.nextCursor && { timelineNextCursor: timelinePage.nextCursor }),
    notes,
    capabilities:
      shoot.status === 'cancelled'
        ? []
        : [
            ...(canSetStaffSchedule(
              actor,
              shoot,
              booking ? booking.startsAt : shoot.starts_at,
              Boolean(survey?.submitted_at),
            )
              ? ['set_staff_schedule']
              : []),
            ...capabilities,
            ...(actor.kind === 'staff' &&
            actor.role === 'director' &&
            actor.id === shoot.director_id &&
            schedule.timeOptions.length &&
            survey?.submitted_at &&
            statusInRange(shoot.status, 'new_inquiry', 'shoot_day')
              ? ['confirm_schedule']
              : []),
          ],
    outfitPhotosRequired: 0,
    outfitDueAt: shoot.outfit_due_at,
    holdExpiresAt:
      payments.find((payment) => payment.kind === 'base' && payment.state === 'pending')
        ?.heldUntil ?? null,
  };
}
