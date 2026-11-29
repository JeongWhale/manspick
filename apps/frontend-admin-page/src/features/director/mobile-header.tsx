// 디렉터 화면의 뒤로가기 링크, 맨즈픽 로고와 업무 제목을 표시합니다.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppBar, AppBarBrand } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import styles from './director.module.css';

export function MobileHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: string;
  subtitle: string;
  back?: string;
  actions?: ReactNode;
}) {
  return (
    <AppBar
      className={styles.header}
      leading={
        back && (
          <Link href={back} aria-label="이전 화면">
            <Icon name="back" size={22} />
          </Link>
        )
      }
      brand={
        <>
          {back && <AppBarBrand />}
          <div className={styles.headerTitle}>
            <strong>{title}</strong>
            <span>{subtitle}</span>
          </div>
        </>
      }
      actions={actions}
    />
  );
}
