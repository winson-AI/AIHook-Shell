import react from '@vitejs/plugin-react'
export default {
  plugins: [react()],
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.aihook/**'] } },
  build: { target: 'es2022' },
}
