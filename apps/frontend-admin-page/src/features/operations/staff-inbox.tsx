// 현재 직원에게 배정된 촬영의 개인 알림을 확인합니다.
import { useEffect, useState } from 'react';
import { api } from '@manspick/web/client';
import { Badge, Loading, Panel, Notice } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { dateTime } from '@manspick/web/format';
import styles from './staff-inbox.module.css';

type Message = {
  id: string;
  body: string;
  status: string;
  createdAt: string;
  deliveryQueued?: number;
};

export function StaffInbox() {
  const [messages, setMessages] = useState<Message[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const stop = new AbortController();
    api<{ items: Message[] }>('/staff/inbox', { signal: stop.signal })
      .then((r) => setMessages(r.items.filter((m) => m.status !== 'cancelled')))
      .catch((e: Error) => {
        if (!stop.signal.aborted) setError(e.message);
      });
    return () => stop.abort();
  }, []);
  return (
    <Panel className={styles.inbox}>
      <header>
        <Icon name="bell" size={20} />
        <h2>내 담당 촬영 알림</h2>
      </header>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !messages ? (
        <Loading />
      ) : messages.length ? (
        <ul>
          {messages.map((m) => (
            <li key={m.id}>
              <div>
                <p>{m.body}</p>
                <time dateTime={m.createdAt}>{dateTime(m.createdAt)}</time>
              </div>
              <Badge
                tone={m.status === 'pending' ? 'neutral' : m.status === 'sent' ? 'green' : 'red'}
              >
                {m.status === 'pending'
                  ? m.deliveryQueued === 0
                    ? '수신함에 기록됨'
                    : '카카오 발송 대기'
                  : m.status === 'sent'
                    ? '카카오 발송 접수'
                    : '카카오 발송 확인 필요'}
              </Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>배정된 촬영의 알림이 없습니다.</p>
      )}
    </Panel>
  );
}
