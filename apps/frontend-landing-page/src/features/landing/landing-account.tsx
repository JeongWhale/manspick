// Figma ①·①-b·⑩ 상단바 오른쪽 버튼입니다. 로그인 전에는 [예약조회][로그인], 로그인하면 [내 촬영][로그아웃]을 보여 줍니다.
'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@manspick/design-system/icons';
import { kakaoUrl } from '../site';
import { customerAppUrl, customerLoginUrl } from '../site/customer-app';
import { useLandingViewer } from '../site/use-landing-viewer';
import styles from './landing-header.module.css';

export function LandingAccount() {
  const { viewer, signOut } = useLandingViewer();
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 확인 창 없이 바로 로그아웃하고 같은 화면에 머뭅니다(⑩).
  async function logout() {
    if (busy) return;
    setBusy(true);
    try {
      await signOut();
      setToast('로그아웃했어요');
    } catch {
      setToast('로그아웃하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.actions}>
      {viewer.signedIn ? (
        <>
          <a
            data-analytics-target="nav-my-shoots"
            className={styles.action}
            href={customerAppUrl('/user/home')}
          >
            <Icon name="solar/camera-minimalistic-bold" size={22} />
            <span>내 촬영</span>
          </a>
          <button
            data-analytics-target="nav-logout"
            type="button"
            className={styles.action}
            onClick={() => void logout()}
            aria-busy={busy}
          >
            <Icon name="logout" size={22} />
            <span>로그아웃</span>
          </button>
        </>
      ) : (
        <>
          {/* 비회원 예약 조회 화면(2차)이 생기기 전까지는 카카오톡 문의로 안내합니다. */}
          <a
            data-analytics-target="nav-lookup"
            className={styles.action}
            href={kakaoUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="solar/calendar-bold" size={22} />
            <span>예약조회</span>
          </a>
          <a data-analytics-target="nav-login" className={styles.action} href={customerLoginUrl()}>
            <Icon name="solar/user-bold" size={22} />
            <span>로그인</span>
          </a>
        </>
      )}
      <p className={styles.toast} role="status" aria-live="polite" hidden={!toast}>
        {toast && <Icon name="solar/check-circle-bold" size={18} />}
        {toast}
      </p>
    </div>
  );
}
