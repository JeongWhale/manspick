// 화면 상단의 브랜드와 동작을 배치하는 공통 컴포넌트입니다.
import type { HTMLAttributes, ReactNode } from 'react';
import { Icon } from '../../icons';
import { Button } from '../button';
import styles from './app-bar.module.css';

export type AppBarProps = HTMLAttributes<HTMLElement> & {
  variant?: 'default' | 'customer';
  brand?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
};

export function AppBarBrand() {
  return (
    <span className={styles.appBrand}>
      <span className={styles.appBrandMark}>
        <Icon name="camera" size={16} />
      </span>
      MANSPICK
    </span>
  );
}

export function AppBar({
  variant = 'default',
  brand,
  leading,
  actions,
  onBack,
  backLabel = '뒤로가기',
  className = '',
  ...props
}: AppBarProps) {
  return (
    <header {...props} data-variant={variant} className={`${styles.appBar} ${className}`}>
      <div className={styles.appBarIdentity}>
        {onBack && (
          <Button
            variant="ghost"
            size="md"
            className={styles.appBarBack}
            aria-label={backLabel}
            onClick={onBack}
          >
            <Icon name="solar/arrow-left-linear" />
          </Button>
        )}
        {leading}
        {brand ?? <AppBarBrand />}
      </div>
      {actions && <div className={styles.appBarActions}>{actions}</div>}
    </header>
  );
}
