// 고객 화면의 상단바·현재 단계 표시·하단 행동 영역을 배치합니다.
'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { customerLogo } from '@manspick/design-system/assets';
import { AppBar, Button, StepHeader } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { StickyActionBar } from '@manspick/design-system/patterns';
import { CUSTOMER_STAGE_LABELS } from '@manspick/domain';
import styles from './customer-shell.module.css';

export const kakaoChannelUrl = 'https://pf.kakao.com/_kNxoMn';

export function CustomerShell({
  children,
  className = '',
  actions,
  accountAction,
  onBack,
  backLabel = '뒤로가기',
  step,
  stepLabels = CUSTOMER_STAGE_LABELS,
  footer,
  onHome,
  progress,
}: {
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
  accountAction?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  step?: number;
  stepLabels?: readonly string[];
  footer?: ReactNode;
  onHome?: () => void;
  /** 상단바 바로 아래 전체 폭으로 두는 진행 표시(결제 흐름 단계 등)입니다. */
  progress?: ReactNode;
}) {
  return (
    <div className={`${styles.shell} ${className}`}>
      <AppBar
        variant="customer"
        onBack={onBack}
        backLabel={backLabel}
        brand={
          <Link
            href="/"
            onClick={
              onHome
                ? (event) => {
                    event.preventDefault();
                    onHome();
                  }
                : undefined
            }
          >
            <Image
              className={styles.logo}
              src={customerLogo}
              width={118}
              height={28}
              alt="MANSPICK"
              unoptimized
            />
          </Link>
        }
        actions={
          actions ?? (
            <>
              {accountAction}
              <a
                className={styles.helpLink}
                href={kakaoChannelUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="customer/help" size={16} />
                <span>문의하기</span>
              </a>
            </>
          )
        }
      />
      {progress}
      {step !== undefined && stepLabels[step - 1] && (
        <StepHeader
          className={styles.stepHeader}
          title={stepLabels[step - 1]!}
          current={step}
          total={stepLabels.length}
        />
      )}
      <main id="main" className={styles.main}>
        {children}
      </main>
      {footer && <StickyActionBar className={styles.stickyFooter}>{footer}</StickyActionBar>}
    </div>
  );
}

export function KakaoButton({
  children = '카카오채널로 문의하기',
  onClick,
}: {
  children?: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button
      fullWidth
      variant="kakao"
      leadingIcon={<Icon name="customer/help" size={18} />}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function SceneFooter({
  children,
  sticky = false,
}: {
  children: ReactNode;
  sticky?: boolean;
}) {
  if (sticky) {
    return (
      <StickyActionBar className={`${styles.stickyFooter} ${styles.sceneFooter}`}>
        {children}
      </StickyActionBar>
    );
  }
  return <div className={`${styles.footer} ${styles.sceneFooter}`}>{children}</div>;
}
