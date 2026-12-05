// 선택한 예약의 최신 촬영 메모를 짧게 보여주고 전체 목록과 작성 화면을 엽니다.
import { useId, useState } from 'react';
import type { ShootDetail } from '@manspick/contracts';
import { Button, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog, TextArea } from '@manspick/design-system/patterns';
import { dateTime } from '@manspick/web/format';
import type { PerformAction } from './use-shoot-detail';
import detail from './shoot-detail.module.css';
import styles from './internal-memo.module.css';

export function ShootMemo({
  shoot,
  busy,
  perform,
}: {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
}) {
  const [writing, setWriting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  const notesId = useId();
  const latest = shoot.notes[0];
  const characters = Array.from(latest?.text ?? '');
  const shortened = characters.length > 64 || /[\r\n]/.test(latest?.text ?? '');
  const preview = characters.slice(0, 64).join('').replace(/\s+/g, ' ').trim();
  const canWrite = shoot.capabilities.includes('note');
  const visibleNotes = expanded ? shoot.notes : shoot.notes.slice(0, 1);

  async function save() {
    if (busy || !text.trim()) return;
    setFailed(false);
    if (await perform({ type: 'note', text: text.trim() })) {
      setText('');
      setWriting(false);
    } else {
      setFailed(true);
    }
  }

  return (
    <Panel className={detail.summaryPanel} aria-label="촬영 메모">
      <div className={detail.sectionHeading}>
        <h2 className={detail.panelTitle}>
          <Icon name="list" size={18} />
          촬영 메모
        </h2>
        {canWrite && (
          <Button
            size="sm"
            variant="secondary"
            aria-haspopup="dialog"
            onClick={() => {
              setFailed(false);
              setWriting(true);
            }}
          >
            메모 작성
          </Button>
        )}
      </div>
      <div id={notesId} className={expanded ? styles.scroll : undefined}>
        {latest ? (
          <ul className={styles.notes} role="list" aria-label="작성한 촬영 메모">
            {visibleNotes.map((entry) => (
              <li key={entry.id}>
                <p>{!expanded && shortened ? preview + '…' : entry.text}</p>
                <small className={styles.byline}>
                  <span>{entry.authorName}</span>
                  <time dateTime={entry.createdAt}>{dateTime(entry.createdAt)}</time>
                  {entry.taskCompletedAt && (
                    <span>
                      완료{' '}
                      <time dateTime={entry.taskCompletedAt}>
                        {dateTime(entry.taskCompletedAt)}
                      </time>
                    </span>
                  )}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>아직 등록된 메모가 없습니다.</p>
        )}
      </div>
      {(shoot.notes.length > 1 || shortened) && (
        <Button
          size="sm"
          variant="secondary"
          fullWidth
          className={styles.more}
          trailingIcon={<Icon name="solar/alt-arrow-down-linear" size={16} />}
          aria-controls={notesId}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '메모 접기' : '촬영 메모 더보기'}
        </Button>
      )}
      {canWrite && (
        <Dialog
          open={writing}
          onOpenChange={setWriting}
          title="메모 작성"
          actions={
            <Button size="sm" loading={busy} disabled={!text.trim()} onClick={save}>
              메모 남기기
            </Button>
          }
        >
          <TextArea
            label="촬영 메모 내용"
            value={text}
            onValueChange={setText}
            disabled={busy}
            maxLength={4000}
            rows={3}
          />
          {failed && <Notice tone="error">메모를 저장하지 못했습니다. 다시 시도해주세요.</Notice>}
        </Dialog>
      )}
    </Panel>
  );
}
