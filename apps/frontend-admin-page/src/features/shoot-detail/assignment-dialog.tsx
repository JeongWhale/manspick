// 현재 스킬과 일정에 맞는 담당자를 선택하고 변경 사유를 저장합니다.
import { useEffect, useState } from 'react';
import { Button, Loading, Notice } from '@manspick/design-system/components';
import { Dialog, TextArea } from '@manspick/design-system/patterns';
import type { AssignmentOptionsDTO, ShootDetail } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import type { PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';

export function AssignmentDialog({
  shoot,
  busy,
  perform,
  operators,
}: {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
  operators?: AssignmentOptionsDTO['operators'];
}) {
  const [open, setOpen] = useState(false);
  const [director, setDirector] = useState(shoot.directorId ?? '');
  const [reason, setReason] = useState('');
  const [cs, setCs] = useState('');
  const [loaded, setLoaded] = useState<AssignmentOptionsDTO>();
  const [error, setError] = useState('');
  const options = operators
    ? {
        candidates: shoot.assignmentCandidates,
        operators,
        revision: shoot.revision,
        directorId: shoot.directorId,
      }
    : loaded;
  useEffect(() => {
    if (!open || operators) return;
    const controller = new AbortController();
    api<AssignmentOptionsDTO>(`/shoots/${encodeURIComponent(shoot.id)}/assignment-options`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setLoaded(data);
          setDirector(data.directorId ?? '');
        }
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [open, shoot.id, operators]);

  async function save() {
    if (
      await perform({
        type: 'assign_staff',
        revision: options?.revision,
        ...(director && director !== options?.directorId ? { directorId: director } : {}),
        ...(cs ? { csId: cs } : {}),
        reason,
      })
    )
      setOpen(false);
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy || !shoot.capabilities.includes('assign_staff')}
        onClick={() => {
          setLoaded(undefined);
          setDirector(shoot.directorId ?? '');
          setCs('');
          setReason('');
          setError('');
          setOpen(true);
        }}
      >
        담당자 변경
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="담당자 변경"
        description="스킬·일정 확인 후 변경 사유를 기록합니다."
        actions={
          <Button
            disabled={
              !options ||
              !reason.trim() ||
              busy ||
              (!cs && (!director || director === options?.directorId))
            }
            loading={busy}
            onClick={save}
          >
            담당자 변경
          </Button>
        }
      >
        <div className={styles.stackSmall}>
          {error && <Notice tone="error">{error}</Notice>}
          {!options && !error && <Loading />}
          <label className={styles.selectField}>
            디렉터
            <select value={director} onChange={(e) => setDirector(e.target.value)}>
              <option value="">변경하지 않음</option>
              {options?.candidates.map((candidate) => (
                <option
                  key={candidate.directorId}
                  value={candidate.directorId}
                  disabled={!candidate.skillEligible || !candidate.available}
                >
                  {candidate.name} ·{' '}
                  {candidate.hiredOn ? `입사 ${candidate.hiredOn}` : '입사일 미등록'}
                  {!candidate.skillEligible
                    ? ' · 스킬 불가'
                    : !candidate.available
                      ? ' · 일정 불가'
                      : ''}
                </option>
              ))}
            </select>
          </label>
          <TextArea label="변경 사유" value={reason} onValueChange={setReason} required />
          <label className={styles.selectField}>
            고객 응대 담당자
            <select value={cs} onChange={(e) => setCs(e.target.value)}>
              <option value="">변경하지 않음</option>
              {options?.operators.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Dialog>
    </>
  );
}
