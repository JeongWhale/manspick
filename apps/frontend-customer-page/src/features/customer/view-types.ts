// 고객 화면들이 공유하는 데이터와 실제 저장 동작의 타입입니다.
import type { ShootDetail } from '@manspick/contracts';
import type { CustomerScene } from './journey';

export type CustomerViewProps = {
  shoot: ShootDetail;
  busy: boolean;
  readOnly?: boolean;
  onAction: (body: unknown, message?: string) => Promise<boolean>;
  onUpload: (file: File, kind: string) => Promise<{ id: string } | null>;
  // 본인이 올린 사진을 지웁니다. 미리보기처럼 지울 수 없는 화면에서는 넘기지 않습니다.
  onDeleteUpload?: (uploadId: string) => Promise<boolean>;
  onNavigate: (scene: CustomerScene) => void;
  onHelp: () => void;
};
