// 조건에 맞는 안내 문구와 알림 기록을 읽고 직원의 수동 발송 완료만 저장합니다.
import { useCallback, useEffect, useState } from 'react';
import { Button, Loading, Notice, Panel, TemplateBlock } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog } from '@manspick/design-system/patterns';
import type { MessageTemplateDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import styles from './shoot-detail.module.css';
import operations from './operations.module.css';

type Message = { id: string; shootId: string; kind: string; body: string; state: string };
type Messages = {
  items: Message[];
  templates: (MessageTemplateDTO & {
    renderedBody: string;
    notificationId: string | null;
    sent: boolean;
  })[];
};

export function ShootMessages({ shootId }: { shootId: string }) {
  const [data, setData] = useState<Messages>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const path = `/shoots/${encodeURIComponent(shootId)}/messages`;
  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<Messages>(path));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    let active = true;
    api<Messages>(path)
      .then((result) => {
        if (active) {
          setData(result);
          setError('');
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [path]);

  async function confirm(completionPath: string) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await api(completionPath, {
        method: 'POST',
        body: '{}',
      });
      await refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const messages = data
    ? [
        ...data.templates.map((template) => ({
          title: template.title,
          body: template.renderedBody,
          sent: template.sent,
          completionPath: `${path}/${encodeURIComponent(template.key)}/complete`,
        })),
        ...data.items
          .filter((item) => !item.kind.startsWith('template:'))
          .map((item) => ({
            title: item.kind || '진행 안내',
            body: item.body,
            sent: item.state === 'manually_confirmed',
            completionPath: `/notifications/${encodeURIComponent(item.id)}/complete`,
          })),
      ]
    : [];
  const sentCount = messages.filter((message) => message.sent).length;
  return (
    <Panel className={styles.summaryPanel}>
      <div className={operations.heading}>
        <h3 className={styles.panelTitle}>
          <Icon name="chat" size={18} />
          고객 안내 메시지
        </h3>
        {messages.length > 0 ? (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            안내 보기
          </Button>
        ) : (
          (data || error) && (
            <Button size="sm" variant="ghost" loading={loading} onClick={refresh}>
              새로고침
            </Button>
          )
        )}
      </div>
      {error && !open && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading />}
      {data &&
        (messages.length ? (
          <p className={operations.counts}>
            <span>
              발송 대기 <strong>{messages.length - sentCount}건</strong>
            </span>
            <span>
              발송 완료 <strong>{sentCount}건</strong>
            </span>
          </p>
        ) : (
          <p className={operations.hint}>이 촬영에 해당하는 안내가 없습니다.</p>
        ))}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="고객 안내 메시지"
        description="문구를 복사해 카카오채널에서 보내고 발송 완료를 표시하세요."
        actions={
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            disabled={saving}
            onClick={refresh}
          >
            새로고침
          </Button>
        }
      >
        {error && <Notice tone="error">{error}</Notice>}
        {open &&
          messages.map((message) => (
            <TemplateBlock
              key={message.completionPath}
              title={message.title}
              message={message.body}
              recommendation={message.sent ? '수동 발송 완료' : '발송 대기'}
              sent={message.sent}
              onSentChange={
                message.sent || saving || loading
                  ? undefined
                  : (sent) => {
                      if (sent) void confirm(message.completionPath);
                    }
              }
              variableHint=""
            />
          ))}
        {open && !messages.length && (
          <p className={operations.hint}>이 촬영에 해당하는 안내가 없습니다.</p>
        )}
      </Dialog>
    </Panel>
  );
}
