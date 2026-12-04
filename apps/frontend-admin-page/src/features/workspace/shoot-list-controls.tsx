// 촬영 목록에서 이름을 검색하고 서버가 반환한 페이지를 이동합니다.
import { Button } from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import type { useShootList } from './use-shoot-list';

type ListProps = { list: ReturnType<typeof useShootList> };

export function ShootListSearch({ list }: ListProps) {
  return (
    <TextField
      type="search"
      label="고객 이름 검색"
      value={list.search}
      onValueChange={list.setSearch}
    />
  );
}

export function ShootListPagination({ list }: ListProps) {
  if (!list.previous && !list.next) return null;
  return (
    <nav aria-label="촬영 목록 페이지">
      <Button size="sm" variant="ghost" disabled={!list.previous} onClick={list.previous}>
        이전
      </Button>
      <span aria-live="polite">{list.page}페이지</span>
      <Button size="sm" variant="ghost" disabled={!list.next} onClick={list.next}>
        다음
      </Button>
    </nav>
  );
}

export function ShootListControls({ list }: ListProps) {
  return (
    <>
      <ShootListSearch list={list} />
      <ShootListPagination list={list} />
    </>
  );
}
