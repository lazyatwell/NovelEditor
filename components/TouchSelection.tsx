import { View, signal, cleanup, platform } from 'nsh';
import type { JSX, ViewRef, GestureResponderEvent } from 'nsh';
import { setTextSelection } from 'nsh/base';
import type { createRichEditor } from 'nsh/base';
import type { RichNode } from '../lib/model.ts';
import { textRangeAt, textBoundary } from '../lib/selection.ts';

type Point = { x: number; y: number };
type Rect = Point & { width: number; height: number };

// NSH 0.4's RichEditor only claims desktop drags; phone drags scroll. Add a
// long-press gesture and range handles without replacing its document/input.
export function TouchSelection(props: { editor: ReturnType<typeof createRichEditor>; height: number; children: JSX.Element }) {
  const editor = props.editor;
  const mobile = platform.os === 'android' || platform.os === 'ios';
  let root!: ViewRef;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tracking: ReturnType<typeof setInterval> | undefined;
  let origin: Point | undefined;
  let range: { anchor: number; head: number } | null = null;
  let dragging: 'anchor' | 'head' | null = null;
  let longPress = false;
  let measuring = false;
  const handles = signal<{ anchor: Point | null; head: Point | null }>({ anchor: null, head: null });
  const cancelTimer = () => { if (timer) clearTimeout(timer); timer = undefined; };
  const refresh = async () => {
    if (disposed || measuring || !mobile) return;
    measuring = true;
    try {
      const box = await root.measure();
      if (disposed || !box) return;
      const selection = editor.selection;
      if (selection.type !== 'text' || selection.anchor === selection.head) {
        handles.set({ anchor: null, head: null }); return;
      }
      const point = (pos: number | undefined): Point | null => {
        if (typeof pos !== 'number') return null;
        const caret = editor.pageCoordsAtPos(pos) as Rect | null;
        if (!caret) return null;
        const x = caret.x - box.pagePosition.x, y = caret.y + caret.height - box.pagePosition.y;
        return y < 0 || y > box.bounds.size.height || x < 0 || x > box.bounds.size.width ? null : { x, y };
      };
      handles.set({ anchor: point(selection.anchor), head: point(selection.head) });
    } finally { measuring = false; }
  };
  const changed = () => {
    if (!mobile) return;
    const s = editor.selection;
    const selected = s.type === 'text' && s.anchor !== s.head;
    if (selected && !tracking) tracking = setInterval(() => { void refresh(); }, 80);
    if (!selected && tracking) { clearInterval(tracking); tracking = undefined; }
    void refresh();
  };
  editor.on('selectionUpdate', changed);
  const selectAt = (point: Point) => {
    if (!mobile || editor.composing) return;
    const pos = editor.posAtPageCoords(point);
    if (pos === null) return;
    range = textRangeAt(editor.getJSON() as RichNode, pos);
    if (!range) return;
    longPress = true;
    editor.run(setTextSelection(range.anchor, range.head));
    void refresh();
  };
  const start = (event: GestureResponderEvent) => {
    if (!mobile || dragging) return;
    cancelTimer(); longPress = false; range = null;
    origin = { x: event.pageX, y: event.pageY };
    const point = origin;
    timer = setTimeout(() => { timer = undefined; selectAt(point); }, 450);
  };
  const extend = (point: Point, edge: 'anchor' | 'head') => {
    const pos = editor.posAtPageCoords(point);
    if (pos === null || !range) return;
    range[edge] = textBoundary(editor.getJSON() as RichNode, pos);
    editor.run(setTextSelection(range.anchor, range.head));
    void refresh();
  };
  const move = (event: GestureResponderEvent) => {
    if (longPress) extend({ x: event.pageX, y: event.pageY }, 'head');
    else if (origin && Math.hypot(event.pageX - origin.x, event.pageY - origin.y) > 8) cancelTimer();
  };
  const finish = () => {
    cancelTimer(); origin = undefined;
    // A stationary hold also ends in the underlying editor's native tap. Apply
    // the range after that tap, otherwise it immediately collapses the selection.
    if (longPress && range) {
      const selected = { ...range };
      timer = setTimeout(() => {
        timer = undefined;
        if (!disposed) editor.run(setTextSelection(selected.anchor, selected.head));
      }, 0);
    }
    longPress = false;
  };
  cleanup(() => { disposed = true; cancelTimer(); if (tracking) clearInterval(tracking); });
  return <View testID="touch-manuscript" ref={root} class="shrink-0 relative" style={{ height: props.height }} onLayout={changed}
    onTouchStartCapture={start} onTouchMoveCapture={move} onTouchEndCapture={finish}
    onTouchCancelCapture={() => { cancelTimer(); longPress = false; }}
    onLongPress={(e) => selectAt(e.pagePosition)}
    onMoveShouldSetResponderCapture={() => longPress}
    onResponderMove={move} onResponderRelease={finish}
    onResponderTerminationRequest={() => !longPress}>
    {props.children}
    <Each of={mobile ? ['anchor', 'head'] as const : []}>{(edge) =>
      <If when={handles()[edge()]}><View testID={`selection-${edge()}`} accessibilityLabel={edge() === 'anchor' ? '选区起点' : '选区终点'}
        class="absolute w-11 h-11 items-center justify-start"
        style={{ left: (handles()[edge()]?.x ?? 0) - 22, top: (handles()[edge()]?.y ?? 0) - 2 }}
        onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
        onTouchStart={(e) => e.stopPropagation()}
        onResponderGrant={() => {
          cancelTimer(); dragging = edge(); longPress = false;
          const s = editor.selection;
          range = { anchor: s.anchor ?? 1, head: s.head ?? 1 };
        }}
        onResponderMove={(e) => extend({ x: e.pageX, y: e.pageY - 12 }, edge())}
        onResponderRelease={() => { dragging = null; }} onResponderTerminate={() => { dragging = null; }}>
        <View class="w-1 h-2 bg-[#375d4c]" /><View class="w-5 h-5 rounded-full bg-[#375d4c] border-2 border-white" />
      </View></If>
    }</Each>
  </View>;
}
