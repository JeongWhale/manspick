// 고객이 새 주문을 시작하거나 공통 로그인 화면으로 이동합니다.
import Link from 'next/link';
import { Icon } from '@manspick/design-system/icons';
import { CustomerShell } from '../shell';
import layout from '../shell/customer-shell.module.css';
import styles from './customer.module.css';

export function DemoHome() {
  return (
    <CustomerShell>
      <h1>맨즈픽 고객 페이지</h1>
      <nav className={layout.stack} aria-label="고객 페이지 바로가기">
        <Link className={styles.button} href="/order">
          주문 페이지 가기 <Icon name="arrow" size={17} />
        </Link>
        <Link className={styles.loginLink} href="/user/login">
          고객 로그인 <Icon name="arrow" size={18} />
        </Link>
      </nav>
    </CustomerShell>
  );
}
