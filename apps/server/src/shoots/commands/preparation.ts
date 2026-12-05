// 고객 설문과 담당자의 촬영 설계를 검사하고 저장할 내용을 준비합니다.
import {
  canEditSurvey,
  currentSurveyAnswers,
  DomainError,
  statusInfo,
  surveyIssues,
} from '@manspick/domain';
import type { ShootStatus } from '@manspick/domain';
import { notification } from '../../activity/records.ts';
import { first, statement } from '../../database/statements.ts';
import { requiredText } from '../../http/input.ts';
import { staffInboxEvent } from '../../notifications/inbox-event.ts';
import { customer, director } from '../../security/permissions.ts';
import { customerJourneyPaymentState, scheduledStart } from '../access.ts';
import type { CommandContext, PreparedCommand } from './types.ts';

export async function preparePreparation(
  type: string,
  context: CommandContext,
): Promise<PreparedCommand | null> {
  const { env, actor, shoot, shootId, body, now } = context;
  const statements: D1PreparedStatement[] = [];
  let to: ShootStatus = context.shoot.status;
  let reason = '';
  let condition: PreparedCommand['condition'];

  switch (type) {
    case 'save_survey': {
      customer(actor);
      if (
        !canEditSurvey({
          paymentState: customerJourneyPaymentState(actor, shoot),
          status: shoot.status,
        })
      )
        throw new DomainError(
          'SURVEY_CLOSED',
          '결제 확인 후 촬영 준비 단계에서 작성할 수 있습니다.',
          409,
        );
      const existingSurvey = await first<{
        submitted_at: string | null;
        revision: number | null;
        answers_json: string | null;
        page_done_json: string | null;
        startsAt: string | null;
      }>(
        env,
        `SELECT v.submitted_at,v.revision,v.answers_json,v.page_done_json,${scheduledStart} AS startsAt
         FROM shoots s LEFT JOIN booking_surveys v ON v.booking_id=s.id WHERE s.id=?`,
        shootId,
      );
      if (existingSurvey?.submitted_at && shoot.survey_due_at && shoot.survey_due_at < now)
        throw new DomainError(
          'SURVEY_CLOSED',
          '설문 편집 기한이 지났습니다. 담당자에게 문의해주세요.',
          409,
        );
      const input = body.answers;
      const pageDone = body.pageDone;
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        !Array.isArray(pageDone) ||
        pageDone.some((page) => !Number.isInteger(page) || Number(page) < 1 || Number(page) > 4)
      )
        throw new DomainError('INVALID_SURVEY', '설문 입력을 확인해주세요.');
      const answers = currentSurveyAnswers(input as Record<string, unknown>);
      const pages = [...new Set(pageDone as number[])];
      if (body.submit === true) {
        if (pages.length !== 4)
          throw new DomainError('SURVEY_INCOMPLETE', '4개 페이지를 모두 작성해주세요.');
        const budgetNeeded = await first(
          env,
          "SELECT item_id FROM order_items WHERE order_id=(SELECT order_id FROM bookings WHERE id=?) AND item_id IN ('rental','outfit','shopping') AND quantity>0 LIMIT 1",
          shootId,
        );
        const facePhoto = await first(
          env,
          "SELECT id FROM uploads WHERE shoot_id=? AND kind='survey'",
          shootId,
        );
        const issue = surveyIssues(answers, {
          wardrobe: Boolean(budgetNeeded),
          hasFacePhoto: Boolean(facePhoto),
        })[0];
        if (issue) {
          const code =
            issue.field === 'facePhoto'
              ? 'FACE_PHOTO_REQUIRED'
              : issue.field === 'budget'
                ? 'BUDGET_REQUIRED'
                : 'SURVEY_INCOMPLETE';
          throw new DomainError(code, issue.message);
        }
        if (statusInfo(shoot.status).order < statusInfo('survey_submitted').order)
          to = 'survey_submitted';
      }
      if (body.revision !== undefined) {
        const sameAnswers =
          existingSurvey?.answers_json === JSON.stringify(answers) &&
          existingSurvey.page_done_json === JSON.stringify(pages);
        if (sameAnswers && (!body.submit || existingSurvey?.submitted_at)) return null;
        if (body.revision !== (existingSurvey?.revision ?? 0))
          throw new DomainError(
            'SURVEY_CHANGED',
            '다른 화면에서 설문이 변경됐습니다. 새로고침 후 확인해주세요.',
            409,
          );
        condition = {
          sql: 'COALESCE((SELECT revision FROM booking_surveys WHERE booking_id=?),0)=?',
          values: [shootId, existingSurvey?.revision ?? 0],
        };
      }
      statements.push(
        statement(
          env,
          'INSERT INTO booking_surveys(booking_id,answers_json,page_done_json,submitted_at,updated_at,revision) VALUES(?,?,?,?,?,1) ON CONFLICT(booking_id) DO UPDATE SET answers_json=excluded.answers_json,page_done_json=excluded.page_done_json,submitted_at=COALESCE(booking_surveys.submitted_at,excluded.submitted_at),updated_at=excluded.updated_at',
          shootId,
          JSON.stringify(answers),
          JSON.stringify(pages),
          body.submit === true ? now : null,
          now,
        ),
      );
      if (body.submit === true && !existingSurvey?.submitted_at && !existingSurvey?.startsAt) {
        statements.push(
          staffInboxEvent(
            env,
            shootId,
            'survey_submitted',
            '고객이 설문을 제출했습니다. 희망 일정을 확인하고 촬영 일정을 확정해주세요.',
          ),
        );
      }
      reason = body.submit === true ? '고객 설문 제출' : '설문 자동 저장';
      break;
    }
    case 'share_plan': {
      director(actor);
      const concept = requiredText(body, 'concept', 200);
      const outfits = requiredText(body, 'outfits', 4000);
      const note = typeof body.note === 'string' ? body.note.slice(0, 4000) : '';
      statements.push(
        statement(
          env,
          'INSERT INTO shoot_briefs(booking_id,concept,outfits,note,shared_at) VALUES(?,?,?,?,?) ON CONFLICT(booking_id) DO UPDATE SET concept=excluded.concept,outfits=excluded.outfits,note=excluded.note,shared_at=excluded.shared_at',
          shootId,
          concept,
          outfits,
          note,
          now,
        ),
      );
      if (shoot.starts_at && statusInfo(shoot.status).order < statusInfo('preparing').order)
        to = 'preparing';
      statements.push(
        notification(env, shootId, 'plan_shared', '촬영 설계가 공유되었습니다. · 외부 발송 없음'),
      );
      statements.push(
        statement(
          env,
          "UPDATE uploads SET visible=1 WHERE shoot_id=? AND kind='plan_ref'",
          shootId,
        ),
      );
      reason = '담당자가 촬영 설계 공유';
      break;
    }
    default:
      throw new DomainError('UNKNOWN_ACTION', '지원하지 않는 동작입니다.');
  }
  return { statements, to, reason, condition };
}
