// 크기와 상태를 갖춘 공통 버튼을 그리는 UI의 표시와 동작을 확인합니다.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Button, ButtonLink } from './button';
import { Icon } from '../../icons';

const Stack = ({ children }: { children: React.ReactNode }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>{children}</div>
);

const meta = {
  title: 'Components/Button',
  component: Button,
  parameters: {
    design: {
      type: 'figma',
      url: 'https://www.figma.com/design/cDXVLqZAaWwZeyIo5pqnNl/Manspick-OS?node-id=1-3',
    },
  },
  args: { children: '다음 단계로', onClick: fn() },
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Navigation: Story = {
  render: () => (
    <Stack>
      <ButtonLink size="sm" href="#preview">
        미리보기
      </ButtonLink>
      <ButtonLink size="sm" variant="primary" href="#field">
        현장 체크리스트
      </ButtonLink>
    </Stack>
  ),

  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByRole('link', { name: '미리보기' });
    await expect(link).toHaveAttribute('href', '#preview');
    await expect(link).toHaveAttribute('data-variant', 'secondary');
    const primary = within(canvasElement).getByRole('link', { name: '현장 체크리스트' });
    await expect(primary).toHaveAttribute('data-variant', 'primary');
  },
};

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    // 승인된 대비 예외가 다른 색상으로 넓어지지 않도록 원본 조합을 확인합니다.
    await expect(button).toHaveStyle({
      backgroundColor: 'rgb(45, 118, 246)',
      color: 'rgb(255, 255, 255)',
    });
    await expect(button).toHaveAttribute('data-contrast-exception', 'figma-blue500');
  },
};
export const Variants: Story = {
  render: () => (
    <Stack>
      {(['primary', 'secondary', 'kakao', 'naver', 'ghost', 'danger'] as const).map((variant) => (
        <Button
          key={variant}
          variant={variant}
          leadingIcon={
            variant === 'kakao' ? (
              <Icon name="ri/kakao-talk-fill" />
            ) : variant === 'naver' ? (
              <Icon name="si/naver" size={16} />
            ) : undefined
          }
        >
          {variant === 'kakao'
            ? '카카오로 문의하기'
            : variant === 'naver'
              ? '네이버 로그인'
              : variant}
        </Button>
      ))}
    </Stack>
  ),
};
export const Loading: Story = {
  args: { loading: true, children: '저장 중' },

  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button')).toBeDisabled();
  },
};
export const Keyboard: Story = {
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole('button');
    button.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
