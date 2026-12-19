// 솔라피 전송 원장을 바꾸지 않고 최근 접수 결과와 업무 대상만 관리자에게 보여줍니다.
import type { Actor, AlimtalkDeliveriesDTO, AlimtalkDeliveryDTO } from '@manspick/contracts';
import { rows } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { administrator } from '../security/permissions.ts';

const LIMIT = 100;

interface DeliveryRow {
  deliveryKey: string;
  state: AlimtalkDeliveryDTO['state'];
  code: string | null;
  updatedAt: number;
  staffKind: string | null;
  staffName: string | null;
  staffBookingId: string | null;
  templateTitle: string | null;
  messageBookingId: string | null;
  messageCustomer: string | null;
  linkBookingId: string | null;
  linkCustomer: string | null;
}

// 발송 키의 접두사가 업무 종류를 정합니다. 키 형식은 각 발송 경로의 deliveryKey와 같습니다.
function deliveryKind(row: DeliveryRow): AlimtalkDeliveryDTO['kind'] {
  const key = row.deliveryKey;
  if (key.startsWith('staff:'))
    return row.staffKind === 'schedule_confirmed'
      ? 'staff_schedule_confirmed'
      : row.staffKind === 'assignment'
        ? 'staff_assignment'
        : 'other';
  if (key.startsWith('booking-link:')) return 'booking_link';
  if (key.startsWith('customer:')) return 'customer_message';
  if (key.startsWith('signup-code:')) return 'signup_code';
  return 'other';
}

export async function alimtalkDeliveries(env: Env, actor: Actor): Promise<AlimtalkDeliveriesDTO> {
  administrator(actor);
  // 체험 영역은 외부 발송을 하지 않으며 원장 사본도 두지 않습니다.
  if (env.STAFF_WORKSPACE) return { items: [] };
  const items = await rows<DeliveryRow>(
    env,
    `SELECT d.delivery_key AS deliveryKey,d.state,d.code,d.updated_at AS updatedAt,
       n.kind AS staffKind,st.name AS staffName,n.booking_id AS staffBookingId,
       t.title AS templateTitle,k.shoot_id AS messageBookingId,mc.name AS messageCustomer,
       ls.id AS linkBookingId,lc.name AS linkCustomer
     FROM (SELECT * FROM solapi_deliveries ORDER BY updated_at DESC,delivery_key DESC LIMIT ?) d
     LEFT JOIN staff_notifications n ON d.delivery_key LIKE 'staff:%' AND n.id=substr(d.delivery_key,7)
     LEFT JOIN staff st ON st.id=n.staff_id
     LEFT JOIN shoot_kakao_messages k ON k.id=d.delivery_key
     LEFT JOIN message_templates t ON t.key=k.template_key
     LEFT JOIN shoots ms ON ms.id=k.shoot_id
     LEFT JOIN customers mc ON mc.id=ms.customer_id
     LEFT JOIN shoots ls ON d.delivery_key LIKE 'booking-link:%' AND ls.id=substr(d.delivery_key,14)
     LEFT JOIN customers lc ON lc.id=ls.customer_id
     ORDER BY d.updated_at DESC,d.delivery_key DESC`,
    LIMIT,
  );
  return {
    items: items.map((row) => ({
      deliveryKey: row.deliveryKey,
      kind: deliveryKind(row),
      templateTitle: row.templateTitle,
      targetName: row.staffName ?? row.messageCustomer ?? row.linkCustomer,
      bookingId: row.staffBookingId ?? row.messageBookingId ?? row.linkBookingId,
      state: row.state,
      code: row.code,
      updatedAt: new Date(row.updatedAt).toISOString(),
    })),
  };
}
