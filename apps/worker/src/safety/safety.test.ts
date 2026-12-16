import { describe, expect, it, vi } from 'vitest';
import {
  RunStoppedError,
  SafetyGuard,
  assertPublicHost,
  classifyElement,
  isInScope,
  isPrivateAddress,
  SsrfError,
  type BlockedEvent,
  type ElementInfo,
} from './index';

const el = (o: Partial<ElementInfo>): ElementInfo => ({
  tag: 'button',
  text: '',
  insideForm: false,
  ...o,
});

describe('SSRF protection', () => {
  it.each([
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '127.0.0.1',
    '127.8.8.8',
    '169.254.169.254',
    '0.0.0.0',
    '100.64.0.1',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '[::1]',
    'not-an-ip',
  ])('treats %s as private', (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '93.184.216.34',
    '172.15.0.1',
    '172.32.0.1',
    '2606:4700:4700::1111',
  ])('treats %s as public', (ip) => expect(isPrivateAddress(ip)).toBe(false));

  it('rejects hostnames that resolve to private addresses (any record)', async () => {
    await expect(
      assertPublicHost('evil.test', { lookup: async () => ['8.8.8.8', '10.0.0.5'] }),
    ).rejects.toThrow(SsrfError);
  });
  it('rejects internal names and unresolvable hosts', async () => {
    await expect(assertPublicHost('localhost')).rejects.toThrow(SsrfError);
    await expect(assertPublicHost('metadata.google.internal')).rejects.toThrow(SsrfError);
    await expect(
      assertPublicHost('nope.test', {
        lookup: async () => {
          throw new Error('x');
        },
      }),
    ).rejects.toThrow(SsrfError);
  });
  it('allows public hosts and, only when explicitly enabled, private ones', async () => {
    await expect(
      assertPublicHost('ok.test', { lookup: async () => ['93.184.216.34'] }),
    ).resolves.toBeUndefined();
    await expect(assertPublicHost('127.0.0.1')).rejects.toThrow(SsrfError);
    await expect(assertPublicHost('127.0.0.1', { allowPrivate: true })).resolves.toBeUndefined();
  });
  it('guard re-checks redirected hosts independently', async () => {
    const g = new SafetyGuard({
      lookup: async (h) => (h === 'internal.test' ? ['10.1.1.1'] : ['93.184.216.34']),
    });
    await expect(g.assertPublicUrl('https://public.test/a')).resolves.toBeUndefined();
    await expect(g.assertPublicUrl('https://internal.test/redirect-target')).rejects.toThrow(
      SsrfError,
    );
  });
});

describe('network decisions', () => {
  const g = new SafetyGuard();
  it.each(['GET', 'HEAD', 'OPTIONS', 'get'])('allows %s', (method) =>
    expect(g.decideRequest({ url: 'https://site.test/x', method }).action).toBe('allow'),
  );
  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post'])('blocks %s to the target site', (method) => {
    const d = g.decideRequest({ url: 'https://site.test/api', method });
    expect(d.action).toBe('block');
    if (d.action === 'block')
      expect(d.event.blockedReason).toBe('Blocked – Production Safety Restriction');
  });
  it('allows allow-listed analytics POSTs but not look-alikes', () => {
    expect(
      g.decideRequest({ url: 'https://www.google-analytics.com/g/collect', method: 'POST' }).action,
    ).toBe('allow');
    expect(
      g.decideRequest({ url: 'https://evil-google-analytics.com/collect', method: 'POST' }).action,
    ).toBe('block');
    expect(
      g.decideRequest({ url: 'https://site.test/google-analytics.com', method: 'POST' }).action,
    ).toBe('block');
  });
  it('allow-list is configurable', () => {
    const custom = new SafetyGuard({ thirdPartyPostAllowlist: [] });
    expect(
      custom.decideRequest({ url: 'https://www.google-analytics.com/g/collect', method: 'POST' })
        .action,
    ).toBe('block');
  });
  it('reports each distinct block only once', () => {
    const seen: BlockedEvent[] = [];
    const guard = new SafetyGuard({ onBlocked: (e) => seen.push(e) });
    const d = guard.decideRequest({ url: 'https://site.test/contact', method: 'POST' });
    if (d.action === 'block') {
      guard.reportBlocked(d.event);
      guard.reportBlocked(d.event);
    }
    expect(seen).toHaveLength(1);
  });
});

