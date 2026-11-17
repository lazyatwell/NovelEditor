import { View, Text, AnimatedValue, effect } from 'nsh';
import type { JSX } from 'nsh';
import { Button } from 'nsh/base';

/** Horizontal gestures reveal an action; vertical gestures remain list scrolling. */
export function SwipeEntry(props: {
  id: string; label: string; opened: boolean; onReveal: () => void; onClose: () => void;
  onOpen: () => void; onDelete: () => void; children: JSX.Element; selected?: boolean; compact?: boolean;
}) {
  const offset = new AnimatedValue(0);
  const translate = offset.interpolate({ inputRange: [-80, 0], outputRange: [-80, 0], extrapolate: 'clamp' });
  let swiping = false;
  let moved = false;
  let start = { x: 0, y: 0 };
  let initialOffset = 0;
  const displacement = (x: number) => Math.max(-80, Math.min(0, initialOffset + x - start.x));
  effect(() => { offset.set(props.opened ? -80 : 0); });
  return <View testID={`swipe-${props.id}`} class="relative overflow-hidden rounded-xl">
    <If when={props.opened}><Button testID={`delete-${props.id}`} accessibilityLabel={`删除${props.label}`}
      onPress={props.onDelete} class="absolute right-0 top-0 bottom-0 w-20 bg-[#b64b40] items-center justify-center">
      <Text class="text-sm font-semibold text-white">删除</Text>
    </Button></If>
    <View panActivation={{ activeOffsetX: 12, failOffsetY: 10 }}
      onTouchStartCapture={(event) => { moved = false; initialOffset = props.opened ? -80 : 0; start = { x: event.pageX, y: event.pageY }; }}
      onTouchMoveCapture={(event) => { if (Math.hypot(event.pageX - start.x, event.pageY - start.y) > 8) moved = true; }}
      style={{ transform: [{ translateX: translate }] }}
      onResponderGrant={() => { swiping = true; return true; }}
      onResponderMove={(event) => { moved = true; offset.set(displacement(event.pageX)); }}
      onResponderTerminationRequest={() => false}
      onResponderTerminate={() => { swiping = false; offset.set(props.opened ? -80 : 0); }}
      onResponderRelease={(event) => {
        swiping = false;
        const opened = displacement(event.pageX) < -32;
        if (opened) props.onReveal(); else props.onClose();
        offset.set(opened ? -80 : 0);
      }}>
      <Button testID={props.id} accessibilityLabel={`打开${props.label}`}
        onPress={() => { if (swiping || moved) return; if (props.opened) props.onClose(); else props.onOpen(); }}
        class={`overflow-hidden rounded-xl ${props.compact ? 'p-3' : 'border border-[#dfe5dd] dark:border-[#3c4941] p-4'} ${props.selected ? 'bg-[#e1e9dc] dark:bg-[#334735]' : props.compact ? 'bg-[#f2f5ed] dark:bg-[#1c2820]' : 'bg-white dark:bg-[#222b25]'}`}>
        <View style={{ transform: [{ translateX: translate.mul(-1) }], paddingRight: props.opened ? 80 : 0 }}>{props.children}</View>
      </Button>
    </View>
  </View>;
}
