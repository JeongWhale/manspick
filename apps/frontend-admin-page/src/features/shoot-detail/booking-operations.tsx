// 촬영별 할 일을 완료하고 운영 중인 캠페인에 고객 예약을 등록합니다.
import { useId, useState } from 'react';
import { Badge, Button, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { TextField } from '@manspick/design-system/patterns';
import type { ShootDetail } from '@manspick/contracts';
import type { PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';
import operations from './operations.module.css';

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
  const [adding, setAdding] = useState(false);
  const formId = useId();
  const tasks = shoot.tasks ?? [];
  return (
    <>
      {shoot.capabilities.includes('add_task') && (
        <Panel className={styles.summaryPanel}>
          <div className={operations.heading}>
            <h3 className={styles.panelTitle}>
              <Icon name="list" size={18} />
              촬영 할 일
            </h3>
            <Button
              id={`${formId}-toggle`}
              size="sm"
              variant="secondary"
              aria-expanded={adding}
              aria-controls={formId}
              onClick={() => setAdding(!adding)}
            >
              {adding ? '입력 닫기' : '할 일 추가'}
            </Button>
          </div>
          <form
            id={formId}
            hidden={!adding}
            className={operations.taskForm}
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                !busy &&
                title.trim() &&
                (await perform({ type: 'add_task', title: title.trim() }))
              ) {
                setTitle('');
                setAdding(false);
                document.getElementById(`${formId}-toggle`)?.focus();
              }
            }}
          >
            <TextField
              label="새 할 일"
              value={title}
              onValueChange={setTitle}
              maxLength={200}
              disabled={busy}
            />
            <Button size="sm" type="submit" disabled={busy || !title.trim()}>
              추가
            </Button>
          </form>
          {tasks.length > 0 ? (
            <ul className={operations.list}>
              {tasks.map((t) => (
                <li className={operations.item} key={t.id}>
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
                </li>
              ))}
            </ul>
          ) : (
            <p className={operations.hint}>이 촬영에 등록한 할 일이 없습니다.</p>
          )}
        </Panel>
      )}
      {shoot.capabilities.includes('enter_campaign') && Boolean(shoot.campaigns?.length) && (
        <Panel className={styles.summaryPanel}>
          <h3 className={styles.panelTitle}>
            <Icon name="solar/gift-bold" size={18} />
            캠페인 참여
          </h3>
          <ul className={operations.list}>
            {shoot.campaigns?.map((c) => (
              <li className={operations.item} key={c.id}>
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
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
