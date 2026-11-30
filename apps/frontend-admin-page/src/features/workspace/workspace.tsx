// 로그인한 역할과 주소에 맞는 원본 운영 화면을 연결합니다.
'use client';

import { useEffect, useState } from 'react';
import { Button, Loading, Notice, Panel } from '@manspick/design-system/components';
import type { ShootListGroup } from '@manspick/contracts';
import { StaffLogin, useStaffLoginToken } from '../authentication';
import { ChangePassword } from '../authentication/change-password';
import { MyDaysOff } from '../my-days-off/my-days-off';
import { StaffAccounts } from '../operations/staff-accounts';
import { CustomerBoard } from '../board';
import { CustomerSearch } from '../customer-search/customer-search';
import { MyCustomers, MobileHeader } from '../director';
import { Followups, Notifications, Packages, Settings, Templates } from '../operations';
import { Schedule } from '../schedule';
import { AdminShell } from '../shell';
import { ShootDetailScreen } from '../shoot-detail';
import { PageHeading } from './page-heading';
import { StaffInbox } from '../operations/staff-inbox';
import { useShootList } from './use-shoot-list';
import { useWorkspace } from './use-workspace';
import { needsShootList, resolveView, roles } from './model';
import styles from './workspace.module.css';

export function AdminApp({ initialShootId }: { initialShootId?: string }) {
  const workspace = useWorkspace();
  const staffLoginToken = useStaffLoginToken();
  const { session, checked, view, error, busy, navigate } = workspace;
  const [groupChoice, setGroupChoice] = useState<{ view: string; group: ShootListGroup }>();
  const [loginNotice, setLoginNotice] = useState('');
  const fixture = session?.fixture === true;
  const demo = session?.staffWorkspace === 'demo';
  const showShoot = Boolean(initialShootId) && !fixture;
  useEffect(() => {
    if (fixture && initialShootId) window.history.replaceState(null, '', '/');
  }, [fixture, initialShootId]);
  const directorList = needsShootList(view);
  const shootListKey =
    !showShoot && session && directorList ? `${session.actor.id}/${view}` : undefined;
  const group = groupChoice?.view === view ? groupChoice.group : view === 'today' ? 'today' : 'all';
  const list = useShootList(shootListKey, directorList ? group : undefined);
  const { error: listError, retry } = list;
  if (!checked)
    return (
      <main id="main" aria-label="직원 로그인 확인 중">
        <Loading />
      </main>
    );
  if (!session || staffLoginToken)
    return (
      <StaffLogin
        busy={busy}
        error={error}
        notice={loginNotice}
        onLogin={(username, password) => {
          setLoginNotice('');
          return workspace.login(username, password);
        }}
        onDemoLogin={workspace.demoLogin}
        token={staffLoginToken}
      />
    );
  const role = session.actor.role;
  if (role === 'customer') return null;
  const isCeo = session.actor.isCeo === true;
  const available = resolveView(view, role, fixture) === view;
  return (
    <AdminShell
      actor={session.actor}
      view={view}
      fixture={fixture}
      detail={showShoot}
      busy={busy}
      onNavigate={navigate}
      onLogout={workspace.logout}
    >
      {initialShootId && showShoot ? (
        <ShootDetailScreen key={initialShootId} shootId={initialShootId} role={role} />
      ) : (
        <div className={styles.workspace}>
          {(error || listError) && (
            <div className={styles.feedback}>
              <Notice tone="error">{listError || error}</Notice>
              {listError && (
                <Button size="sm" variant="secondary" onClick={retry}>
                  다시 불러오기
                </Button>
              )}
            </div>
          )}
          {!available ? (
            <Notice tone="error">이 역할에서 사용할 수 없는 메뉴입니다.</Notice>
          ) : directorList ? (
            <MyCustomers
              key={view}
              list={list}
              filter={group}
              setFilter={(group) => setGroupChoice({ view, group })}
              name={session.actor.name}
              fixture={fixture}
              todayOnly={view === 'today'}
            />
          ) : view === 'calendar' ? (
            <Schedule />
          ) : view === 'templates' ? (
            <Templates key={session.actor.id} role={role} />
          ) : view === 'packages' ? (
            <Packages />
          ) : view === 'followups' ? (
            <Followups />
          ) : view === 'settings' ? (
            <Settings actorId={session.actor.id} />
          ) : view === 'accounts' ? (
            <StaffAccounts actorId={session.actor.id} readOnly={fixture} standalone />
          ) : view === 'my-days-off' ? (
            <MyDaysOff key={session.actor.id} />
          ) : view === 'notifications' ? (
            <>
              <PageHeading
                title="발송 대기"
                description="서버에 기록된 안내와 수동 발송 상태를 확인합니다."
              />
              <Notifications />
              <StaffInbox />
            </>
          ) : view === 'search' ? (
            <CustomerSearch key={session.actor.id} />
          ) : view === 'profile' ? (
            <>
              <MobileHeader
                title="내 정보"
                subtitle={
                  isCeo ? '대표' : (roles.find((item) => item.id === role)?.label ?? '직원')
                }
              />
              <Panel>
                <h2>{session.actor.name}</h2>
                {role === 'director' && !fixture && <StaffInbox />}
                <Button variant="secondary" loading={busy} onClick={workspace.logout}>
                  로그아웃
                </Button>
              </Panel>
              {!fixture && !demo && (
                <ChangePassword
                  onChanged={() => {
                    workspace.endSession();
                    setLoginNotice('비밀번호를 변경했습니다. 새 비밀번호로 로그인해주세요.');
                  }}
                />
              )}
            </>
          ) : (
            <CustomerBoard
              key={`${session.actor.id}:${view}`}
              requestsOnly={view === 'requests'}
              fixture={fixture}
            />
          )}
        </div>
      )}
    </AdminShell>
  );
}
