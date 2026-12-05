import { Button, Label } from '@heroui/react'
import { ListBox, Select } from './Select'
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider'

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { mode, setMode, toggle, resolved } = useTheme()

  if (compact) {
    return (
      <Button variant="ghost" size="sm" onPress={toggle} aria-label={`Switch to ${resolved === 'dark' ? 'light' : 'dark'} theme`}>
        {resolved === 'dark' ? 'Light' : 'Dark'}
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