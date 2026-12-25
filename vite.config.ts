/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // .claude·.githooks 의 *.test.mjs 는 node --test 로 돌린다. 빼지 않으면 vitest 가 읽다가 실패한다.
  test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}'] },
});
