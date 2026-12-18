import { Tooltip } from 'antd';
import { PRESET_COLORS, cn } from '../utils';

interface Props {
  value?: string | null;
  onChange?: (value: string | null) => void;
  allowDefault?: boolean;
}

/** 预设色板选择器（受控组件，可直接放进 antd Form.Item） */
export default function ColorSwatches({ value, onChange, allowDefault = true }: Props) {
  return (
    <div className="swatches">
      {allowDefault && (
        <Tooltip title="恢复默认颜色">
          <button
            type="button"
            className={cn('swatch', 'swatch-default', !value && 'is-active')}
            onClick={() => onChange?.(null)}
          >
            默认
          </button>
        </Tooltip>
      )}
      {PRESET_COLORS.map((c) => (
        <Tooltip key={c} title={c}>
          <button
            type="button"
            className={cn('swatch', value === c && 'is-active')}
            style={{ background: c }}
            onClick={() => onChange?.(c)}
          />
        </Tooltip>
      ))}
    </div>
  );
}
