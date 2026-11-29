// 진행 단계와 현재 위치를 표시하는 공통 컴포넌트입니다.
import { Icon } from '../../icons';

export function Steps({ active, labels }: { active: number; labels: readonly string[] }) {
  return (
    <ol className="steps" aria-label="진행 단계" role="list">
      {labels.map((label, index) => (
        <li
          key={label}
          className={index + 1 === active ? 'current' : index + 1 < active ? 'complete' : ''}
          aria-current={index + 1 === active ? 'step' : undefined}
        >
          <span aria-hidden={index + 1 < active ? undefined : true}>
            {index + 1 < active ? <Icon name="solar/check-circle-bold" label="완료" /> : index + 1}
          </span>
          <strong>{label}</strong>
        </li>
      ))}
    </ol>
  );
}
