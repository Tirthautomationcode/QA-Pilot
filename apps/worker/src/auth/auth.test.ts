import { describe, expect, it } from 'vitest';
import { SafetyGuard } from '../safety';
import { classifyLoginForm, type FormInfo } from './form';

const form = (over: Partial<FormInfo> = {}): FormInfo => ({
  passwordFields: 1,
  passwordAutocomplete: ['current-password'],
  submitTexts: ['Log in'],
  headingText: 'Log in',
  hasCaptcha: false,
  hasOneTimeCode: false,
  ...over,
});

describe('classifyLoginForm', () => {
  it('accepts a normal login form', () => {
    expect(classifyLoginForm(form()).kind).toBe('login');
    expect(classifyLoginForm(form({ submitTexts: ['Sign in'] })).kind).toBe('login');
    expect(classifyLoginForm(form({ submitTexts: ['Continue'], headingText: '' })).kind).toBe(
      'login',
    );
  });
  it('refuses registration forms', () => {
    expect(classifyLoginForm(form({ passwordFields: 2 })).kind).toBe('refuse');
    expect(classifyLoginForm(form({ passwordAutocomplete: ['new-password'] })).kind).toBe('refuse');
    expect(classifyLoginForm(form({ submitTexts: ['Create account'] })).kind).toBe('refuse');
    expect(classifyLoginForm(form({ submitTexts: ['Sign up'], headingText: 'Join' })).kind).toBe(
      'refuse',
    );
    expect(classifyLoginForm(form({ submitTexts: [], headingText: 'Register now' })).kind).toBe(
      'refuse',
    );
  });
  it('refuses what it cannot complete', () => {
    expect(classifyLoginForm(form({ hasCaptcha: true })).kind).toBe('refuse');
    expect(classifyLoginForm(form({ hasOneTimeCode: true })).kind).toBe('refuse');
    expect(classifyLoginForm(form({ passwordFields: 0 })).kind).toBe('refuse');
  });
  it('refuses a form whose button does not look like signing in', () => {
    expect(
      classifyLoginForm(form({ submitTexts: ['Delete account'], headingText: 'Danger zone' })).kind,
    ).toBe('refuse');
  });
  it('keeps "Sign in" forms that mention an account', () => {
    expect(classifyLoginForm(form({ submitTexts: ['Sign in to your account'] })).kind).toBe(
      'login',
    );
  });
});

describe('login exception in the SafetyGuard', () => {
  const origin = 'https://app.example.com';
  const post = (url: string) => ({ url, method: 'POST' });
  it('blocks every POST outside the login step', () => {
    const g = new SafetyGuard();
    expect(g.decideRequest(post(`${origin}/login`)).action).toBe('block');
  });
  it('allows only POST to the same origin during the login step', async () => {
    const g = new SafetyGuard();
    await g.withLoginAllowed(origin, async () => {
      expect(g.decideRequest(post(`${origin}/login`)).action).toBe('allow');
      expect(g.decideRequest(post('https://evil.example.net/steal')).action).toBe('block');
      expect(g.decideRequest(post('https://app.example.com.evil.net/login')).action).toBe('block');
      expect(g.decideRequest({ url: `${origin}/login`, method: 'PUT' }).action).toBe('block');
      expect(g.decideRequest({ url: `${origin}/login`, method: 'DELETE' }).action).toBe('block');
      expect(g.decideRequest({ url: `${origin}/login`, method: 'PATCH' }).action).toBe('block');
    });
  });
  it('ends the exception afterwards, also when the login step throws', async () => {
    const g = new SafetyGuard();
    await expect(
      g.withLoginAllowed(origin, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(g.decideRequest(post(`${origin}/login`)).action).toBe('block');
  });
});
