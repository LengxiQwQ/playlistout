import { readLayout, saveLayout, type DashboardLayout, type DashboardRenderer } from './view-state';

async function loadRenderer(mode: DashboardLayout) {
  return mode === 'classic' ? (await import('./historical')).ClassicDashboardApp : (await import('./main')).DashboardApp;
}

async function boot(root: HTMLElement): Promise<void> {
  let mode = readLayout();
  let current: DashboardRenderer;
  let switching = false;

  async function switchView(): Promise<void> {
    if (switching) return;
    const button = root.querySelector<HTMLButtonElement>('#layoutToggle');
    if (!button) return;
    switching = button.disabled = true;
    try {
      const nextMode = mode === 'classic' ? 'notebook' : 'classic';
      // Keep the current UI until the other build has loaded. A failed asset
      // fetch (e.g. offline) should not take away the usable page.
      const Next = await loadRenderer(nextMode);
      const handoff = current.handoff();
      if (!handoff || !button.isConnected) return;
      const next = new Next(root, switchView);
      current.detach();
      current = next;
      mode = nextMode;
      await next.start(handoff);
      saveLayout(mode);
      root.querySelector<HTMLElement>('#layoutToggle')?.focus({ preventScroll: true });
    } catch (error) {
      const notice = root.querySelector<HTMLElement>('#globalError');
      if (notice) {
        notice.className = 'alert-error';
        notice.textContent = '暂时无法加载另一套界面，请检查连接后重试。';
      }
      console.error('无法切换洞察界面', error);
    } finally {
      switching = false;
      if (!button.isConnected || current.handoff()) button.disabled = false;
    }
  }

  const Initial = await loadRenderer(mode);
  current = new Initial(root, switchView);
  await current.start();
}

const root = document.getElementById('app');
if (root) boot(root).catch((error: unknown) => {
  root.textContent = '无法加载洞察后台，请刷新重试。';
  console.error('无法启动洞察后台', error);
});
