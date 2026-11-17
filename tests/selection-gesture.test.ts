import test from 'node:test';
import assert from 'node:assert/strict';
import {selectionEdgeAt, selectionScrollDelta} from '../lib/selection-gesture.ts';

test('expanded handles and selected text take the nearest endpoint; blank areas scroll', () => {
  const range={anchor:10,head:40}, anchor={x:50,y:30,width:0,height:25}, head={x:130,y:90,width:0,height:25};
  assert.equal(selectionEdgeAt({x:30,y:72},range,anchor,head,null,null),'anchor');
  assert.equal(selectionEdgeAt({x:150,y:125},range,anchor,head,null,null),'head');
  assert.equal(selectionEdgeAt({x:90,y:70},range,anchor,head,26,{x:90,y:60,width:0,height:25}),'head');
  assert.equal(selectionEdgeAt({x:90,y:70},range,anchor,head,20,{x:90,y:60,width:0,height:25}),'anchor');
  assert.equal(selectionEdgeAt({x:330,y:70},range,anchor,head,25,{x:90,y:60,width:0,height:25}),null);
  assert.equal(selectionEdgeAt({x:90,y:160},range,anchor,head,45,{x:90,y:150,width:0,height:25}),null);
  assert.equal(selectionEdgeAt({x:30,y:72},{anchor:10,head:10},anchor,head,null,null),null);
  assert.equal(selectionEdgeAt({x:90,y:70},{anchor:40,head:10},head,anchor,20,{x:90,y:60,width:0,height:25}),'head');
});

test('edge scrolling accelerates toward either edge and is bounded outside the viewport', () => {
  assert.equal(selectionScrollDelta(300,100,600),0);
  assert.ok(selectionScrollDelta(570,100,600)>0);
  assert.ok(selectionScrollDelta(590,100,600)>selectionScrollDelta(570,100,600));
  assert.equal(selectionScrollDelta(900,100,600),24);
  assert.equal(selectionScrollDelta(0,100,600),-24);
  assert.equal(selectionScrollDelta(1,0,0),0);
});
