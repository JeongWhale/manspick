// 열림 상태에 따라 대화상자·서랍·바텀시트를 띄우는 UI의 표시와 동작을 확인합니다.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../../components/button';
import { TextField } from '../text-field';
import { Dialog } from './dialog';

const meta = {
  title: 'Patterns/Dialog',
  component: Dialog,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'modal·drawer·sheet가 같은 native dialog 접근성 동작을 사용합니다. sheet는 Figma 회원 혜택 바텀시트(613:823)의 손잡이·아래 닫기 문구를 따릅니다. 운영 Figma M-2 파일 링크 drawer 확인값은 너비 520, surface #141416, padding 24, gap 16, border white 16%, radius 20입니다. 전체 viewport 높이와 모바일 전체 너비는 반응형 구현 보완입니다. 링크 저장·발송·인가 기능은 포함하지 않습니다.',
      },
    },
  },
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Confirmation: Story = {
  name: '짧은 확인 질문',
  args: {
    open: false,

    onOpenChange: () => undefined,

    presentation: 'confirmation',
    title: '변경 사항을 저장할까요?',
  },

  render: function ConfirmationExample(args) {
    const [open, setOpen] = useState(args.open);
    return (
      <>
        <Button onClick={() => setOpen(true)}>확인창 열기</Button>
        <Dialog
          {...args}
          open={open}
          onOpenChange={setOpen}
          actions={
            <>
              <Button onClick={() => setOpen(false)}>예</Button>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                아니오
              </Button>
            </>
          }
        />
      </>
    );
  },

  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: '확인창 열기' });
    await userEvent.click(trigger);
    const dialog = await canvas.findByRole('dialog', { name: '변경 사항을 저장할까요?' });
    await expect(within(dialog).getByRole('heading')).toHaveFocus();
    await expect(within(dialog).getAllByRole('button')).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button', { name: '아니오' }));
    await waitFor(() => expect(dialog).not.toBeVisible());
    await expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
  },
};

function DrawerExample() {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  return (
    <div>
      <style>{'.dialog-consumer-layout { display: grid; }'}</style>
      <Button onClick={() => setOpen(true)}>파일 링크 관리 열기</Button>
      <Dialog
        className="dialog-consumer-layout"
        open={open}
        onOpenChange={setOpen}
        presentation="drawer"
        title="파일 링크 관리"
        description="고객에게 안내할 파일 링크를 확인해주세요."
        actions={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button onClick={() => setOpen(false)}>확인</Button>
          </>
        }
      >
        <TextField
          label="파일 링크"
          type="url"
          value={link}
          onValueChange={setLink}
          placeholder="https://"
          hint="이 예시에서는 값을 저장하거나 외부에 전송하지 않습니다."
        />
        <p>Escape로 닫으면 이 패널을 열었던 버튼으로 포커스가 돌아갑니다.</p>
      </Dialog>
    </div>
  );
}

export const FileLinkDrawer: Story = {
  name: 'Drawer · 파일 링크/Escape/포커스 복귀',
  args: {
    open: false,

    onOpenChange: () => undefined,

    presentation: 'drawer',
    title: '파일 링크 관리',
    children: null,
  },

  render: () => <DrawerExample />,

  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: '파일 링크 관리 열기' });
    const closedDialog = canvasElement.querySelector('dialog');
    await expect(closedDialog).not.toBeVisible();
    await userEvent.click(trigger);
    const dialog = await canvas.findByRole('dialog', { name: '파일 링크 관리' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('data-presentation', 'drawer');
    await expect(dialog).toContainElement(canvasElement.ownerDocument.activeElement as HTMLElement);
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: '파일 링크' }),
      'https://example.com/demo',
    );

    if ('__vitest_browser_runner__' in globalThis) {
      // Trusted provider keyboard input exercises the browser's native Escape dismissal.
      const { userEvent: browserUserEvent } = await import('@vitest/browser/context');
      await browserUserEvent.keyboard('{Escape}');
    } else {
      // The interactive preview uses synthetic events; native Escape is tested by Chromium above.
      await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    }

    await waitFor(() => expect(dialog).not.toBeVisible());
    await expect(trigger).toHaveFocus();
  },
};

function SheetExample() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button onClick={() => setOpen(true)}>회원 혜택 보기</Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        presentation="sheet"
        title="회원이 되면 이런 점이 좋아요"
        description="카카오·네이버·구글 계정으로 바로 시작할 수 있어요."
      >
        <p>시트 본문은 화면에서 채웁니다.</p>
      </Dialog>
    </div>
  );
}

export const BenefitSheet: Story = {
  name: 'Sheet · 회원 혜택/아래 닫기',
  args: {
    open: false,

    onOpenChange: () => undefined,

    presentation: 'sheet',
    title: '회원이 되면 이런 점이 좋아요',
    children: null,
  },

  render: () => <SheetExample />,

  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: '회원 혜택 보기' });
    await userEvent.click(trigger);
    const dialog = await canvas.findByRole('dialog', { name: '회원이 되면 이런 점이 좋아요' });
    await expect(dialog).toHaveAttribute('data-presentation', 'sheet');
    await expect(within(dialog).getAllByRole('button', { name: '닫기' })).toHaveLength(1);
    await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(dialog).not.toBeVisible());
    await expect(trigger).toHaveFocus();
  },
};

function NestedDialogsExample() {
  const [detail, setDetail] = useState(false);
  const [editor, setEditor] = useState(false);
  return (
    <>
      <Button onClick={() => setDetail(true)}>촬영 상세 열기</Button>
      <Dialog open={detail} onOpenChange={setDetail} title="촬영 상세">
        <Button onClick={() => setEditor(true)}>담당자 변경</Button>
        <Dialog open={editor} onOpenChange={setEditor} title="담당자 변경">
          <p>촬영을 담당할 직원을 선택합니다.</p>
        </Dialog>
      </Dialog>
    </>
  );
}

export const NestedDialogs: Story = {
  name: 'Modal · 안쪽 창 닫기와 포커스 복귀',
  args: {
    open: false,

    onOpenChange: () => undefined,

    title: '촬영 상세',
    children: null,
  },

  render: () => <NestedDialogsExample />,

  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: '촬영 상세 열기' });
    await userEvent.click(trigger);
    const detail = await canvas.findByRole('dialog', { name: '촬영 상세' });
    const edit = within(detail).getByRole('button', { name: '담당자 변경' });
    await userEvent.click(edit);
    const editor = await canvas.findByRole('dialog', { name: '담당자 변경' });
    await userEvent.click(within(editor).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(editor).not.toBeVisible());
    await expect(detail).toBeVisible();
    await expect(edit).toHaveFocus();
    await userEvent.click(within(detail).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(detail).not.toBeVisible());
    await expect(trigger).toHaveFocus();
  },
};
