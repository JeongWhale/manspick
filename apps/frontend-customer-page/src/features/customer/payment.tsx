// 결제 상태와 예약한 촬영 내역을 보여줍니다.
'use client';

import { useState } from 'react';
import { Button, Notice } from '@manspick/design-system/components';
import { InfoRow, SummaryCard } from '@manspick/design-system/patterns';
import { dateTime, money } from '@manspick/web/format';
import { statusInRange } from '@manspick/domain';
import type { ShootDetail } from '@manspick/contracts';
import { SceneFooter } from '../shell';
import { packageSummary, prepaidPlatform, shootDate } from './presentation';
import type { CustomerScene } from './journey';
import layout from '../shell/customer-shell.module.css';
import styles from './customer.module.css';

export function PaymentView({
  shoot,
  busy,
  onHelp,
  onNavigate,
  onRefresh,
  refreshing,
}: {
  shoot: ShootDetail;
  busy: boolean;
  onHelp: () => void;
  onNavigate: (scene: CustomerScene) => void;
  onRefresh: () => Promise<void>;
  refreshing: boolean;
}) {
  const [copyMessage, setCopyMessage] = useState('');
  const channel = shoot.payments.find((payment) => payment.kind === 'base')?.channel;
  const platform = prepaidPlatform(channel);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage('복사했어요.');
    } catch {
      setCopyMessage('복사하지 못했어요. 내용을 직접 선택해 복사해주세요.');
    }
  }

  if (shoot.status === 'cancelled') {
    return (
      <>
        <h1>취소된 촬영이에요</h1>
        <Notice>예약 변경과 결제 내역은 담당자에게 확인해주세요.</Notice>
        <SceneFooter>
          <Button fullWidth onClick={() => onNavigate('home')}>
            나의 촬영 홈으로
          </Button>
        </SceneFooter>
      </>
    );
  }

  if (shoot.paymentState === 'confirmed') {
    const needsSurvey =
      !shoot.survey?.submittedAt && statusInRange(shoot.status, 'new_inquiry', 'shoot_day');
    return (
      <>
        <header className={layout.stack}>
          <h1>{platform ? `${platform}에서 결제한 예약이에요` : '결제가 확인됐어요'}</h1>
          <p>
            {needsSurvey
              ? '설문을 작성하면 담당 디렉터가 희망 일정 중 하나를 확정해요.'
              : '나의 촬영 홈에서 다음 진행상태를 확인해주세요.'}
          </p>
        </header>
        <Notice tone="success">
          {platform ? '외부 플랫폼 결제 · 예약 완료' : '결제 확인 완료'}
        </Notice>
        <SummaryCard
          label="예약한 촬영"
          value={
            <>
              {shootDate(shoot.startsAt, true)}
              <br />
              {packageSummary(shoot)}
            </>
          }
        />
        <InfoRow
          label={platform ? '예약한 촬영 금액' : '확인된 결제 금액'}
          value={money(shoot.totalAmount)}
        />
        <SceneFooter>
          {needsSurvey && (
            <Button fullWidth onClick={() => onNavigate('survey')}>
              {shoot.survey?.pageDone.length ? '내 정보 이어서 작성하기' : '내 정보 작성하기'}
            </Button>
          )}
          <Button
            variant={needsSurvey ? 'secondary' : 'primary'}
            fullWidth
            onClick={() => onNavigate('home')}
          >
            나의 촬영 홈으로
          </Button>
        </SceneFooter>
      </>
    );
  }

  return (
    <>
      <header className={layout.stack}>
        <h1>결제 확인을 기다리고 있어요</h1>
        <p>
          {platform
            ? `${platform}에서 결제하신 내역을 직원이 확인하고 있어요.`
            : '직원이 기존 결제 내역을 확인하고 있어요.'}
        </p>
      </header>
      <SummaryCard
        className={styles.paymentCard}
        label="예약한 촬영"
        value={
          <>
            {dateTime(shoot.startsAt)}
            <br />
            {packageSummary(shoot)}
          </>
        }
        action={
          <button className={styles.textAction} onClick={onHelp}>
            일정 변경
          </button>
        }
      />
      {(platform || channel === 'pg') && (
        <SummaryCard
          className={styles.paymentCard}
          label="결제 경로"
          value={platform ?? '자사몰 테스트 주문'}
        />
      )}
      <SummaryCard
        className={styles.paymentCard}
        label="촬영 금액"
        value={money(shoot.totalAmount)}
        action={
          <button className={styles.textAction} onClick={() => copy(String(shoot.totalAmount))}>
            복사
          </button>
        }
      />
      {copyMessage && (
        <p className={layout.small} role="status">
          {copyMessage}
        </p>
      )}
      <SceneFooter>
        <Button fullWidth loading={refreshing} disabled={busy} onClick={() => void onRefresh()}>
          결제 확인 상태 새로고침
        </Button>
      </SceneFooter>
    </>
  );
}
