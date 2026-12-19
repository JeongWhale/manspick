// 솔라피 전송 원장의 최근 알림톡 접수 결과를 읽기 전용으로 보여주는 대화상자입니다.
import { useState, type ComponentProps } from 'react';
import { Badge, Button, EmptyState, Loading, Notice } from '@manspick/design-system/components';
import { Dialog } from '@manspick/design-system/patterns';
import type {
  AlimtalkDeliveriesDTO,
  AlimtalkDeliveryDTO,
  AlimtalkDeliveryKind,
  AlimtalkDeliveryState,
} from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import styles from './settings-history.module.css';

const kinds: Readonly<Record<AlimtalkDeliveryKind, string>> = {
  staff_assignment: '직원 · 촬영 배정',
  staff_schedule_confirmed: '직원 · 일정 확정',
  booking_link: '고객 · 예약 링크',
  customer_message: '고객 · 안내',
  signup_code: '고객 · 가입 인증번호',
  other: '기타',
};

type Tone = ComponentProps<typeof Badge>['tone'];

const states: Readonly<Record<AlimtalkDeliveryState, { label: string; tone: Tone }>> = {
  submitting: { label: '접수 중', tone: 'blue' },
  accepted: { label: '접수 완료', tone: 'green' },
  retryable: { label: '재시도 대기', tone: 'amber' },
  unknown: { label: '결과 불명', tone: 'amber' },
  rejected: { label: '거절', tone: 'red' },
};

function title(item: AlimtalkDeliveryDTO) {
  const kind = kinds[item.kind];
  return item.templateTitle ? `${kind} · ${item.templateTitle}` : kind;
}

export function AlimtalkHistory() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AlimtalkDeliveryDTO[]>();
  const [error, setError] = useState('');

  async function load() {
    setOpen(true);
    setItems(undefined);
    setError('');
    try {
      setItems((await api<AlimtalkDeliveriesDTO>('/notifications/alimtalk-deliveries')).items);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={load}>
        알림톡 발송 이력
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="알림톡 발송 이력"
        description="최근 100건 · 솔라피 접수 결과를 확인합니다. 이 화면에서는 다시 보내거나 바꿀 수 없습니다."
      >
        {error ? (
          <Notice tone="error">
            {error}
            <Button variant="ghost" size="sm" onClick={load}>
              다시 불러오기
            </Button>
          </Notice>
        ) : !items ? (
          <Loading />
        ) : !items.length ? (
          <EmptyState title="발송 이력이 없습니다" />
        ) : (
          items.map((item) => (
            <article className={styles.entry} key={item.deliveryKey}>
              <strong>{title(item)}</strong>
              <span>
                {item.targetName ?? '대상 기록 없음'}
                {item.bookingId && ` · 예약 ${item.bookingId}`} · {dateTime(item.updatedAt)}
              </span>
              <div>
                <Badge tone={states[item.state].tone}>{states[item.state].label}</Badge>
                {item.code && <span> 코드 {item.code}</span>}
              </div>
            </article>
          ))
        )}
      </Dialog>
    </>
  );
}
