// 직원 아이디와 비밀번호로 로그인하고 설정된 환경에서 이메일 링크와 시연 계정을 지원합니다.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { StaffRole } from '@manspick/domain';
import type { StaffLoginOptionsDTO } from '@manspick/contracts';
import { manspickWordmark } from '@manspick/design-system/assets';
import { Button, Notice } from '@manspick/design-system/components';
import { Icon, type IconName } from '@manspick/design-system/icons';
import { TextField } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import { roles } from '../workspace/model';
import styles from './staff-login.module.css';

type Props = {
  busy: boolean;
  error: string;
  token: string;
  onLogin: (username: string, password: string) => Promise<void>;
  onDemoLogin: (role: StaffRole) => Promise<void>;
  notice?: string;
};

const showTestAccounts =
  process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_SHOW_TEST_ACCOUNTS !== 'false';

const publicAccounts = roles.map(({ id, label }) => ({
  name: label,
  username: id === 'admin' ? 'ceo' : id,
}));

function subscribeToLink(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

export function useStaffLoginToken() {
  return useSyncExternalStore(
    subscribeToLink,
    () => new URLSearchParams(window.location.hash.slice(1)).get('staffToken') ?? '',
    () => '',
  );
}

export function StaffLogin({ busy, error, onLogin, onDemoLogin, token, notice }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [emailLogin, setEmailLogin] = useState(false);
  const [options, setOptions] = useState<StaffLoginOptionsDTO>();
  const accounts = options?.fixtureAccounts
    ? publicAccounts
    : showTestAccounts && options?.localTestAccounts;
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<StaffLoginOptionsDTO>('/auth/staff/options', { signal: controller.signal })
      .then(setOptions)
      .catch(() => {
        if (!controller.signal.aborted) setOptions({ demo: false, email: false });
      });
    return () => controller.abort();
  }, []);

  function clearLink() {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    window.dispatchEvent(new Event('hashchange'));
    setMessage('');
  }

  async function submit() {
    setSubmitting(true);
    setMessage('');
    setSent(false);
    try {
      if (token) {
        await api('/auth/staff/confirm', { method: 'POST', body: JSON.stringify({ token }) });
        clearLink();
        window.location.reload();
      } else {
        await api('/auth/staff/request', { method: 'POST', body: JSON.stringify({ email }) });
        setSent(true);
      }
    } catch (cause) {
      setMessage((cause as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const linkMode = emailLogin || Boolean(token);
  return (
    <div className={styles.page}>
      <StaffHeader />
      <aside className={styles.brandPanel} aria-label="MANSPICK OS 소개">
        {/* eslint-disable-next-line @next/next/no-img-element -- 디자인 시스템의 SVG 워드마크라 이미지 최적화가 필요 없습니다. */}
        <img src={manspickWordmark} alt="MANSPICK" width={118} height={15} />
        <div className={styles.brandCopy}>
          <p className={styles.overline}>MANSPICK OS · STAFF</p>
          <h2>
            오늘 촬영할 고객을
            <br />한 화면에서 준비하세요
          </h2>
          <p>예약·설문·촬영 설계·현장 체크리스트까지, 담당 고객의 정보만 모아 보여드려요.</p>
          <ul>
            <li>
              <Icon name="calendar" size={18} />
              오늘·이번 주 담당 촬영과 다음 할 일
            </li>
            <li>
              <Icon name="solar/document-text-bold" size={18} />
              고객 사전 설문과 촬영 설계
            </li>
            <li>
              <Icon name="list" size={18} />
              현장 체크리스트 · 셀렉 진행 상황
            </li>
          </ul>
        </div>
        <small>© MANSPICK · 직원 전용 시스템</small>
      </aside>
      <main id="main" className={styles.login} aria-busy={busy || submitting || undefined}>
        <div className={styles.intro}>
          <p className={styles.overline}>MANSPICK OS · STAFF</p>
          <h1>{linkMode ? '이메일로 로그인' : '직원 로그인'}</h1>
          <p>
            {linkMode
              ? '등록된 회사 이메일로 1회용 로그인 링크를 보내드려요.'
              : '관리자가 발급한 아이디와 비밀번호로 로그인하세요. 디렉터는 담당 촬영과 고객 정보만 볼 수 있어요.'}
          </p>
        </div>
        {notice && <Notice tone="success">{notice}</Notice>}
        {!linkMode && (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) void onLogin(username.trim(), password);
            }}
          >
            <TextField
              label="아이디"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onValueChange={setUsername}
              required
            />
            <TextField
              label="비밀번호"
              type="password"
              autoComplete="current-password"
              value={password}
              onValueChange={setPassword}
              required
            />
            <Button type="submit" size="lg" fullWidth loading={busy} disabled={busy}>
              로그인
            </Button>
          </form>
        )}
        {linkMode && (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {!token && (
              <TextField
                label="회사 이메일"
                type="email"
                autoComplete="email"
                required
                value={email}
                onValueChange={setEmail}
              />
            )}
            {!token && (
              <Button
                type="submit"
                size="lg"
                fullWidth
                loading={submitting}
                disabled={busy || submitting}
              >
                로그인 링크 받기
              </Button>
            )}
            {sent && (
              <SecurityNote icon="clock" tone="success">
                등록된 회사 이메일이라면 로그인 링크를 받을 수 있습니다. 메일함을 확인하세요.
              </SecurityNote>
            )}
            {token && (
              <section className={styles.afterLink} aria-label="로그인 링크 확인">
                <p className={styles.afterLinkLabel}>메일의 링크를 열었어요</p>
                <Button
                  type="submit"
                  size="lg"
                  fullWidth
                  loading={submitting}
                  disabled={busy || submitting}
                >
                  로그인 계속
                </Button>
                <p className={styles.renew}>
                  링크가 만료됐나요?
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setEmailLogin(true);
                      clearLink();
                    }}
                  >
                    새 링크 요청
                  </button>
                </p>
              </section>
            )}
          </form>
        )}
        {options?.email && !token && !emailLogin && (
          <p className={styles.divider}>
            <span>또는</span>
          </p>
        )}
        {options?.email && !token && (
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            onClick={() => {
              setEmailLogin(!emailLogin);
              setSent(false);
              setMessage('');
            }}
          >
            {emailLogin ? '아이디로 로그인' : '이메일로 로그인 링크 받기'}
          </Button>
        )}
        {message && <Notice tone="error">{message}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {!linkMode && (
          <p className={styles.help}>비밀번호를 잊었다면 관리자에게 재설정을 요청하세요.</p>
        )}
        {!linkMode && (
          <SecurityNote icon="solar/shield-check-bold">
            로그인은 8시간 유지돼요. 같은 아이디로 여러 번 틀리면 잠시 로그인이 제한되고, 퇴사·권한
            변경 시 기존 로그인은 바로 끊겨요.
          </SecurityNote>
        )}
        {!linkMode && accounts && accounts.length > 0 && (
          <table className={styles.testAccounts}>
            <caption>
              {options?.staffWorkspace === 'demo'
                ? '가상 데이터로 역할별 업무 체험하기'
                : options?.fixtureAccounts
                  ? '가상 예약으로 체험하기'
                  : '테스트 계정'}
            </caption>
            <thead>
              <tr>
                <th scope="col">{options?.fixtureAccounts ? '역할' : '직원'}</th>
                <th scope="col">아이디</th>
                <th scope="col">{options?.fixtureAccounts ? '비밀번호' : '초기 비밀번호'}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map(({ name, username }) => (
                <tr key={username}>
                  <th scope="row">{name}</th>
                  <td>{username}</td>
                  <td>{username}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {options?.demo && !token && (
          <details className={styles.demo}>
            <summary>테스트 계정으로 체험</summary>
            <div className={styles.roles}>
              {roles.map((role) => (
                <Button
                  key={role.id}
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    void onDemoLogin(role.id);
                  }}
                >
                  {role.label}
                </Button>
              ))}
            </div>
          </details>
        )}
      </main>
    </div>
  );
}

/** 로그인 전 화면 맨 위에 워드마크와 직원 전용 표시를 둡니다. */
export function StaffHeader() {
  return (
    <header className={styles.header}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 디자인 시스템의 SVG 워드마크라 이미지 최적화가 필요 없습니다. */}
      <img src={manspickWordmark} alt="MANSPICK" width={118} height={15} />
      <span>직원 전용</span>
    </header>
  );
}

/** 로그인 유지·제한 같은 보안 안내를 아이콘과 함께 보여줍니다. */
export function SecurityNote({
  icon,
  tone,
  children,
}: {
  icon: IconName;
  tone?: 'success';
  children: ReactNode;
}) {
  return (
    <div className={styles.note} data-tone={tone}>
      <Icon name={icon} size={20} />
      <p>{children}</p>
    </div>
  );
}
