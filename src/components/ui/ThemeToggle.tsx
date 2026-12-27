import { Button, Label } from '@heroui/react'
import { HiOutlineMoon, HiOutlineSun } from 'react-icons/hi2'
import { ListBox, Select } from './Select'
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider'

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { mode, setMode, toggle, resolved } = useTheme()

  if (compact) {
    const next = resolved === 'dark' ? 'light' : 'dark'
    return (
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        onPress={toggle}
        aria-label={`Switch to ${next} theme`}
        className="h-8 w-8 min-w-8 rounded-[var(--radius-control)] text-fg-muted hover:bg-canvas-subtle hover:text-fg"
      >
        {resolved === 'dark' ? (
          <HiOutlineSun className="h-[18px] w-[18px]" aria-hidden />
        ) : (
          <HiOutlineMoon className="h-[18px] w-[18px]" aria-hidden />
        )}
      </Button>
    )
  }

  return (
    <Select
      className="w-[8.5rem]"
      selectedKey={mode}
      onSelectionChange={(key) => {
        if (key) setMode(String(key) as ThemeMode)
      }}
    >
      <Label className="sr-only">Theme</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          <ListBox.Item id="system" textValue="System">
            System
            <ListBox.ItemIndicator />
          </ListBox.Item>
          <ListBox.Item id="light" textValue="Light">
            Light
            <ListBox.ItemIndicator />
          </ListBox.Item>
          <ListBox.Item id="dark" textValue="Dark">
            Dark
            <ListBox.ItemIndicator />
          </ListBox.Item>
        </ListBox>
      </Select.Popover>
    </Select>
  )
}
