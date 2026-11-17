import { View, signal, cleanup, platform, host } from 'nsh';
import type { JSX, ViewRef, GestureResponderEvent } from 'nsh';
import { setTextSelection } from 'nsh/base';
import type { createRichEditor } from 'nsh/base';
import type { RichNode } from '../lib/model.ts';
import { textRangeAt, textBoundaryResolver } from '../lib/selection.ts';
import { selectionEdgeAt } from '../lib/selection-gesture.ts';

type Point = { x: number; y: number };
type Rect = Point & { width: number; height: number };

// NSH 0.4's RichEditor only claims desktop drags; phone drags scroll. Add a
// long-press gesture and range handles without replacing its document/input.
export function TouchSelection(props: { editor: ReturnType<typeof createRichEditor>; height: number; children: JSX.Element; onSelectionDrag?: (active: boolean) => void; onDragPoint?: (point: Point) => Promise<{ point: Point; scrolled: boolean }>; onTapStart?: (point: Point, contentOrigin: Point) => void; onTap?: (point: Point) => void }) {
  const editor = props.editor;
  const mobile = platform.os === 'android' || platform.os === 'ios';
  let root!: ViewRef;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;
  let documentGeneration = 0;
  let tracking: ReturnType<typeof setInterval> | undefined;
  let origin: Point | undefined;
  let range: { anchor: number; head: number } | null = null;
  let dragging: 'anchor' | 'head' | null = null;
  let contentOrigin: Point | undefined;
  let contentSize: { width: number; height: number } | undefined;
  let boundary = textBoundaryResolver(editor.getJSON() as RichNode);
  editor.on('update', () => { documentGeneration++; boundary = textBoundaryResolver(editor.getJSON() as RichNode); });
  let dragOffset: Point = { x: 0, y: 0 };
  let finger: Point | undefined;
  let autoScroll: ReturnType<typeof setInterval> | undefined;
  let scrolling = false;
  let dragGeneration = 0;
  let fingerGeneration = 0;
  let frame: ReturnType<typeof setTimeout> | undefined;
  let longPress = false;
  let measuring = false;
  let tapOrigin: Point | undefined;
  let tapStarted = 0;
  let tapMoved = false;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  let tapGeneration = 0;
  let tapPreparation: Promise<void> | undefined;
  const handles = signal<{ anchor: Point | null; head: Point | null }>({ anchor: null, head: null });
  const cancelTimer = () => { if (timer) clearTimeout(timer); timer = undefined; };
  const refresh = async (measure = false) => {
    if (disposed || measuring || !mobile) return;
    measuring = true;
    try {
      if (measure || !contentOrigin || !contentSize) {
        const box = await root.measure();
        if (disposed || !box) return;
        contentOrigin = box.pagePosition;
        contentSize = box.bounds.size;
      }
      const selection = editor.selection;
      if (selection.type !== 'text' || selection.anchor === selection.head) {
        handles.set({ anchor: null, head: null }); return;
      }
      const point = (pos: number | undefined): Point | null => {
        if (typeof pos !== 'number') return null;
        const caret = editor.coordsAtPos(pos) as Rect | null;
        if (!caret) return null;
        const x = caret.x, y = caret.y + caret.height;
        return y < 0 || y > contentSize!.height || x < 0 || x > contentSize!.width ? null : { x, y };
      };
      const next = { anchor: point(selection.anchor), head: point(selection.head) }, previous = handles();
      if (next.anchor?.x !== previous.anchor?.x || next.anchor?.y !== previous.anchor?.y || next.head?.x !== previous.head?.x || next.head?.y !== previous.head?.y) handles.set(next);
    } finally { measuring = false; }
  };
  const changed = () => {
    if (!mobile) return;
    const s = editor.selection;
    const selected = s.type === 'text' && s.anchor !== s.head;
    if (selected && !tracking) tracking = setInterval(() => { if (!dragging && !longPress) void refresh(true); }, 80);
    if (!selected && tracking) { clearInterval(tracking); tracking = undefined; }
    void refresh();
  };
  editor.on('selectionUpdate', changed);
  const atPoint = (point: Point) => contentOrigin
    ? editor.posAtCoords({ x: point.x - contentOrigin.x, y: point.y - contentOrigin.y }) : editor.posAtPageCoords(point);
  const endDrag = () => {
    flushDrag();
    const wasDragging = !!dragging || longPress;
    dragging = null; finger = undefined; dragGeneration++;
    if (autoScroll) clearInterval(autoScroll); autoScroll = undefined;
    if (wasDragging) props.onSelectionDrag?.(false);
  };
  const startAutoScroll = () => {
    if (autoScroll) return;
    const generation = ++dragGeneration;
    autoScroll = setInterval(() => {
      if (!finger || scrolling || !props.onDragPoint) return;
      scrolling = true;
      const version = fingerGeneration;
      void (async () => {
        try {
          const result = await props.onDragPoint!(finger!);
          if (disposed || generation !== dragGeneration) return;
          if (result.scrolled) {
            const box = await root.measure();
            if (disposed || generation !== dragGeneration || !box) return;
            contentOrigin = box.pagePosition;
          }
          if (version !== fingerGeneration) return;
          const point = result.point;
          if (dragging) extend({ x: point.x + dragOffset.x, y: point.y + dragOffset.y }, dragging);
          else if (longPress && (tapMoved || result.scrolled)) extend(point, 'head');
        } finally { scrolling = false; }
      })();
    }, 40);
  };
  const beginDrag = (event: GestureResponderEvent, forced?: 'anchor' | 'head') => {
    if (!mobile || editor.composing) return false;
    if (dragging) return true;
    const s = editor.selection;
    if (s.type !== 'text' || s.anchor === s.head || !contentOrigin) return false;
    const selected = { anchor: s.anchor ?? 1, head: s.head ?? 1 };
    const point = { x: event.pageX - contentOrigin.x, y: event.pageY - contentOrigin.y };
    const hit = editor.posAtCoords(point);
    const edge = forced ?? selectionEdgeAt(point, selected,
      editor.coordsAtPos(selected.anchor) as Rect | null, editor.coordsAtPos(selected.head) as Rect | null,
      hit, hit === null ? null : editor.coordsAtPos(hit) as Rect | null);
    if (!edge) return false;
    cancelTimer(); longPress = false; dragging = edge; range = selected;
    const caret = editor.coordsAtPos(selected[edge]) as Rect | null;
    dragOffset = caret ? { x: caret.x - point.x, y: caret.y + caret.height / 2 - point.y } : { x: 0, y: 0 };
    props.onSelectionDrag?.(true);
    finger = { x: event.pageX, y: event.pageY }; startAutoScroll();
    return true;
  };
  const selectAt = (point: Point) => {
    if (!mobile || editor.composing || dragging || (longPress && tapMoved)) return;
    // Native recognition can provide a fresher coordinate than the initial
    // timer. Re-hit-test a stationary hold, but never restart a moving drag.
    const pos = atPoint(point);
    if (pos === null) return;
    range = textRangeAt(editor.getJSON() as RichNode, pos);
    if (!range) return;
    longPress = true;
    finger = point; startAutoScroll();
    props.onSelectionDrag?.(true);
    editor.run(setTextSelection(range.anchor, range.head));
    void refresh();
  };
  const start = (event: GestureResponderEvent) => {
    if (restoreTimer) clearTimeout(restoreTimer); restoreTimer = undefined;
    beginDrag(event);
    tapOrigin = { x: event.pageX, y: event.pageY }; tapStarted = Date.now(); tapMoved = false;
    const generation = ++tapGeneration, point = tapOrigin;
    // Use the measured content origin: native page-coordinate caches can retain
    // the old safe-area offset after rotation. This observer never claims the touch.
    tapPreparation = props.onTapStart ? root.measure().then((box) => {
      if (box && !disposed && generation === tapGeneration) { contentOrigin = box.pagePosition; props.onTapStart?.(point, box.pagePosition); }
    }) : undefined;
    if (!mobile || dragging) return;
    cancelTimer(); longPress = false; range = null;
    origin = { x: event.pageX, y: event.pageY };
    const selectionPoint = origin;
    timer = setTimeout(() => { timer = undefined; selectAt(selectionPoint); }, 450);
  };
  const extend = (point: Point, edge: 'anchor' | 'head') => {
    const pos = atPoint(point);
    if (pos === null || !range) return;
    range[edge] = boundary(pos);
    if (editor.selection.anchor === range.anchor && editor.selection.head === range.head) return;
    editor.run(setTextSelection(range.anchor, range.head));
  };
  // Capture and responder can report the same move. Keep only the newest point
  // per frame, and commit the last point synchronously before release.
  const flushDrag = () => {
    if (!frame) return;
    clearTimeout(frame); frame = undefined;
    if (!finger || disposed) return;
    if (dragging) extend({ x: finger.x + dragOffset.x, y: finger.y + dragOffset.y }, dragging);
    else if (longPress && tapMoved) extend(finger, 'head');
  };
  const move = (event: GestureResponderEvent) => {
    if (dragging || longPress) {
      finger = { x: event.pageX, y: event.pageY }; fingerGeneration++;
      if (!frame) frame = setTimeout(flushDrag, 16);
    }
    if (tapOrigin && Math.hypot(event.pageX - tapOrigin.x, event.pageY - tapOrigin.y) > 8) tapMoved = true;
    if (!dragging && !longPress && origin && Math.hypot(event.pageX - origin.x, event.pageY - origin.y) > 8) cancelTimer();
  };
  const finish = (event: GestureResponderEvent) => {
    flushDrag();
    // Claiming a near-selection touch must not turn a stationary tap into a
    // handle drag: the same single tap still places the caret.
    if (dragging && !tapMoved && Date.now() - tapStarted < 450) {
      const position = atPoint({ x: event.pageX, y: event.pageY });
      endDrag();
      if (position !== null) editor.run(setTextSelection(position));
    }
    if (tapOrigin && !tapMoved && !longPress && !dragging && Date.now() - tapStarted < 450) {
      const point = { x: event.pageX, y: event.pageY };
      const generation = tapGeneration, prepared = tapPreparation;
      if (tapTimer) clearTimeout(tapTimer);
      tapTimer = setTimeout(() => {
        tapTimer = undefined;
        void Promise.resolve(prepared).then(async () => {
          if (disposed || generation !== tapGeneration) return;
          if (mobile) {
            const position = atPoint(point);
            if (position !== null) {
              editor.run(setTextSelection(position));
              if (platform.os === 'android' && host.available()) await host.call('editor.cursorTap', {}).catch(() => {});
              if (!disposed && generation === tapGeneration) editor.focus();
            }
          }
          props.onTap?.(point);
        });
      }, 0);
    }
    tapOrigin = undefined;
    cancelTimer(); origin = undefined;
    // A stationary hold also ends in the underlying editor's native tap. Apply
    // the range after that tap, otherwise it immediately collapses the selection.
    if (longPress && range) {
      const selected = { ...range };
      const generation = tapGeneration, documentVersion = documentGeneration;
      if (restoreTimer) clearTimeout(restoreTimer);
      // A duplicate responder release must not cancel the capture release's
      // restoration after the native tap. New touches/edits still invalidate it.
      restoreTimer = setTimeout(() => {
        restoreTimer = undefined;
        if (!disposed && generation === tapGeneration && documentVersion === documentGeneration) editor.run(setTextSelection(selected.anchor, selected.head));
      }, 0);
    }
    endDrag();
    longPress = false;
  };
  const cancel = () => { cancelTimer(); tapOrigin = undefined; tapGeneration++; endDrag(); longPress = false; };
  cleanup(() => { disposed = true; cancelTimer(); endDrag(); if (tracking) clearInterval(tracking); if (tapTimer) clearTimeout(tapTimer); if (restoreTimer) clearTimeout(restoreTimer); });
  return <View testID="touch-manuscript" ref={root} class="shrink-0 relative" style={{ height: props.height }} onLayout={() => { contentSize = undefined; void refresh(true); changed(); }}
    onTouchStartCapture={start} onTouchMoveCapture={move} onTouchEndCapture={finish}
    onTouchCancelCapture={cancel}
    onLongPress={(e) => selectAt(e.pagePosition)}
    onStartShouldSetResponderCapture={(event) => beginDrag(event)}
    onMoveShouldSetResponderCapture={() => !!dragging || longPress}
    onResponderGrant={() => true}
    onResponderMove={move} onResponderRelease={finish}
    onResponderTerminate={cancel} onResponderTerminationRequest={() => !longPress && !dragging}>
    {props.children}
    <Each of={mobile ? ['anchor', 'head'] as const : []}>{(edge) =>
      <If when={handles()[edge()]}><View testID={`selection-${edge()}`} accessibilityLabel={edge() === 'anchor' ? '选区起点' : '选区终点'}
        class="absolute w-11 h-11 items-center justify-start"
        style={{ left: (handles()[edge()]?.x ?? 0) - 22, top: (handles()[edge()]?.y ?? 0) - 2 }}
        onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
        onTouchStart={(e) => e.stopPropagation()}
        onResponderGrant={(event) => { beginDrag(event, edge()); return true; }}
        onResponderMove={move}
        onResponderRelease={endDrag} onResponderTerminate={cancel}>
        <View class="w-1 h-2 bg-[#375d4c]" /><View class="w-5 h-5 rounded-full bg-[#375d4c] border-2 border-white" />
      </View></If>
    }</Each>
  </View>;
}
