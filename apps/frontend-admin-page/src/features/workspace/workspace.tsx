// 로그인한 역할과 주소에 맞는 원본 운영 화면을 연결합니다.
'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button, Loading, Notice, Panel } from '@manspick/design-system/components';
import { StaffLogin, useStaffLoginToken } from '../authentication';
import { ChangePassword } from '../authentication/change-password';
import { StaffAccounts } from '../operations/staff-accounts';
import { CustomerBoard } from '../board';
import { CustomerSearch } from '../customer-search/customer-search';
import { DirectorDashboard, MySchedule, MobileHeader } from '../director';
import { Settings } from '../operations';
import { Schedule } from '../schedule';
import { AdminShell } from '../shell';
import { ShootDetailScreen } from '../shoot-detail';
import { CustomerDetail } from '../shoot-detail/customer-detail';
import { useWorkspace } from './use-workspace';
import { roles } from './model';
import styles from './workspace.module.css';

export function AdminApp({
  customerId,
  initialShootId,
  metrics,
}: {
  customerId?: string;
  initialShootId?: string;
  metrics?: ReactNode;
}) {
  const workspace = useWorkspace();
  const staffLoginToken = useStaffLoginToken();
  const { session, checked, view, error, busy, navigate } = workspace;
  const [loginNotice, setLoginNotice] = useState('');
  const fixture = session?.fixture === true;
  const demo = session?.staffWorkspace === 'demo';
  const detailRoute = Boolean(customerId || initialShootId);
  const showShoot = detailRoute && !fixture;
  const metricsRoute = metrics != null;
  useEffect(() => {
    if (!fixture) return;
    if (metricsRoute) window.location.replace('/');
    else if (detailRoute) window.history.replaceState(null, '', '/');
  }, [fixture, detailRoute, metricsRoute]);
  if (!checked || (metricsRoute && fixture))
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
  return (
    <AdminShell
      actor={session.actor}
      view={showShoot ? 'shoot-detail' : metricsRoute ? 'metrics' : view}
      fixture={fixture}
      busy={busy}
      onNavigate={showShoot || metricsRoute ? undefined : navigate}
      onLogout={workspace.logout}
    >
      {customerId && showShoot ? (
        <CustomerDetail key={customerId} customerId={customerId} role={role} />
      ) : initialShootId && showShoot ? (
        <ShootDetailScreen key={initialShootId} shootId={initialShootId} role={role} legacyRoute />
      ) : (
        <div className={styles.workspace}>
          {error && (
            <div className={styles.feedback}>
              <Notice tone="error">{error}</Notice>
            </div>
          )}
          {metricsRoute ? (
            <>
              {demo && <Notice>체험 공간의 방문·주문 기록입니다.</Notice>}
              {metrics}
            </>
          ) : view === 'dashboard' ? (
            <DirectorDashboard key={session.actor.id} actor={session.actor} onNavigate={navigate} />
          ) : view === 'my-schedule' ||
            view === 'today' ||
            view === 'my-days-off' ||
            view === 'inbox' ? (
            <MySchedule
              key={session.actor.id}
              actor={session.actor}
              fixture={fixture}
              view={view}
              onNavigate={navigate}
            />
          ) : view === 'calendar' ? (
            <Schedule />
          ) : view === 'accounts' && fixture ? (
            <StaffAccounts actorId={session.actor.id} readOnly standalone />
          ) : view === 'settings' ||
            view === 'templates' ||
            view === 'packages' ||
            view === 'accounts' ? (
            <Settings
              key={session.actor.id}
              actorId={session.actor.id}
              role={role}
              view={view}
              onNavigate={navigate}
            />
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
            <CustomerBoard key={`${session.actor.id}:${view}`} fixture={fixture} />
          )}
        </div>
      )}
    </AdminShell>
  );
}
