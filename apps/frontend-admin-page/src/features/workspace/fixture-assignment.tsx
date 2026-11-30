// 가상 예약에서 운영 직원은 디렉터를 배정하고 디렉터는 배정된 촬영을 확인합니다.
import { useState } from 'react';
import type { ShootSummary, StaffFixtureAssignmentDTO } from '@manspick/contracts';
import { Badge, Button, Notice } from '@manspick/design-system/components';
import { api } from '@manspick/web/client';
import styles from './workspace.module.css';

export function FixtureAssignment({
  shoot,
  director = false,
  refresh,
}: {
  shoot: ShootSummary;
  director?: boolean;
  refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const assignment = shoot.fixtureAssignment;
  if (!assignment) return null;
  const { directorId, confirmedAt, version } = assignment;
  const status = confirmedAt ? '디렉터 확인 완료' : directorId ? '디렉터 확인 대기' : '미배정';

  async function update() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const path = '/fixture/assignments/' + encodeURIComponent(shoot.id);
      await api<StaffFixtureAssignmentDTO>(director ? path + '/confirm' : path, {
        method: director ? 'POST' : 'PUT',
        body: JSON.stringify(
          director ? { version } : { directorId: directorId ? null : 'fixture-director', version },
        ),
      });
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.fixtureAssignment}
      role="group"
      aria-label={shoot.customerName + ' 디렉터 배정'}
    >
      <Badge tone={confirmedAt ? 'green' : directorId ? 'amber' : 'neutral'}>{status}</Badge>
      {(!director || (directorId && !confirmedAt)) && (
        <Button size="sm" variant="secondary" loading={busy} onClick={update}>
          {director ? '배정 확인' : directorId ? '배정 해제' : '체험 디렉터 배정'}
        </Button>
      )}
      {error && (
        <Notice tone="error">
          {error}{' '}
          <Button size="sm" variant="ghost" onClick={refresh}>
            다시 조회
          </Button>
        </Notice>
      )}
    </div>
  );
}
