import { mount, setColorScheme, setTheme, View } from 'nsh';
import { createNavStack, NavPage, NavStack } from 'nsh/base';
import { Action } from '../components/ui.tsx';
import { clone, document, initialWorkspace } from '../lib/model.ts';
import { conflictPlan } from '../lib/sync-conflicts.ts';
import { themeTokens } from '../lib/themes.ts';
import { ManualConflictPage } from '../pages/ManualConflict.tsx';

// Render the real comparison page without needing a Windows login or a live server.
function Preview() {
  const nav = createNavStack(['start']);
  const base = initialWorkspace(), book = base.books[0];
  book.title = '海岸线';
  book.chapters[0].title = '灯塔';
  book.chapters[0].doc = document('海边起风了。\n她沿着小径向前走。\n远处有一盏灯。');
  const local = clone(base), cloud = clone(base);
  local.books[0].chapters[0].doc = document('傍晚，风从海上吹来，掠过她的衣角。\n她沿着小径向前走。\n灯塔亮了。');
  cloud.books[0].chapters[0].doc = document('海风从山岬那头卷来，带着潮湿的咸味。\n她沿着小径向前走。\n灯光穿过雾气。');
  const plan = conflictPlan(base, local, cloud);
  const show = (theme: 'light' | 'dark') => {
    setColorScheme(theme);
    setTheme({ cssVars: { theme: themeTokens(theme) } });
    nav.push('compare');
  };
  return <NavStack state={nav} class="flex-1">{route => route === 'start'
    ? <NavPage headerVisible={false}><View class="flex-1 bg-background">
        <Action label="亮色对照" onPress={() => show('light')} />
        <Action label="暗色对照" onPress={() => show('dark')} />
      </View></NavPage>
    : <ManualConflictPage plan={{ blocks: plan.blocks, submit: async choices => { plan.finish(choices); } }}
        onBack={() => nav.pop()} />
  }</NavStack>;
}
mount(Preview);
