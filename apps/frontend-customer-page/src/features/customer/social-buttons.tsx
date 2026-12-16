// Figma 간편 로그인 묶음을 그립니다: "비밀번호 없이 1분 만에 가입" 말풍선과 카카오·네이버·구글 버튼.
'use client';

import Image from 'next/image';
import { googleSignInLogo } from '@manspick/design-system/assets';
import { Button } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import bubbleTail from './assets/bubble-tail.svg?url&no-inline';
import styles from './social-buttons.module.css';

export const providerLabels = { kakao: '카카오톡', naver: '네이버', google: '구글' } as const;
export type LoginProvider = keyof typeof providerLabels;

export function SocialButtons({
  disabled,
  pending,
  onSelect,
}: {
  disabled: boolean;
  pending: string;
  onSelect: (provider: LoginProvider) => void;
}) {
  function button(provider: LoginProvider) {
    return (
      <Button
        key={provider}
        fullWidth
        variant={provider === 'google' ? 'secondary' : provider}
        className={`${styles.button} ${provider === 'google' ? styles.google : ''}`}
        leadingIcon={
          provider === 'kakao' ? (
            <Icon name="ri/kakao-talk-fill" size={20} />
          ) : provider === 'naver' ? (
            <Icon name="si/naver" size={16} />
          ) : (
            <Image src={googleSignInLogo} width={20} height={20} alt="" unoptimized />
          )
        }
        disabled={disabled}
        loading={pending === provider}
        onClick={() => onSelect(provider)}
      >
        {providerLabels[provider]} 로그인
      </Button>
    );
  }

  return (
    <div className={styles.group}>
      <div className={styles.kakaoGroup}>
        <p className={styles.bubble}>
          <span>
            <Icon name="solar/bolt-bold" size={12} />
            비밀번호 없이 1분 만에 가입
          </span>
          <Image src={bubbleTail} width={25.6} height={5.6} alt="" unoptimized />
        </p>
        {button('kakao')}
      </div>
      {button('naver')}
      {button('google')}
    </div>
  );
}
