// 현재 열어 본 촬영의 고객 화면과 변경 기록을 같은 버튼 묶음으로 제공합니다.
import type { ShootDetail } from '@manspick/contracts';
import { ButtonLink } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { ShootHistoryButton } from './timeline';
import styles from './shoot-detail.module.css';

export function ShootHeaderActions({ shoot }: { shoot: ShootDetail }) {
  return (
    <div className={styles.headerActions}>
      <ButtonLink
        size="sm"
        href={`/shoots/${encodeURIComponent(shoot.id)}/preview`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="고객 화면 미리보기 (새 탭)"
      >
        <Icon name="solar/smartphone-bold" size={16} />
        고객 화면 미리보기
      </ButtonLink>
      <ShootHistoryButton shoot={shoot} />
    </div>
  );
}
