import { Text, View } from 'nsh';
import { Button, Input } from 'nsh/base';

export function Action(props: { label: string; onPress: () => void; id?: string; primary?: boolean; active?: boolean; disabled?: boolean; compact?: boolean }) {
  return <Button testID={props.id} accessibilityLabel={props.label} disabled={props.disabled} onPress={props.onPress}
    class={props.primary ? 'rounded-lg bg-[#375d4c] px-4 py-2.5 active:opacity-70' : props.active ? 'rounded-lg bg-[#e2ebe4] dark:bg-[#294034] px-3 py-2 active:opacity-70' : 'rounded-lg px-3 py-2 hover:bg-[#ebeee8] dark:hover:bg-[#27302b] active:opacity-60'}
    style={{ opacity: props.disabled ? 0.35 : 1 }}>
    <Text class={props.primary ? 'text-sm font-medium text-white' : props.active ? 'text-sm font-medium text-[#375d4c] dark:text-[#bfdbca]' : 'text-sm text-[#5b685f] dark:text-[#bac8be]'}>{props.label}</Text>
  </Button>;
}
export function Field(props: { value: string; onChange: (value: string) => void; placeholder?: string; id?: string; multiline?: boolean }) {
  return <Input testID={props.id} accessibilityLabel={props.placeholder} value={props.value} placeholder={props.placeholder}
    multiline={props.multiline} onChange={({ value }) => props.onChange(value)}
    class="rounded-lg border border-[#dfe5dd] dark:border-[#3c4941] bg-white dark:bg-[#202923] px-3 py-2.5 text-sm text-[#28392e] dark:text-[#dde8e0]"
    style={{ minHeight: props.multiline ? 96 : 40 }} />;
}
export function Label(props: { text: string }) { return <Text class="text-xs font-medium text-[#879187] dark:text-[#9bac9f]">{props.text}</Text>; }
export function Rule() { return <View class="h-px bg-[#e4e8e0] dark:bg-[#354139]" />; }
