import { useEffect, useState } from 'react';
import { Input, Modal } from 'antd';

interface Props {
  open: boolean;
  title: string;
  placeholder?: string;
  defaultValue?: string;
  okText?: string;
  onCancel: () => void;
  onOk: (value: string) => void;
}

/** 简单的文本输入弹窗（Electron 不支持 window.prompt，统一用它） */
export default function PromptDialog({ open, title, placeholder, defaultValue, okText, onCancel, onOk }: Props) {
  const [value, setValue] = useState(defaultValue ?? '');

  useEffect(() => {
    if (open) setValue(defaultValue ?? '');
  }, [open, defaultValue]);

  const submit = () => {
    const v = value.trim();
    if (!v) return;
    onOk(v);
  };

  return (
    <Modal
      open={open}
      title={title}
      okText={okText ?? '确定'}
      cancelText="取消"
      onCancel={onCancel}
      onOk={submit}
      okButtonProps={{ disabled: !value.trim() }}
      destroyOnClose
    >
      <Input
        autoFocus
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onPressEnter={submit}
        maxLength={80}
      />
    </Modal>
  );
}
