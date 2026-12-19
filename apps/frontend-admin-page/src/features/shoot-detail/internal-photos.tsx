// 직원이 예약에 내부 사진을 보관·삭제하고 업로드 결과와 재시도를 확인합니다.
import Image from 'next/image';
import { useState } from 'react';
import type { AssetDTO, ShootDetail } from '@manspick/contracts';
import { Button, Notice, Panel, PhotoTile } from '@manspick/design-system/components';
import { Dialog, UploadDropzone } from '@manspick/design-system/patterns';
import { uploadLimit, uploadLimitText } from '@manspick/domain';
import { dateTime } from '@manspick/web/format';
import { usePhotoUpload } from './use-photo-upload';
import styles from './shoot-detail.module.css';

export function InternalPhotos({
  shoot,
  busy,
  refresh,
  onUploadingChange,
}: {
  shoot: ShootDetail;
  busy: boolean;
  refresh: () => Promise<void>;
  onUploadingChange: (value: boolean) => void;
}) {
  const uploader = usePhotoUpload(shoot.id, refresh, onUploadingChange);
  const [removing, setRemoving] = useState<AssetDTO | null>(null);
  const photos = shoot.uploads.filter((file) => file.kind === 'internal_photo');
  const limit = uploadLimit('internal_photo');
  const full = photos.length >= limit;
  return (
    <Panel className={styles.stackSmall}>
      <h2>예약 내부 사진</h2>
      <UploadDropzone
        label="내부 사진 추가"
        hint={`${photos.length}/${limit}장 · ${uploadLimitText('internal_photo')}`}
        error={full ? '최대 장수에 도달했습니다. 기존 사진을 지운 뒤 올려주세요.' : undefined}
        multiple
        accept="image/jpeg,image/png,image/webp"
        disabled={busy || uploader.uploading || full}
        onFilesSelected={(files) => void uploader.upload(Array.from(files), 'internal_photo')}
      />
      {uploader.error && <Notice tone="error">{uploader.error}</Notice>}
      {uploader.items
        .filter((item) => item.state !== 'done')
        .map((item) => (
          <div key={item.id} role="status">
            {item.name} · {item.error || '업로드 중'}{' '}
            {item.state === 'failed' && (
              <Button
                disabled={busy || uploader.uploading}
                onClick={() => void uploader.retry(item)}
              >
                다시 시도
              </Button>
            )}
          </div>
        ))}
      {photos.length ? (
        <ul className={styles.photoGrid}>
          {photos.map((photo) => (
            <li key={photo.id}>
              <PhotoTile
                label={photo.name}
                image={<Image src={photo.url} alt="" width={160} height={200} unoptimized />}
                disabled={busy || uploader.uploading}
                onRemove={photo.canDelete ? () => setRemoving(photo) : undefined}
              />
              <a href={photo.url} target="_blank" rel="noreferrer">
                {photo.name}
              </a>
              <span>
                {photo.uploadedByName ?? '기록된 직원 없음'} · {dateTime(photo.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>등록된 사진이 없습니다.</p>
      )}
      <Dialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        presentation="confirmation"
        title="내부 사진을 지울까요?"
        description={
          removing ? `${removing.name} 사진과 저장된 파일을 함께 지웁니다. 되돌릴 수 없습니다.` : ''
        }
        actions={
          <>
            <Button onClick={() => setRemoving(null)}>취소</Button>
            <Button
              variant="danger"
              disabled={uploader.uploading}
              onClick={async () => {
                if (!removing) return;
                // 실패 문구는 패널의 알림에 표시되므로 결과와 관계없이 닫습니다.
                await uploader.remove(removing.id);
                setRemoving(null);
              }}
            >
              지우기
            </Button>
          </>
        }
      />
    </Panel>
  );
}