describe('click guard', () => {
  it.each([
    ['submit button', el({ type: 'submit', text: 'Go' })],
    ['image submit', el({ tag: 'input', type: 'image' })],
    ['untyped button in form', el({ insideForm: true, text: 'Go' })],
    ['Book now', el({ tag: 'a', text: 'Book Now', href: 'https://s.test/x' })],
    ['aria-label', el({ ariaLabel: 'Place order' })],
    ['title', el({ title: 'Delete item' })],
    ['value', el({ tag: 'input', type: 'button', value: 'Subscribe' })],
    ['Log out', el({ tag: 'a', text: 'Log out' })],
    ['Sign up', el({ text: 'SIGN UP today' })],
    ['multilingual', el({ text: 'Jetzt kaufen' })],
    ['mailto', el({ tag: 'a', text: 'Email us', href: 'mailto:a@b.c' })],
    ['tel', el({ tag: 'a', text: 'Call', href: 'tel:+1555' })],
    ['sms', el({ tag: 'a', text: 'Text', href: 'sms:+1555' })],
    ['checkout url', el({ tag: 'a', text: 'Cart', href: 'https://s.test/checkout/step1' })],
    ['payment url', el({ tag: 'a', text: 'Go', href: 'https://s.test/payment' })],
    ['paypal', el({ tag: 'a', text: 'Go', href: 'https://www.paypal.com/x' })],
  ])('blocks %s', (_n, info) => expect(classifyElement(info).safe).toBe(false));

  it.each([
    ['nav link', el({ tag: 'a', text: 'Services', href: 'https://s.test/services' })],
    ['menu toggle', el({ type: 'button', text: 'Menu' })],
    ['accordion', el({ text: 'More details' })],
    ['type=button inside form', el({ type: 'button', insideForm: true, text: 'Toggle' })],
    ['words only as substrings', el({ text: 'Bookmarks and Sender profiles' })],
    ['payments docs page text', el({ tag: 'a', text: 'About us', href: 'https://s.test/about' })],
  ])('allows %s', (_n, info) => expect(classifyElement(info).safe).toBe(true));
});

describe('scope', () => {
  it('same host and www/apex only by default', () => {
    expect(isInScope('https://example.com/a', 'https://www.example.com')).toBe(true);
    expect(isInScope('https://blog.example.com/', 'https://example.com')).toBe(false);
    expect(isInScope('https://other.com/', 'https://example.com')).toBe(false);
    expect(isInScope('mailto:a@example.com', 'https://example.com')).toBe(false);
  });
  it('optionally includes subdomains of the registrable domain', () => {
    expect(isInScope('https://blog.example.co.uk/', 'https://example.co.uk', true)).toBe(true);
    expect(isInScope('https://evil.co.uk/', 'https://example.co.uk', true)).toBe(false);
  });
});

describe('run limits', () => {
  it('throws on timeout and on cancellation', async () => {
    await expect(
      new SafetyGuard({ deadline: Date.now() - 1 }).assertActive(),
    ).rejects.toMatchObject({ reason: 'timeout' });
    await expect(
      new SafetyGuard({ isCancelled: async () => true }).assertActive(),
    ).rejects.toBeInstanceOf(RunStoppedError);
    await expect(
      new SafetyGuard({ deadline: Date.now() + 60_000 }).assertActive(),
    ).resolves.toBeUndefined();
  });
  it('safeClick never clicks a blocked element', async () => {
    const click = vi.fn();
    const handle = {
      evaluate: async () => el({ type: 'submit', text: 'Send' }),
      click,
    };
    const locator = { first: () => ({ elementHandle: async () => handle }) };
    const seen: BlockedEvent[] = [];
    const g = new SafetyGuard({ onBlocked: (e) => seen.push(e) });
    const r = await g.safeClick(locator as never);
    expect(r.clicked).toBe(false);
    expect(click).not.toHaveBeenCalled();
    expect(seen[0]?.kind).toBe('click');
  });
});

describe('DNS rebinding defence', () => {
  it('accepts public connected addresses and unknown ones', () => {
    const g = new SafetyGuard();
    expect(g.checkConnectedAddress('https://example.org/', '93.184.216.34')).toBe(true);
    expect(g.checkConnectedAddress('https://example.org/', undefined)).toBe(true);
  });
  it('poisons a host that connected to a private address', async () => {
    const seen: BlockedEvent[] = [];
    const g = new SafetyGuard({
      onBlocked: (e) => seen.push(e),
      lookup: async () => ['93.184.216.34'],
    });
    await g.assertPublicUrl('https://evil.example/'); // passed the pre-check
    expect(g.checkConnectedAddress('https://evil.example/', '169.254.169.254')).toBe(false);
    await expect(g.assertPublicUrl('https://evil.example/x')).rejects.toThrow(/private address/);
    expect(seen[0]?.kind).toBe('ssrf');
  });
  it('is skipped with the dev override', () => {
    const g = new SafetyGuard({ allowPrivateTargets: true });
    expect(g.checkConnectedAddress('http://127.0.0.1:4100/', '127.0.0.1')).toBe(true);
  });
});

describe('run limits', () => {
  it('stops with a timeout once the deadline passes', async () => {
    const g = new SafetyGuard({ deadline: Date.now() - 1 });
    await expect(g.assertActive()).rejects.toMatchObject({ reason: 'timeout' });
  });
  it('stops when cancelled', async () => {
    const g = new SafetyGuard({ isCancelled: async () => true });
    await expect(g.assertActive()).rejects.toMatchObject({ reason: 'cancelled' });
  });
  it('keeps going otherwise', async () => {
    const g = new SafetyGuard({ deadline: Date.now() + 60_000, isCancelled: async () => false });
    await expect(g.assertActive()).resolves.toBeUndefined();
  });
});
