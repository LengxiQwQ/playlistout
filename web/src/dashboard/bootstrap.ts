import { DashboardApp } from './main';

const root = document.getElementById('app');
if (root) new DashboardApp(root).start().catch((error: unknown) => console.error('无法启动洞察后台', error));
