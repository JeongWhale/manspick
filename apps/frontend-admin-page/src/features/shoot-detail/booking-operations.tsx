// 촬영별 할 일을 완료하고 운영 중인 캠페인에 고객 예약을 등록합니다.
import { useState } from 'react';
import { Badge, Button, Panel } from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import type { ShootDetail } from '@manspick/contracts';
import type { PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';

export function BookingOperations({
  shoot,
  busy,
  perform,
}: {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
}) {
  const [title, setTitle] = useState('');
  return (
    <>
      {shoot.capabilities.includes('add_task') && (
        <Panel className={styles.summaryPanel}>
          <h3 className={styles.panelTitle}>촬영 할 일</h3>
          <form
            className={styles.taskForm}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!busy && title.trim() && (await perform({ type: 'add_task', title })))
                setTitle('');
            }}
          >
            <TextField label="새 할 일" value={title} onValueChange={setTitle} maxLength={200} />
            <Button type="submit" disabled={busy || !title.trim()}>
              추가
            </Button>
          </form>
          {(shoot.tasks ?? []).map((t) => (
            <div className={styles.operationRow} key={t.id}>
              <div>
                <strong>{t.title}</strong>
                {t.assignee && <small>{t.assignee}</small>}
              </div>
              {t.completedAt ? (
                <Badge tone="green">완료</Badge>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void perform({ type: 'complete_task', taskId: t.id })}
                >
                  완료 처리
                </Button>
              )}
            </div>
          ))}
        </Panel>
      )}
      {shoot.capabilities.includes('enter_campaign') && Boolean(shoot.campaigns?.length) && (
        <Panel className={styles.summaryPanel}>
          <h3 className={styles.panelTitle}>캠페인 참여</h3>
          {shoot.campaigns?.map((c) => (
            <div className={styles.operationRow} key={c.id}>
              <strong>{c.name}</strong>
              {c.entered ? (
                <Badge tone="blue">참여 중</Badge>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void perform({ type: 'enter_campaign', campaignId: c.id })}
                >
                  참여 등록
                </Button>
              )}
            </div>
          ))}
        </Panel>
      )}
    </>
  );
}
