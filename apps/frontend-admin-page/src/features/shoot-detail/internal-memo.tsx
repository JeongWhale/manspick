// 직원 상세 상단에서 선택한 예약의 내부 메모 개수를 보고 메모를 열거나 추가합니다.
import { useState } from 'react';
import type { ShootDetail } from '@manspick/contracts';
import { Badge, Button, Notice } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog, TextArea } from '@manspick/design-system/patterns';
import { dateTime } from '@manspick/web/format';
import type { PerformAction } from './use-shoot-detail';
import styles from './internal-memo.module.css';

export function InternalMemoButton({
  shoot,
  busy,
  perform,
}: {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  const count = shoot.notes.length;

  async function save() {
    setFailed(false);
    if (await perform({ type: 'note', text: text.trim() })) setText('');
    else setFailed(true);
  }

  return (
    <>
      <span className={styles.trigger}>
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<Icon name="solar/document-text-bold" size={16} />}
          aria-label={`내부 메모 ${count}개`}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          내부 메모
        </Button>
        <span className={styles.count} aria-hidden="true">
          <Badge tone="blue">{count}</Badge>
        </span>
      </span>
      <Dialog open={open} onOpenChange={setOpen} title="내부 메모">
        {shoot.capabilities.includes('note') && (
          <div className={styles.editor}>
            <TextArea
              label="업무 메모"
              value={text}
              onValueChange={setText}
              disabled={busy}
              maxLength={4000}
              rows={3}
            />
            <Button size="sm" disabled={busy || !text.trim()} onClick={save}>
              메모 남기기
            </Button>
            {failed && <Notice tone="error">메모를 저장하지 못했습니다. 다시 시도해주세요.</Notice>}
          </div>
        )}
        {count ? (
          <ul className={styles.notes} aria-label="작성한 내부 메모">
            {shoot.notes.map((entry) => (
              <li key={entry.id}>
                <p>{entry.text}</p>
                <small>
                  {entry.authorName} · {dateTime(entry.createdAt)}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>아직 등록된 메모가 없습니다.</p>
        )}
      </Dialog>
    </>
  );
}
