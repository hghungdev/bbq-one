import { rmSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { crx } from '@crxjs/vite-plugin'
import { fileURLToPath, URL } from 'node:url'
import manifest from './public/manifest.json'
import { SUPABASE_CSP_WILDCARD, pinSupabaseCsp } from './build/pinSupabaseCsp'

const extensionVersion = (manifest as { version: string }).version

export default defineConfig(({ mode }) => {
  // SEC-22: cùng nguồn biến với `import.meta.env.VITE_SUPABASE_URL` trong app. public/manifest.json giữ wildcard.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const csp = pinSupabaseCsp(manifest, env.VITE_SUPABASE_URL)
  if (csp.pinned) {
    console.log(`[bbqone] CSP connect-src ghim: ${csp.source}`)
  } else if (mode === 'store') {
    // SEC20b: gói phát hành không được còn wildcard → dừng trước khi sinh file nào.
    // SEC20c: lỗi xảy ra trước lúc Vite dọn dist/ → tự xóa bản build cũ để không nén nhầm.
    rmSync(fileURLToPath(new URL('./dist', import.meta.url)), { recursive: true, force: true })
    throw new Error(
      '[bbqone] build:store dừng: CSP connect-src chưa ghim được — VITE_SUPABASE_URL trống hoặc không phải host supabase.co ' +
        'hợp lệ. Sửa .env rồi chạy lại. Đã xóa dist/ cũ để tránh nén nhầm.',
    )
  } else {
    console.warn(
      `[bbqone] CSP connect-src GIỮ ${SUPABASE_CSP_WILDCARD} — VITE_SUPABASE_URL trống hoặc không phải host supabase.co hợp lệ`,
    )
  }

  return {
    plugins: [vue(), crx({ manifest: csp.manifest })],
    define: {
      // Đồng bộ với public/manifest.json — dùng khi không có chrome.runtime (preview / test).
      'import.meta.env.VITE_EXTENSION_VERSION': JSON.stringify(extensionVersion),
    },
    build: {
      target: 'esnext',
      rollupOptions: {
        input: {
          offscreen: fileURLToPath(new URL('./offscreen.html', import.meta.url)),
        },
      },
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
  }
})
