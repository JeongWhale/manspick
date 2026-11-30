// 운영 화면의 제목과 설명, 주요 동작을 본문 상단에 표시합니다.
import type { ReactNode } from 'react';
import { SectionHeader } from '@manspick/design-system/patterns';
import styles from './workspace.module.css';

export function PageHeading({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className={styles.heading}>
      <SectionHeader className={styles.title} title={title} description={description} />
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
