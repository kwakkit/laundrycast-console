// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpeedInsights } from './SpeedInsights';

const mocks = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => mocks.native } }));

const scripts = () => document.head.querySelectorAll('script[src="/_vercel/speed-insights/script.js"]');

afterEach(() => {
  cleanup();
  scripts().forEach((script) => script.remove());
  delete window.si;
  delete window.siq;
  mocks.native = false;
});

describe('SpeedInsights', () => {
  it('웹에서는 다시 그려도 스크립트를 한 번만 넣는다', () => {
    const first = render(
      <StrictMode>
        <SpeedInsights />
      </StrictMode>,
    );
    first.unmount();
    render(<SpeedInsights />);
    expect(scripts()).toHaveLength(1);
  });

  it('앱에서는 Vercel 에만 있는 주소를 부르지 않는다', () => {
    mocks.native = true;
    render(<SpeedInsights />);
    expect(scripts()).toHaveLength(0);
  });
});
