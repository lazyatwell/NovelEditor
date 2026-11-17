import { Canvas, Text, View, token } from 'nsh';
import { Button, Input } from 'nsh/base';

export function Action(props: {
  label: string;
  onPress: () => void;
  id?: string;
  primary?: boolean;
  active?: boolean;
  disabled?: boolean;
  compact?: boolean;
  truncate?: boolean;
}) {
  return (
    <Button
      testID={props.id}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      class={
        props.primary
          ? 'rounded-lg bg-[#375d4c] px-4 py-2.5 active:opacity-70'
          : props.active
            ? 'rounded-lg bg-[#e2ebe4] dark:bg-[#294034] px-3 py-2 active:opacity-70'
            : 'rounded-lg px-3 py-2 hover:bg-[#ebeee8] dark:hover:bg-[#27302b] active:opacity-60'
      }
      style={{ opacity: props.disabled ? 0.35 : 1, ...(props.truncate ? { minWidth: 0, flexShrink: 1 } : {}) }}
    >
      <Text
        style={props.truncate ? { maxWidth: '100%', numberOfLines: 1 } : {}}
        class={
          props.primary
            ? 'text-sm font-medium text-white'
            : props.active
              ? 'text-sm font-medium text-[#375d4c] dark:text-[#bfdbca]'
              : 'text-sm text-[#5b685f] dark:text-[#bac8be]'
        }
      >
        {props.label}
      </Text>
    </Button>
  );
}
export function Field(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  multiline?: boolean;
  height?: number;
  masked?: boolean;
  maxLength?: number;
}) {
  return (
    <Input
      testID={props.id}
      accessibilityLabel={props.placeholder}
      value={props.value}
      placeholder={props.placeholder}
      maxLength={props.maxLength}
      multiline={props.multiline}
      masked={props.masked}
      autoCorrect={props.masked ? false : undefined}
      onChange={({ value }) => props.onChange(value)}
      class="rounded-lg border border-[#dfe5dd] dark:border-[#3c4941] bg-white dark:bg-[#202923] px-3 py-2.5 text-sm text-[#28392e] dark:text-[#dde8e0]"
      style={{
        minHeight: props.multiline ? 96 : 40,
        ...(props.height ? { height: props.height, maxHeight: props.height } : {}),
      }}
    />
  );
}
export function PasswordField(props: {
  id: string;
  value: string;
  placeholder: string;
  visible: boolean;
  toggle: () => void;
  onChange: (v: string) => void;
}) {
  return (
    <View class="flex-row items-center rounded-lg border border-border bg-background focus-within:border-primary">
      <Input
        testID={props.id}
        accessibilityLabel={props.placeholder}
        placeholder={props.placeholder}
        class="flex-1 px-3 py-2 text-sm text-foreground"
        style={{ minHeight: 44 }}
        maxLength={50}
        value={props.value}
        masked={!props.visible}
        autoCorrect={false}
        autoCapitalize="none"
        onChange={({ value }) => props.onChange(value)}
      />
      <Button
        testID={props.id + '-visibility'}
        accessibilityLabel={props.visible ? '隐藏密码' : '显示密码'}
        onPress={props.toggle}
        class="w-11 h-11 shrink-0 items-center justify-center rounded-md hover:bg-muted active:opacity-70 focus-visible:bg-muted"
      >
        <Canvas
          style={{ width: 22, height: 22 }}
          draw={(cx) => {
            cx.strokeStyle = token('muted-foreground');
            cx.lineWidth = 1.7;
            cx.beginPath();
            cx.moveTo(1.5, 11);
            cx.bezierCurveTo(6, 2.5, 16, 2.5, 20.5, 11);
            cx.bezierCurveTo(16, 19.5, 6, 19.5, 1.5, 11);
            cx.stroke();
            cx.beginPath();
            cx.arc(11, 11, 2.8, 0, Math.PI * 2);
            cx.stroke();
            if (props.visible) {
              cx.beginPath();
              cx.moveTo(3, 3);
              cx.lineTo(19, 19);
              cx.stroke();
            }
          }}
        />
      </Button>
    </View>
  );
}
export function Label(props: { text: string }) {
  return <Text class="text-xs font-medium text-[#879187] dark:text-[#9bac9f]">{props.text}</Text>;
}
export function Rule() {
  return <View class="h-px bg-[#e4e8e0] dark:bg-[#354139]" />;
}

export function StatusIndicator(props: { id: string; label: string; complete: boolean }) {
  return <View class="shrink-0 flex-row items-center gap-1">
    <View accessible={false} class={props.complete ? 'h-2 w-2 rounded-full bg-status-complete' : 'h-2 w-2 rounded-full bg-status-pending'} />
    <Text testID={props.id} class="text-xs text-muted-foreground">{props.label}</Text>
  </View>;
}

export function UpdateBadge(props: { hint: string; busy: boolean; onPress: () => void }) {
  return <Button testID="available-update" accessibilityLabel={'发现新版本，' + props.hint}
    disabled={props.busy} onPress={props.onPress} hitSlop={{ top: 12, bottom: 12 }}
    class="rounded-md border border-transparent bg-accent px-1.5 py-1 hover:bg-secondary focus-visible:border-primary active:opacity-60 disabled:opacity-50">
    <Text class="text-xs font-medium text-accent-foreground">发现新版本</Text>
  </Button>;
}
