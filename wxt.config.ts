import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Shadolo',
    description:
      'Turn any YouTube, Bilibili, or Netflix video or web article into a calm, keyboard-first shadowing studio.',
    version: '0.1.0',
    permissions: ['activeTab', 'sidePanel', 'contextMenus', 'storage', 'scripting'],
    host_permissions: ['http://*/*', 'https://*/*'],
    action: {
      default_title: 'Open Shadolo Studio',
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },
    },
    side_panel: {
      default_path: 'sidepanel.html',
    },
    commands: {
      'open-shadolo': {
        suggested_key: {
          default: 'Alt+Shift+S',
          mac: 'Alt+Shift+S',
        },
        description: 'Open Shadolo Side Panel or shadow selected text',
      },
    },
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
  },
});
