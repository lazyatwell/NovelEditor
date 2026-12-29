import { Canvas, Text, View, reduceMotion, token, windowSize } from 'nsh';
import { Button, Input, Select } from 'nsh/base';
import { isTheme, palettes, themeOptions, type Theme } from '../lib/themes.ts';

export function Spinner(props: { id: string }) {
  return <View
    testID={props.id}
    accessible={false}
    class="size-4 shrink-0 rounded-full border-2 border-primary"
    classList={{ 'animate-spin': !reduceMotion() }}
    style={{ borderTopColor: token('background') }}
  />;
}

export function ThemeSelect(props: { value: Theme; onChange: (value: Theme) => void }) {
  const title = () => themeOptions.find(option => option.value === props.value)!.title;
  return <Select
    accessibilityLabel="主题" items={themeOptions} value={props.value}
    onChange={({ value }) => { if (isTheme(value)) props.onChange(value); }}
    align="end" offset={4}
    popupClass="min-w-[160px] rounded-xl border border-border bg-popover p-1 shadow-md"
    backdropClass="bg-scrim/50"
    itemClass="h-12 justify-center rounded-lg px-3 selected:bg-secondary focus:ring-2 focus:ring-ring"
    trigger={<View testID="theme" class="h-12 shrink-0 flex-row items-center justify-center gap-1.5 rounded-lg px-2 hover:bg-muted active:opacity-70 focus-visible:ring-2 focus-visible:ring-ring">
      <View accessible={false} class="h-2 w-2 rounded-full bg-primary" />
      <Text class="text-sm font-medium text-foreground">{windowSize().width >= 600 ? title() : '主题'}</Text>
      <Canvas accessible={false} style={{ width: 12, height: 8 }} draw={cx => {
        cx.strokeStyle = token('muted-foreground'); cx.lineWidth = 1.6;
        cx.beginPath(); cx.moveTo(2, 2); cx.lineTo(6, 6); cx.lineTo(10, 2); cx.stroke();
      }} />
    </View>}
    renderItem={item => <View class="flex-row items-center gap-2">
      <View accessible={false} class="h-3 w-3 rounded-full" style={{ backgroundColor: isTheme(item.value) ? palettes[item.value].primary : undefined }} />
      <Text class="flex-1 text-sm text-popover-foreground">{item.title}</Text>
      <If when={item.value === props.value}><Text class="text-xs font-medium text-secondary-foreground">当前</Text></If>
    </View>}
  />;
}

export function Action(props: {
  label: string;
  onPress: () => void;
  id?: string;
  primary?: boolean;
  active?: boolean;
  disabled?: boolean;
  compact?: boolean;
  truncate?: boolean;
  touchTarget?: boolean;
}) {
  return (
    <Button
      testID={props.id}
      accessibilityLabel={props.label}
      selected={props.active}
      disabled={props.disabled}
      onPress={props.onPress}
      class={
        props.primary
          ? 'rounded-lg bg-primary px-4 py-2.5 hover:opacity-90 active:opacity-70 focus-visible:ring-2 focus-visible:ring-ring'
          : props.active
            ? 'rounded-lg bg-secondary px-3 py-2 active:opacity-70 focus-visible:ring-2 focus-visible:ring-ring'
            : 'rounded-lg px-3 py-2 hover:bg-muted active:opacity-60 focus-visible:ring-2 focus-visible:ring-ring'
      }
      style={{ opacity: props.disabled ? 0.35 : 1,
        ...(props.touchTarget ? { minHeight: 48, justifyContent: 'center' as const, alignItems: 'center' as const } : {}),
        ...(props.truncate ? { minWidth: 0, flexShrink: 1 } : {}) }}
    >
      <Text
        style={props.truncate ? { maxWidth: '100%', numberOfLines: 1 } : {}}
        class={
          props.primary
            ? 'text-sm font-medium text-primary-foreground'
            : props.active
              ? 'text-sm font-medium text-secondary-foreground'
              : 'text-sm text-muted-foreground'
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
      class="rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring"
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
    <View class="flex-row items-center rounded-lg border border-input bg-card focus-within:border-ring">
      <Input
        testID={props.id}
        accessibilityLabel={props.placeholder}
        placeholder={props.placeholder}
        class="flex-1 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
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
  return <Text class="text-xs font-medium text-muted-foreground">{props.text}</Text>;
}
export function Rule() {
  return <View class="h-px bg-border" />;
}

export function StatusIndicator(props: { id: string; label: string; complete: boolean }) {
  return <View class="shrink-0 flex-row items-center gap-1">
    <View accessible={false} class={props.complete ? 'h-2 w-2 rounded-full bg-status-complete' : 'h-2 w-2 rounded-full bg-status-pending'} />
    <Text testID={props.id} class="text-xs text-muted-foreground">{props.label}</Text>
  </View>;
}

export function UpdateBadge(props: { hint: string; busy: boolean; onPress: () => void }) {
  return <Button testID="available-update" accessibilityLabel={'发现新版本，' + props.hint}
    disabled={props.busy} onPress={props.onPress}
    class="h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-transparent hover:bg-muted focus-visible:border-ring active:opacity-60 disabled:opacity-50 md:h-8 md:w-8">
    <View testID="update-dot" accessible={false} class="h-2 w-2 rounded-full bg-status-pending" />
  </Button>;
}
