import { describe, expect, it } from 'vitest';
import {
  classifyActionRisk,
  describeCaptchaHazard,
  isDomainBlocked,
  isRestrictedUrl,
  shouldRequireApproval,
} from '../../src/shared/safety';
import { DEFAULT_SETTINGS } from '../../src/shared/storage';
import type { ExtensionSettings } from '../../src/shared/types';

function makeSettings(overrides: Partial<ExtensionSettings> = {}): ExtensionSettings {
  return {
    ...DEFAULT_SETTINGS,
    sitePermissions: {},
    blockedDomains: [],
    ...overrides,
  };
}

describe('safety', () => {
  it('detects restricted Chrome and internal URLs', () => {
    expect(isRestrictedUrl('chrome://settings')).toBe(true);
    expect(isRestrictedUrl('chrome-extension://abcdef/sidepanel.html')).toBe(true);
    expect(isRestrictedUrl('about:blank')).toBe(true);
    expect(isRestrictedUrl('javascript:alert(1)')).toBe(true);
    expect(isRestrictedUrl('file:///etc/passwd')).toBe(true);
    expect(isRestrictedUrl('https://chromewebstore.google.com/detail/foo')).toBe(true);
    expect(isRestrictedUrl('https://example.com/path')).toBe(false);
    expect(isRestrictedUrl('http://localhost:3000')).toBe(false);
  });

  it('checks domain blocklists and site overrides', () => {
    const settings = makeSettings({
      blockedDomains: ['bank.example.com', 'evil.org'],
      sitePermissions: { 'mail.example.net': 'blocked' },
    });

    expect(isDomainBlocked('https://bank.example.com/login', settings)).toBe(true);
    expect(isDomainBlocked('https://sub.evil.org/pay', settings)).toBe(true);
    expect(isDomainBlocked('https://mail.example.net/inbox', settings)).toBe(true);
    expect(isDomainBlocked('https://docs.example.com', settings)).toBe(false);
  });

  it('classifies tool action risk accurately', () => {
    expect(classifyActionRisk('read_page', {}).risk).toBe('read');
    expect(classifyActionRisk('take_screenshot', {}).risk).toBe('read');
    expect(classifyActionRisk('evaluate_js', { code: '1+1' }).risk).toBe('high');
    expect(classifyActionRisk('close_tab', { tabId: 2 }).risk).toBe('high');

    expect(
      classifyActionRisk('click_element', { ref: 'e1' }, { elementText: 'Next Page' }).risk
    ).toBe('write');
    expect(
      classifyActionRisk('click_element', { ref: 'e2' }, { elementText: 'Delete Account' }).risk
    ).toBe('high');
    expect(
      classifyActionRisk('click_element', { ref: 'e3' }, { elementText: 'Confirm Order' }).risk
    ).toBe('high');

    expect(
      classifyActionRisk('type_text', { text: 'hello' }, { inputType: 'text', elementText: 'Search' }).risk
    ).toBe('write');
    expect(
      classifyActionRisk('type_text', { text: 'secret' }, { inputType: 'password', elementText: 'Password' }).risk
    ).toBe('high');
    expect(
      classifyActionRisk('type_text', { text: '4242' }, { inputType: 'text', elementText: 'Credit Card Number' }).risk
    ).toBe('high');
    expect(
      classifyActionRisk('navigate', { url: 'javascript:alert(1)' }).risk
    ).toBe('high');
  });

  it('enforces approval rules across permission modes and site overrides', () => {
    const url = 'https://app.example.com/form';

    const askSettings = makeSettings({ permissionMode: 'ask' });
    expect(shouldRequireApproval('read', url, askSettings).decision).toBe('allow');
    expect(shouldRequireApproval('write', url, askSettings).decision).toBe('ask');
    expect(shouldRequireApproval('high', url, askSettings).decision).toBe('ask');

    const siteSafeSettings = makeSettings({
      permissionMode: 'ask',
      sitePermissions: { 'app.example.com': 'auto-safe' },
    });
    expect(shouldRequireApproval('write', url, siteSafeSettings).decision).toBe('allow');
    expect(shouldRequireApproval('high', url, siteSafeSettings).decision).toBe('ask');

    const autoSafeSettings = makeSettings({ permissionMode: 'auto-safe' });
    expect(shouldRequireApproval('write', url, autoSafeSettings).decision).toBe('allow');
    expect(shouldRequireApproval('high', url, autoSafeSettings).decision).toBe('ask');

    const fullAutoSettings = makeSettings({ permissionMode: 'auto' });
    expect(shouldRequireApproval('high', url, fullAutoSettings).decision).toBe('allow');

    const blockedSettings = makeSettings({
      permissionMode: 'auto',
      blockedDomains: ['app.example.com'],
    });
    expect(shouldRequireApproval('read', url, blockedSettings).decision).toBe('block');
    expect(shouldRequireApproval('write', 'chrome://settings', fullAutoSettings).decision).toBe('block');
  });

  it('formats CAPTCHA hazard messages clearly', () => {
    expect(describeCaptchaHazard({ hasCaptcha: false, hasPasswordField: true })).toBeNull();
    expect(
      describeCaptchaHazard({ hasCaptcha: true, captchaType: 'reCAPTCHA', hasPasswordField: false })
    ).toContain('reCAPTCHA');
  });
});
